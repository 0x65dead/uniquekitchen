package com.uniquekitchen.app.feature.design

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.uniquekitchen.app.core.common.UkError
import com.uniquekitchen.app.core.common.UkResult
import com.uniquekitchen.app.core.data.AccountRepository
import com.uniquekitchen.app.core.data.ConfigRepository
import com.uniquekitchen.app.core.data.KitchenRepository
import com.uniquekitchen.app.core.model.Session
import com.uniquekitchen.app.core.network.dto.KitchenEnquiryRequest
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * The eight steps, in order.
 *
 * `Photos` is step 7 and it is **not** an upload. `POST /api/media/signed-url`
 * requires a session and the enquiry is deliberately open to guests, so a
 * guest can obtain no media id at all (BACKEND_GAP.md §4). The step says photos
 * need an account and offers to continue without them, rather than showing a
 * picker whose result is thrown away.
 */
enum class DesignStep {
    Layout,
    Dimensions,
    Style,
    Material,
    Budget,
    Timeline,
    Photos,
    Contact,
    ;

    val number: Int get() = ordinal + 1

    val title: String
        get() = when (this) {
            Layout -> "What shape is the room?"
            Dimensions -> "Roughly how big is it?"
            Style -> "What look are you after?"
            Material -> "Which finish appeals?"
            Budget -> "What budget are you working to?"
            Timeline -> "When would you like it done?"
            Photos -> "Photos of the room"
            Contact -> "How do we reach you?"
        }

    companion object {
        val count: Int get() = entries.size
    }
}

data class DesignForm(
    val layout: String? = null,
    val lengthMm: String = "",
    val widthMm: String = "",
    val heightMm: String = "",
    val style: String? = null,
    val material: String? = null,
    val budgetMinNaira: String = "",
    val budgetMaxNaira: String = "",
    val timeline: String? = null,
    val appliances: Set<String> = emptySet(),
    val contactName: String = "",
    val contactPhone: String = "",
    val contactEmail: String = "",
    val state: String? = null,
    val city: String = "",
    val notes: String = "",
)

data class DesignUiState(
    val step: DesignStep = DesignStep.Layout,
    val form: DesignForm = DesignForm(),
    val submitting: Boolean = false,
    val reference: String? = null,
    /** True when the server recognised this as an enquiry it already has. */
    val reused: Boolean = false,
    val error: String? = null,
    val fieldErrors: Map<String, String> = emptyMap(),
    /** Photos need an account, so the step's wording depends on this. */
    val signedIn: Boolean = false,
) {
    /**
     * Whether this step may be left.
     *
     * Only layout and the contact details are required by the schema; every
     * other question is optional, and a wizard that insisted on all eight
     * would lose people who do not yet know their worktop finish. A blocked
     * step is therefore the exception.
     */
    val canAdvance: Boolean
        get() = when (step) {
            DesignStep.Layout -> form.layout != null
            DesignStep.Dimensions -> listOf(form.lengthMm, form.widthMm, form.heightMm)
                .all { parseAmount(it) != AmountInput.Invalid }
            DesignStep.Budget -> budgetIsCoherent
            DesignStep.Contact ->
                form.contactName.isNotBlank() && form.contactPhone.isNotBlank()
            else -> true
        }

    /**
     * The one cross-field rule, checked here as well as on the server.
     *
     * `kitchenEnquirySchema` refuses a maximum below the minimum. Catching it
     * in the step means the customer fixes it while both fields are in front of
     * them, instead of on submit three screens later.
     */
    val budgetIsCoherent: Boolean
        get() {
            val min = parseAmount(form.budgetMinNaira)
            val max = parseAmount(form.budgetMaxNaira)
            if (min == AmountInput.Invalid || max == AmountInput.Invalid) return false
            val minValue = (min as? AmountInput.Value)?.amount ?: return true
            val maxValue = (max as? AmountInput.Value)?.amount ?: return true
            return maxValue >= minValue
        }

    val isLastStep: Boolean get() = step == DesignStep.Contact
}

