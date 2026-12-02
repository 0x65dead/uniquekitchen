package com.uniquekitchen.app.feature.account

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.filled.LocalShipping
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.MailOutline
import androidx.compose.material.icons.filled.Sms
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import android.util.Log
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.uniquekitchen.app.core.designsystem.component.UkButton
import com.uniquekitchen.app.core.designsystem.component.UkButtonTone
import com.uniquekitchen.app.core.designsystem.component.UkTextField
import com.uniquekitchen.app.core.designsystem.theme.UkTheme

/**
 * Sign in, or create an account — as a Glovo-style step flow.
 *
 * Welcome leads with the phone, like Glovo: a number and a WhatsApp or SMS
 * pill ask the server for a login code, traded for a session on the Code
 * step. Below the "or with" divider sit the other real methods — Google,
 * Email, Continue as guest. (Apple and Facebook login still do not exist
 * here, so neither is offered.) → Email → Password (with the create-account
 * variant for new addresses, because `registerCustomer` needs a full name
 * and a 10+ character password) → Forgot → Check your email.
 *
 * The Google Credential Manager flow below is unchanged from the previous
 * single-form screen; only where its button sits has moved.
 *
 * After registering, the flow returns to the password step in sign-in mode
 * and says to check the inbox. That is not an oversight: `registerCustomer`
 * creates no session on purpose, so that a duplicate address is
 * indistinguishable from a new one.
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

    val onGoogleClick: () -> Unit = {
        viewModel.setMode(AuthMode.SignIn)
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
    }

    Box(modifier = modifier.fillMaxSize().background(UkTheme.colors.surface)) {
        when (state.step) {
            AuthStep.Welcome -> WelcomeStep(
                state = state,
                googleBusy = state.googleBusy || googlePickerBusy,
                onGoogleClick = onGoogleClick,
                onEmailClick = { viewModel.goToStep(AuthStep.Email) },
                onGuestClick = onBack,
                onPhoneChange = viewModel::updateLoginPhone,
                onWhatsAppClick = { viewModel.requestPhoneCode(PhoneChannel.WhatsApp) },
                onSmsClick = { viewModel.requestPhoneCode(PhoneChannel.Sms) },
            )

            AuthStep.Email, AuthStep.Password, AuthStep.Forgot, AuthStep.CheckEmail, AuthStep.Code -> StepScaffold(
                onStepBack = { if (!viewModel.navigateBack()) onBack() },
            ) {
                when (state.step) {
                    AuthStep.Email -> EmailStep(state = state, viewModel = viewModel)
                    AuthStep.Password -> PasswordStep(state = state, viewModel = viewModel)
                    AuthStep.Forgot -> ForgotStep(state = state, viewModel = viewModel)
                    AuthStep.CheckEmail -> CheckEmailStep(state = state, viewModel = viewModel)
                    AuthStep.Code -> CodeStep(state = state, viewModel = viewModel)
                    AuthStep.Welcome -> Unit
                }
            }
        }
    }
}

/* ------------------------------------------------------------------ welcome */

