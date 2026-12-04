package com.uniquekitchen.app.feature.account

import com.uniquekitchen.app.core.data.AccountRepository
import com.uniquekitchen.app.core.data.CartRepository
import com.uniquekitchen.app.core.data.CatalogueRepository
import com.uniquekitchen.app.core.network.dto.PhoneCodeRequest
import com.uniquekitchen.app.core.network.dto.PhoneCodeResponse
import com.uniquekitchen.app.core.network.dto.PhoneVerifyRequest
import com.uniquekitchen.app.core.network.dto.SignInResponse
import com.uniquekitchen.app.core.network.dto.UserDto
import com.uniquekitchen.app.core.testing.FakeCatalogueDao
import com.uniquekitchen.app.core.testing.FakeSessionStore
import com.uniquekitchen.app.core.testing.FakeUkApi
import com.uniquekitchen.app.core.testing.MainDispatcherRule
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import retrofit2.Response

/**
 * The phone-code half of the sign-in flow.
 *
 * Built with the real repositories over a fake API, like the checkout tests:
 * only the HTTP boundary and the session store are substituted, so the
 * wiring under test is the wiring that ships.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class SignInViewModelTest {

    @get:Rule
    val mainDispatcher = MainDispatcherRule()

    /** A FakeUkApi that answers the two phone endpoints and remembers what it was sent. */
    private class PhoneApi(
        var requestResult: Response<PhoneCodeResponse> = Response.success(
            PhoneCodeResponse(message = "On its way.", channel = "sms", expiresInMinutes = 10),
        ),
        var verifyResult: Response<SignInResponse> = Response.success(
            SignInResponse(
                user = UserDto(id = "u-1", email = "", fullName = "", phone = "+2348031234567"),
            ),
        ),
    ) : FakeUkApi() {
        val codeRequests = mutableListOf<PhoneCodeRequest>()
        val verifyRequests = mutableListOf<PhoneVerifyRequest>()

        override suspend fun requestPhoneCode(body: PhoneCodeRequest): Response<PhoneCodeResponse> {
            codeRequests += body
            return requestResult
        }

        override suspend fun verifyPhoneCode(body: PhoneVerifyRequest): Response<SignInResponse> {
            verifyRequests += body
            return verifyResult
        }
    }

    private fun viewModel(api: PhoneApi): SignInViewModel {
        val cart = CartRepository(api)
        val catalogue = CatalogueRepository(api, FakeCatalogueDao())
        return SignInViewModel(AccountRepository(api, FakeSessionStore(), cart, catalogue))
    }

    private fun rateLimited(): Response<PhoneCodeResponse> = Response.error(
        429,
        """{"error":{"code":"RATE_LIMITED","message":"Too many attempts. Wait fifteen minutes and try again."}}"""
            .toResponseBody("application/json".toMediaType()),
    )

    /** The same 401 body FakeUkApi.unauthenticated builds, for use as a constructor argument. */
    private fun unauthenticated(): Response<SignInResponse> = Response.error(
        401,
        """{"error":{"code":"UNAUTHENTICATED","message":"Sign in to continue."}}"""
            .toResponseBody("application/json".toMediaType()),
    )

    @Test
    fun `nigerian numbers validate and normalise the way the server does`() {
        assertTrue(isValidNgPhone("0803 123 4567"))
        assertTrue(isValidNgPhone("8031234567"))
        assertTrue(isValidNgPhone("+234 803 123 4567"))
        assertFalse(isValidNgPhone("0803 123 456"))
        assertFalse(isValidNgPhone("0201 234 5678"))
        assertFalse(isValidNgPhone(""))
        assertEquals("+2348031234567", normalisedNgPhone("0803 123 4567"))
        assertEquals("+2348031234567", normalisedNgPhone("+2348031234567"))
        assertEquals("+2348031234567", normalisedNgPhone("234 803 123 4567"))
    }

    @Test
    fun `an invalid number is refused on the screen and never reaches the api`() = runTest {
        val api = PhoneApi()
        val model = viewModel(api)
        model.updateLoginPhone("12345")
        model.requestPhoneCode(PhoneChannel.WhatsApp)
        advanceUntilIdle()

        assertTrue(api.codeRequests.isEmpty())
        assertEquals(AuthStep.Welcome, model.state.value.step)
        assertEquals(
            "Enter a valid Nigerian phone number, for example 0803 123 4567",
            model.state.value.fieldErrors["phone"],
        )
    }

    @Test
    fun `requesting a whatsapp code moves to the code step with the channel sent`() = runTest {
        val api = PhoneApi()
        val model = viewModel(api)
        model.updateLoginPhone("0803 123 4567")
        model.requestPhoneCode(PhoneChannel.WhatsApp)
        advanceUntilIdle()

        assertEquals(AuthStep.Code, model.state.value.step)
        assertEquals(PhoneChannel.WhatsApp, model.state.value.phoneChannel)
        assertEquals(listOf(PhoneCodeRequest("0803 123 4567", "whatsapp")), api.codeRequests)
        assertNull(model.state.value.error)
    }

    @Test
    fun `a rate limited code request shows the server wording and stays on welcome`() = runTest {
        val api = PhoneApi(requestResult = rateLimited())
        val model = viewModel(api)
        model.updateLoginPhone("0803 123 4567")
        model.requestPhoneCode(PhoneChannel.Sms)
        advanceUntilIdle()

        assertEquals(AuthStep.Welcome, model.state.value.step)
        assertEquals(
            "Too many attempts. Wait fifteen minutes and try again.",
            model.state.value.error,
        )
    }

    @Test
    fun `the code field keeps digits only and at most six`() {
        val model = viewModel(PhoneApi())
        model.updateCode("12a3-45")
        assertEquals("12345", model.state.value.code)
        model.updateCode("12345678")
        assertEquals("123456", model.state.value.code)
        assertTrue(model.state.value.canVerifyCode)
    }

    @Test
    fun `a wrong code shows the one generic sentence and clears the field`() = runTest {
        val api = PhoneApi(verifyResult = unauthenticated())
        val model = viewModel(api)
        model.updateLoginPhone("0803 123 4567")
        model.updateCode("123456")
        model.verifyPhoneCode()
        advanceUntilIdle()

        assertFalse(model.signedInEvent.value)
        assertEquals("", model.state.value.code)
        assertEquals(
            "That code is not valid. Request a new code and try again.",
            model.state.value.error,
        )
    }

    @Test
    fun `a correct code signs in through the same event as email sign-in`() = runTest {
        val api = PhoneApi()
        val model = viewModel(api)
        model.updateLoginPhone("0803 123 4567")
        model.updateCode("123456")
        model.verifyPhoneCode()
        advanceUntilIdle()

        assertTrue(model.signedInEvent.value)
        assertEquals(listOf(PhoneVerifyRequest("0803 123 4567", "123456")), api.verifyRequests)
    }

    @Test
    fun `back from the code step returns to welcome`() {
        val model = viewModel(PhoneApi())
        model.goToStep(AuthStep.Code)
        assertTrue(model.navigateBack())
        assertEquals(AuthStep.Welcome, model.state.value.step)
    }
}