@HiltViewModel
class KitchenDesignViewModel @Inject constructor(
    private val kitchen: KitchenRepository,
    private val account: AccountRepository,
    config: ConfigRepository,
) : ViewModel() {

    private val uiState = MutableStateFlow(DesignUiState())
    val state: StateFlow<DesignUiState> = uiState.asStateFlow()

    val deliveryStates: StateFlow<List<String>> = config.config
        .map { it.commerce.states }
        .stateIn(viewModelScope, SharingStarted.Eagerly, emptyList())

    init {
        viewModelScope.launch {
            account.session.collect { session ->
                uiState.update { current ->
                    current.copy(
                        signedIn = session.isSignedIn,
                        form = if (session is Session.SignedIn) {
                            current.form.copy(
                                contactName = current.form.contactName
                                    .ifBlank { session.user.fullName },
                                contactEmail = current.form.contactEmail
                                    .ifBlank { session.user.email },
                                contactPhone = current.form.contactPhone
                                    .ifBlank { session.user.phone.orEmpty() },
                            )
                        } else {
                            current.form
                        },
                    )
                }
            }
        }
    }

    fun update(transform: (DesignForm) -> DesignForm) {
        uiState.update { it.copy(form = transform(it.form), error = null) }
    }

    fun toggleAppliance(appliance: String) {
        uiState.update { current ->
            val appliances = current.form.appliances
            current.copy(
                form = current.form.copy(
                    appliances = if (appliance in appliances) {
                        appliances - appliance
                    } else {
                        appliances + appliance
                    },
                ),
            )
        }
    }

    fun next() {
        val current = uiState.value
        if (!current.canAdvance) return
        if (current.isLastStep) {
            submit()
            return
        }
        uiState.update {
            it.copy(step = DesignStep.entries[it.step.ordinal + 1], error = null)
        }
    }

    /** Returns false when there is no previous step, so the screen can go back. */
    fun back(): Boolean {
        val current = uiState.value
        if (current.step.ordinal == 0) return false
        uiState.update { it.copy(step = DesignStep.entries[it.step.ordinal - 1], error = null) }
        return true
    }

    private fun submit() {
        val form = uiState.value.form
        val layout = form.layout ?: return

        viewModelScope.launch {
            uiState.update { it.copy(submitting = true, error = null, fieldErrors = emptyMap()) }

            val request = KitchenEnquiryRequest(
                layout = layout,
                lengthMm = form.lengthMm.asAmount(),
                widthMm = form.widthMm.asAmount(),
                heightMm = form.heightMm.asAmount(),
                style = form.style,
                material = form.material,
                budgetMinNaira = form.budgetMinNaira.asAmount(),
                budgetMaxNaira = form.budgetMaxNaira.asAmount(),
                timeline = form.timeline,
                appliances = form.appliances.toList(),
                // Always empty from the app. A guest cannot obtain a media id,
                // and a signed-in customer's upload path is the website's.
                mediaIds = emptyList(),
                contactName = form.contactName.trim(),
                contactPhone = form.contactPhone.trim(),
                contactEmail = form.contactEmail.trim().takeIf { it.isNotEmpty() },
                state = form.state,
                city = form.city.trim().takeIf { it.isNotEmpty() },
                notes = form.notes.trim().takeIf { it.isNotEmpty() },
            )

            when (val result = kitchen.submit(request)) {
                is UkResult.Success -> uiState.update {
                    it.copy(
                        submitting = false,
                        reference = result.value.reference,
                        reused = result.value.reused,
                    )
                }

                is UkResult.Failure -> uiState.update {
                    it.copy(
                        submitting = false,
                        error = result.error.enquiryWording(),
                        fieldErrors = (result.error as? UkError.Refused)?.fields ?: emptyMap(),
                    )
                }
            }
        }
    }
}

private fun String.asAmount(): Int? = (parseAmount(this) as? AmountInput.Value)?.amount

internal fun UkError.enquiryWording(): String = when (this) {
    is UkError.Refused -> message
    is UkError.RateLimited -> message
    UkError.Offline -> "You are offline. Your answers are still here — try again shortly."
    is UkError.Timeout -> "That took too long. Check your email before sending it again."
    UkError.Unauthenticated -> "Please sign in and try again."
    UkError.NotFound -> "We could not send that just now."
    is UkError.Unexpected -> "We could not send your enquiry just now."
}