@Composable
private fun WelcomeStep(
    state: SignInUiState,
    googleBusy: Boolean,
    onGoogleClick: () -> Unit,
    onEmailClick: () -> Unit,
    onGuestClick: () -> Unit,
    onPhoneChange: (String) -> Unit,
    onWhatsAppClick: () -> Unit,
    onSmsClick: () -> Unit,
) {
    Column(modifier = Modifier.fillMaxSize().background(UkTheme.colors.brandYellow)) {
        // Yellow top area with the wordmark centred.
        Box(
            modifier = Modifier.fillMaxWidth().padding(top = 56.dp, bottom = 28.dp),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                text = "Unique Kitchen",
                style = UkTheme.type.displayMedium.copy(fontWeight = FontWeight.Black),
                color = UkTheme.colors.onBrandYellow,
            )
        }

        // White rounded sheet.
        Column(
            modifier = Modifier
                .fillMaxSize()
                .clip(RoundedCornerShape(topStart = 32.dp, topEnd = 32.dp))
                .background(UkTheme.colors.surface)
                .verticalScroll(rememberScrollState())
                .imePadding()
                .padding(horizontal = UkTheme.space.gutter, vertical = UkTheme.space.step6),
            verticalArrangement = Arrangement.spacedBy(UkTheme.space.step4),
        ) {
            // Cream banner card: rider mark + a truthful Unique line.
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(UkTheme.colors.chalk, RoundedCornerShape(UkTheme.radii.lg))
                    .padding(UkTheme.space.step4),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
            ) {
                Box(
                    modifier = Modifier.size(52.dp).background(UkTheme.colors.primaryInk, CircleShape),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = Icons.Filled.LocalShipping,
                        contentDescription = null,
                        tint = UkTheme.colors.onDark,
                        modifier = Modifier.size(28.dp),
                    )
                }
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "Kitchenware delivered to your door",
                        style = UkTheme.type.titleSmall,
                        color = UkTheme.colors.ink,
                    )
                    Text(
                        text = "Pots, appliances and more, delivered across Kano and other states.",
                        style = UkTheme.type.bodySmall,
                        color = UkTheme.colors.inkMuted,
                    )
                }
            }

            Text(
                text = "Welcome!",
                style = UkTheme.type.displayLarge.copy(fontWeight = FontWeight.Black),
                color = UkTheme.colors.ink,
            )
            Text(
                text = "Sign in to track your orders, save addresses and check out faster.",
                style = UkTheme.type.body,
                color = UkTheme.colors.inkMuted,
            )

            state.error?.let { ErrorBanner(it) }

            // The phone block, first — Glovo's order, and the fastest way in
            // for a customer who knows their number but not their password.
            UkTextField(
                value = state.loginPhone,
                onValueChange = onPhoneChange,
                label = "Phone number",
                supporting = "+234 · Nigeria",
                keyboardType = KeyboardType.Phone,
                imeAction = ImeAction.Done,
                error = state.fieldErrors["phone"],
            )

            DeepGreenPillButton(
                text = "WhatsApp",
                onClick = onWhatsAppClick,
                enabled = !state.busy && !state.phoneBusy,
                loading = state.phoneBusy && state.phoneChannel == PhoneChannel.WhatsApp,
            )

            UkButton(
                text = "SMS",
                onClick = onSmsClick,
                tone = UkButtonTone.Secondary,
                enabled = !state.busy && !state.phoneBusy,
                loading = state.phoneBusy && state.phoneChannel == PhoneChannel.Sms,
                modifier = Modifier.fillMaxWidth(),
            )

            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
            ) {
                Box(modifier = Modifier.weight(1f).height(1.dp).background(UkTheme.colors.line))
                Text(text = "or with", style = UkTheme.type.bodySmall, color = UkTheme.colors.inkMuted)
                Box(modifier = Modifier.weight(1f).height(1.dp).background(UkTheme.colors.line))
            }

            UkButton(
                text = "Continue with Google",
                onClick = onGoogleClick,
                tone = UkButtonTone.Secondary,
                enabled = !state.busy && !googleBusy,
                loading = state.googleBusy || googleBusy,
                leading = {
                    Image(painter = painterResource(id = R.drawable.ic_google), contentDescription = null, modifier = Modifier.size(20.dp))
                },
                modifier = Modifier.fillMaxWidth(),
            )

            DeepGreenPillButton(
                text = "Continue with email",
                onClick = onEmailClick,
                enabled = !state.busy,
            )

            UkButton(
                text = "Continue as guest",
                onClick = onGuestClick,
                tone = UkButtonTone.Secondary,
                modifier = Modifier.fillMaxWidth(),
            )

            Spacer(modifier = Modifier.height(UkTheme.space.step6))

            TermsLine()
        }
    }
}

@Composable
private fun TermsLine() {
    val text = buildAnnotatedString {
        append("By continuing you agree to our ")
        withStyle(SpanStyle(textDecoration = TextDecoration.Underline)) { append("Terms of Service") }
        append(" and ")
        withStyle(SpanStyle(textDecoration = TextDecoration.Underline)) { append("Privacy Policy") }
        append(". You can also buy without an account — your cart stays on this device.")
    }
    Text(
        text = text,
        style = UkTheme.type.bodySmall,
        color = UkTheme.colors.inkMuted,
        textAlign = TextAlign.Center,
        modifier = Modifier.fillMaxWidth(),
    )
}

/* -------------------------------------------------------------------- steps */

