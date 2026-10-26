package com.uniquekitchen.app.feature.account

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.background
import androidx.compose.material3.Scaffold
import androidx.compose.foundation.Image
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import android.util.Log
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import kotlinx.coroutines.launch
import com.uniquekitchen.app.core.designsystem.component.UkButton
import com.uniquekitchen.app.core.designsystem.component.UkButtonTone
import com.uniquekitchen.app.core.designsystem.component.UkDivider
import com.uniquekitchen.app.core.designsystem.component.UkTextField
import com.uniquekitchen.app.core.designsystem.theme.UkTheme

/**
 * Sign in, or create an account.
 *
 * One screen with two modes rather than two destinations, because the thing a
 * customer does when sign-in fails is try the other one, and that should not be
 * a navigation.
 *
 * After registering, the screen switches to the sign-in form and says to check
 * the inbox. That is not an oversight: `registerCustomer` creates no session on
 * purpose, so that a duplicate address is indistinguishable from a new one. An
 * app that "signed you in" after registering would have to know which it was.
 */
@Composable
fun SignInScreen(
    onBack: () -> Unit,
    onSignedIn: () -> Unit,
    modifier: Modifier = Modifier,
    viewModel: SignInViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val signedIn by viewModel.signedInEvent.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var googlePickerBusy by remember { mutableStateOf(false) }
    val credentialManager = remember(context) { CredentialManager.create(context) }

    LaunchedEffect(signedIn) {
        if (signedIn) {
            viewModel.consumeSignedIn()
            onSignedIn()
        }
    }

    Scaffold(
        topBar = {
            com.uniquekitchen.app.core.designsystem.component.UkTopBar(
                title = if (state.mode == AuthMode.SignIn) "Sign in" else "Create an account",
                onBack = onBack,
            )
        },
        containerColor = UkTheme.colors.chalk,
        modifier = modifier,
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(UkTheme.space.gutter),
            verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
        ) {
            state.registered?.let { note ->
                Text(
                    text = "✓ $note",
                    style = UkTheme.type.body,
                    color = UkTheme.colors.inkMuted,
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(UkTheme.colors.surfaceSunken, RoundedCornerShape(UkTheme.radii.md))
                        .padding(UkTheme.space.step3),
                )
            }

            state.error?.let { error ->
                Text(
                    text = error,
                    style = UkTheme.type.body,
                    color = UkTheme.colors.danger,
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(UkTheme.colors.dangerSoft, RoundedCornerShape(UkTheme.radii.md))
                        .padding(UkTheme.space.step3),
                )
            }

            if (state.mode == AuthMode.SignIn) {
                UkButton(
                    text = "Continue with Google",
                    onClick = {
                        if (BuildConfig.GOOGLE_WEB_CLIENT_ID.isBlank()) {
                            viewModel.showGoogleError("Google sign-in is not configured yet. Add GOOGLE_WEB_CLIENT_ID to app-android/local.properties.")
                        } else {
                            scope.launch {
                                googlePickerBusy = true
                                try {
                                    val googleOption = GetGoogleIdOption.Builder()
                                        .setServerClientId(BuildConfig.GOOGLE_WEB_CLIENT_ID)
                                        .setFilterByAuthorizedAccounts(false)
                                        .build()
                                    val request = GetCredentialRequest.Builder()
                                        .addCredentialOption(googleOption)
                                        .build()
                                    val result = credentialManager.getCredential(context, request)
                                    val credential = result.credential
                                    if (credential is CustomCredential && credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
                                        val googleCredential = GoogleIdTokenCredential.createFrom(credential.data)
                                        viewModel.signInWithGoogle(googleCredential.idToken)
                                    } else {
                                        viewModel.showGoogleError("Google did not return a supported sign-in credential.")
                                    }
                                } catch (error: GetCredentialCancellationException) {
                                    // Dismissing the account picker is not an authentication failure.
                                } catch (error: GetCredentialException) {
                                    // Preserve the provider diagnostic in Logcat without exposing
                                    // tokens or other credential material to the customer.
                                    Log.e(
                                        "UniqueKitchenGoogleSignIn",
                                        "Credential Manager failed: type=${error.type}, message=${error.message}",
                                        error,
                                    )
                                    viewModel.showGoogleError("Could not open Google sign-in. Check your Google account and try again.")
                                } catch (error: Exception) {
                                    viewModel.showGoogleError("Google sign-in failed. Please try again.")
                                } finally {
                                    googlePickerBusy = false
                                }
                            }
                        }
                    },
                    tone = UkButtonTone.Secondary,
                    enabled = !state.busy && !googlePickerBusy,
                    loading = state.googleBusy || googlePickerBusy,
                    leading = {
                        Image(painter = painterResource(id = R.drawable.ic_google), contentDescription = null, modifier = Modifier.size(20.dp))
                    },
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            if (state.mode == AuthMode.SignUp) {
                UkTextField(
                    value = state.fullName,
                    onValueChange = { value -> viewModel.update { it.copy(fullName = value) } },
                    label = "Full name",
                    error = state.fieldErrors["fullName"],
                )
            }

            UkTextField(
                value = state.email,
                onValueChange = { value -> viewModel.update { it.copy(email = value) } },
                label = "Email",
                keyboardType = KeyboardType.Email,
                error = state.fieldErrors["email"],
            )

            if (state.mode == AuthMode.SignUp) {
                UkTextField(
                    value = state.phone,
                    onValueChange = { value -> viewModel.update { it.copy(phone = value) } },
                    label = "Phone (optional)",
                    supporting = "0803 123 4567",
                    keyboardType = KeyboardType.Phone,
                    error = state.fieldErrors["phone"],
                )
            }

            UkTextField(
                value = state.password,
                onValueChange = { value -> viewModel.update { it.copy(password = value) } },
                label = "Password",
                // The server's rule, stated up front rather than after a
                // rejected submission.
                supporting = if (state.mode == AuthMode.SignUp) {
                    "At least 10 characters."
                } else {
                    null
                },
                isPassword = true,
                imeAction = ImeAction.Done,
                error = state.fieldErrors["password"],
            )

            UkButton(
                text = if (state.mode == AuthMode.SignIn) "Sign in" else "Create account",
                onClick = viewModel::submit,
                enabled = state.canSubmit,
                loading = state.busy,
                modifier = Modifier.fillMaxWidth(),
            )

            if (state.mode == AuthMode.SignIn) {
                UkButton(
                    text = "Forgotten your password?",
                    onClick = viewModel::requestPasswordReset,
                    tone = UkButtonTone.Ghost,
                )
            }

            UkDivider()

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
            ) {
                Text(
                    text = if (state.mode == AuthMode.SignIn) {
                        "New to Unique?"
                    } else {
                        "Already have an account?"
                    },
                    style = UkTheme.type.body,
                    color = UkTheme.colors.inkMuted,
                )
                UkButton(
                    text = if (state.mode == AuthMode.SignIn) "Create one" else "Sign in",
                    onClick = {
                        viewModel.setMode(
                            if (state.mode == AuthMode.SignIn) AuthMode.SignUp else AuthMode.SignIn,
                        )
                    },
                    tone = UkButtonTone.Ghost,
                )
            }

            Text(
                text = "You can also buy without an account — your cart stays on this " +
                    "device and your receipt goes to your email.",
                style = UkTheme.type.bodySmall,
                color = UkTheme.colors.inkMuted,
            )
        }
    }
}