@Composable
private fun StepScaffold(onStepBack: () -> Unit, content: @Composable () -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(UkTheme.colors.surface)
            .verticalScroll(rememberScrollState())
            .imePadding()
            .padding(horizontal = UkTheme.space.gutter, vertical = UkTheme.space.step4),
    ) {
        // Back arrow in a light circle, top-left.
        Box(
            modifier = Modifier
                .size(44.dp)
                .background(UkTheme.colors.surfaceSunken, CircleShape),
            contentAlignment = Alignment.Center,
        ) {
            IconButton(onClick = onStepBack, modifier = Modifier.size(44.dp)) {
                Icon(
                    imageVector = Icons.AutoMirrored.Rounded.ArrowBack,
                    contentDescription = "Back",
                    tint = UkTheme.colors.ink,
                )
            }
        }
        Spacer(modifier = Modifier.height(UkTheme.space.step5))
        content()
    }
}

@Composable
private fun StepIllustration(icon: ImageVector) {
    Box(
        modifier = Modifier.size(84.dp).background(UkTheme.colors.primarySoft, CircleShape),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = UkTheme.colors.primaryInk,
            modifier = Modifier.size(40.dp),
        )
    }
}

@Composable
private fun StepHeadline(text: String) {
    Text(
        text = text,
        style = UkTheme.type.displaySmall.copy(fontWeight = FontWeight.Black),
        color = UkTheme.colors.ink,
        modifier = Modifier.padding(top = UkTheme.space.step4),
    )
}

@Composable
private fun StepSubtitle(text: String) {
    Text(
        text = text,
        style = UkTheme.type.body,
        color = UkTheme.colors.inkMuted,
        modifier = Modifier.padding(top = UkTheme.space.step2),
    )
}

@Composable
private fun ErrorBanner(error: String) {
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

@Composable
private fun NoteBanner(note: String) {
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

/**
 * The step CTA: grey and inert until its step is valid, then deep green
 * (#0C513F, `primaryInk`) with cream text — the Glovo Continue/Log in pill.
 */
@Composable
private fun DeepGreenPillButton(
    text: String,
    onClick: () -> Unit,
    enabled: Boolean,
    loading: Boolean = false,
    modifier: Modifier = Modifier,
) {
    Button(
        onClick = onClick,
        enabled = enabled && !loading,
        shape = RoundedCornerShape(UkTheme.radii.pill),
        colors = ButtonDefaults.buttonColors(
            containerColor = UkTheme.colors.primaryInk,
            contentColor = UkTheme.colors.onDark,
            disabledContainerColor = UkTheme.colors.surfaceSunken,
            disabledContentColor = UkTheme.colors.inkSubtle,
        ),
        modifier = modifier.fillMaxWidth().height(56.dp),
    ) {
        if (loading) {
            CircularProgressIndicator(
                strokeWidth = 2.dp,
                color = UkTheme.colors.onDark,
                modifier = Modifier.size(18.dp).padding(end = UkTheme.space.step2),
            )
        }
        Text(text = text, style = UkTheme.type.titleSmall.copy(fontWeight = FontWeight.Bold))
    }
}

@Composable
private fun EmailStep(state: SignInUiState, viewModel: SignInViewModel) {
    StepIllustration(Icons.Filled.MailOutline)
    StepHeadline("Let's start with your email")
    StepSubtitle("We'll check if you already have an account. If not, we'll create a new one.")
    Spacer(modifier = Modifier.height(UkTheme.space.step5))
    state.error?.let { ErrorBanner(it); Spacer(modifier = Modifier.height(UkTheme.space.step3)) }
    UkTextField(
        value = state.email,
        onValueChange = { value -> viewModel.update { it.copy(email = value) } },
        label = "Email",
        keyboardType = KeyboardType.Email,
        imeAction = ImeAction.Done,
        error = state.fieldErrors["email"],
    )
    Spacer(modifier = Modifier.height(UkTheme.space.step6))
    DeepGreenPillButton(
        text = "Continue",
        onClick = viewModel::continueFromEmail,
        enabled = state.canContinueFromEmail,
    )
}

@Composable
private fun PasswordStep(state: SignInUiState, viewModel: SignInViewModel) {
    var passwordVisible by remember { mutableStateOf(false) }
    StepIllustration(Icons.Filled.Lock)
    StepHeadline(
        if (state.mode == AuthMode.SignIn) "Welcome back! Enter your password" else "Create your account",
    )
    StepSubtitle(
        if (state.mode == AuthMode.SignIn) {
            "Signing in as ${state.email}"
        } else {
            "New account for ${state.email}. We'll create it with the details below."
        },
    )
    Spacer(modifier = Modifier.height(UkTheme.space.step5))
    state.registered?.let { NoteBanner(it); Spacer(modifier = Modifier.height(UkTheme.space.step3)) }
    state.error?.let { ErrorBanner(it); Spacer(modifier = Modifier.height(UkTheme.space.step3)) }

    if (state.mode == AuthMode.SignUp) {
        UkTextField(
            value = state.fullName,
            onValueChange = { value -> viewModel.update { it.copy(fullName = value) } },
            label = "Full name",
            error = state.fieldErrors["fullName"],
        )
        Spacer(modifier = Modifier.height(UkTheme.space.step3))
        UkTextField(
            value = state.phone,
            onValueChange = { value -> viewModel.update { it.copy(phone = value) } },
            label = "Phone (optional)",
            supporting = "0803 123 4567",
            keyboardType = KeyboardType.Phone,
            error = state.fieldErrors["phone"],
        )
        Spacer(modifier = Modifier.height(UkTheme.space.step3))
    }

    UkTextField(
        value = state.password,
        onValueChange = { value -> viewModel.update { it.copy(password = value) } },
        label = "Password",
        supporting = if (state.mode == AuthMode.SignUp) "At least 10 characters." else null,
        isPassword = true,
        passwordVisible = passwordVisible,
        imeAction = ImeAction.Done,
        error = state.fieldErrors["password"],
        trailingIcon = {
            IconButton(onClick = { passwordVisible = !passwordVisible }) {
                Icon(
                    imageVector = if (passwordVisible) Icons.Filled.VisibilityOff else Icons.Filled.Visibility,
                    contentDescription = if (passwordVisible) "Hide password" else "Show password",
                    tint = UkTheme.colors.inkMuted,
                )
            }
        },
    )

    if (state.mode == AuthMode.SignIn) {
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
            UkButton(
                text = "Forgot your password?",
                onClick = { viewModel.goToStep(AuthStep.Forgot) },
                tone = UkButtonTone.Ghost,
            )
        }
    }

    Spacer(modifier = Modifier.height(UkTheme.space.step4))
    DeepGreenPillButton(
        text = if (state.mode == AuthMode.SignIn) "Log in" else "Create account",
        onClick = viewModel::submit,
        enabled = state.canSubmit,
        loading = state.busy,
    )

    Spacer(modifier = Modifier.height(UkTheme.space.step3))
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = if (state.mode == AuthMode.SignIn) "New to Unique? " else "Already have an account? ",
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
}

@Composable
private fun ForgotStep(state: SignInUiState, viewModel: SignInViewModel) {
    StepIllustration(Icons.Filled.Lock)
    StepHeadline("Forgot your password?")
    StepSubtitle("Enter the email for your account and we'll send you a link to set a new password.")
    Spacer(modifier = Modifier.height(UkTheme.space.step5))
    state.error?.let { ErrorBanner(it); Spacer(modifier = Modifier.height(UkTheme.space.step3)) }
    UkTextField(
        value = state.email,
        onValueChange = { value -> viewModel.update { it.copy(email = value) } },
        label = "Email",
        keyboardType = KeyboardType.Email,
        imeAction = ImeAction.Done,
        error = state.fieldErrors["email"],
    )
    Spacer(modifier = Modifier.height(UkTheme.space.step6))
    DeepGreenPillButton(
        text = "Send the link",
        onClick = viewModel::requestPasswordReset,
        enabled = state.isEmailValid && !state.busy,
        loading = state.busy,
    )
}

@Composable
private fun CheckEmailStep(state: SignInUiState, viewModel: SignInViewModel) {
    StepIllustration(Icons.Filled.MailOutline)
    StepHeadline("Check your email")
    StepSubtitle(
        "We've sent a password reset link to ${state.email}. " +
            (state.registered ?: "If that address has an account, the link is on its way."),
    )
    Spacer(modifier = Modifier.height(UkTheme.space.step6))
    DeepGreenPillButton(
        text = "Go to login",
        onClick = {
            viewModel.setMode(AuthMode.SignIn)
            viewModel.goToStep(AuthStep.Password)
        },
        enabled = !state.busy,
    )
    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center) {
        UkButton(
            text = "Resend link",
            onClick = viewModel::requestPasswordReset,
            tone = UkButtonTone.Ghost,
            enabled = !state.busy,
        )
    }
}

/* --------------------------------------------------------------------- code */

@Composable
private fun CodeStep(state: SignInUiState, viewModel: SignInViewModel) {
    // Resend countdown, kept in the UI: it is a courtesy pause between taps,
    // not a rule — the server's rate limiter is the rule, and its 429 is
    // shown as sent if this is ever outrun. Each resend restarts it.
    var resendEpoch by remember { mutableIntStateOf(0) }
    var resendSecondsLeft by remember { mutableIntStateOf(60) }
    LaunchedEffect(resendEpoch) {
        resendSecondsLeft = 60
        while (resendSecondsLeft > 0) {
            delay(1_000)
            resendSecondsLeft -= 1
        }
    }
    val otherChannel = when (state.phoneChannel) {
        PhoneChannel.Sms -> PhoneChannel.WhatsApp
        PhoneChannel.WhatsApp -> PhoneChannel.Sms
    }
    val canResend = resendSecondsLeft == 0 && !state.busy && !state.phoneBusy

    StepIllustration(Icons.Filled.Sms)
    StepHeadline("Enter the code")
    StepSubtitle(
        "We sent a 6-digit code by ${state.phoneChannel.label} to ${state.normalisedLoginPhone}. " +
            "It expires in 10 minutes.",
    )
    Spacer(modifier = Modifier.height(UkTheme.space.step5))
    state.error?.let { ErrorBanner(it); Spacer(modifier = Modifier.height(UkTheme.space.step3)) }

    // Not UkTextField: a code wants big, letter-spaced, centred digits, and
    // that is a text style the shared field does not carry. The colours and
    // shape are UkTextField's own, copied so the two fields read as one set.
    OutlinedTextField(
        value = state.code,
        onValueChange = viewModel::updateCode,
        label = { Text(text = "6-digit code", style = UkTheme.type.label) },
        isError = state.error != null,
        enabled = !state.busy,
        singleLine = true,
        keyboardOptions = KeyboardOptions(
            keyboardType = KeyboardType.NumberPassword,
            imeAction = ImeAction.Done,
        ),
        textStyle = TextStyle(
            fontSize = 28.sp,
            fontWeight = FontWeight.Bold,
            letterSpacing = 10.sp,
            textAlign = TextAlign.Center,
        ),
        shape = RoundedCornerShape(UkTheme.radii.md),
        colors = OutlinedTextFieldDefaults.colors(
            focusedBorderColor = UkTheme.colors.primary,
            unfocusedBorderColor = UkTheme.colors.lineControl,
            errorBorderColor = UkTheme.colors.danger,
            focusedLabelColor = UkTheme.colors.primaryInk,
            unfocusedLabelColor = UkTheme.colors.inkMuted,
            errorLabelColor = UkTheme.colors.danger,
            focusedTextColor = UkTheme.colors.ink,
            unfocusedTextColor = UkTheme.colors.ink,
            cursorColor = UkTheme.colors.primary,
        ),
        modifier = Modifier.fillMaxWidth(),
    )

    Spacer(modifier = Modifier.height(UkTheme.space.step6))
    DeepGreenPillButton(
        text = "Verify",
        onClick = viewModel::verifyPhoneCode,
        enabled = state.canVerifyCode,
        loading = state.busy,
    )

    Spacer(modifier = Modifier.height(UkTheme.space.step3))
    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center) {
        UkButton(
            text = if (resendSecondsLeft > 0) {
                "Resend code in ${resendSecondsLeft}s"
            } else {
                "Resend code"
            },
            onClick = {
                resendEpoch += 1
                viewModel.requestPhoneCode(state.phoneChannel)
            },
            tone = UkButtonTone.Ghost,
            enabled = canResend,
            loading = state.phoneBusy,
        )
    }
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = "Didn't get it? ",
            style = UkTheme.type.body,
            color = UkTheme.colors.inkMuted,
        )
        UkButton(
            text = "Send by ${otherChannel.label} instead",
            onClick = {
                resendEpoch += 1
                viewModel.requestPhoneCode(otherChannel)
            },
            tone = UkButtonTone.Ghost,
            enabled = canResend,
        )
    }
}
