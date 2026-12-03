package com.uniquekitchen.app.feature.account

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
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
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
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
 * The Welcome and Code steps are dressed as the owner's onboarding video
 * has them (logo lockup on yellow, banner with its yellow strip, flag
 * phone field, WhatsApp/SMS side by side; a yellow "Verify Code" bar and
 * six digit boxes on Code). That is presentation only — every method,
 * field and step below is the real flow the video was made from.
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
                // The Code step alone gets the onboarding video's yellow bar
                // ("Verify Code"); the other steps keep the quiet back circle.
                topBarTitle = if (state.step == AuthStep.Code) "Verify Code" else null,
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
        // Yellow top area with the logo lockup centred, as the onboarding
        // video shows it. The video's lockup is the owner's logo image;
        // here it is a drawn lockup (see LogoLockup) because the exact
        // logo is a raster and this change ships as text — the raster is
        // prepared and can take this composable's place unchanged.
        Box(
            modifier = Modifier.fillMaxWidth().padding(top = 40.dp, bottom = 16.dp),
            contentAlignment = Alignment.Center,
        ) {
            LogoLockup()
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
            // Banner, as the onboarding video frames it: a kitchenware
            // banner over a yellow strip carrying the line. The banner is
            // a vector recreation of the video's (welcome_banner.xml — the
            // approved raster illustration can replace that one file when
            // a binary-capable push route exists). The old cream card's
            // second line ("Pots, appliances and more…") goes with the
            // card — the video's banner carries the one line, and the
            // strip is real text, not baked into the image, so it stays
            // legible and readable by a screen reader.
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(UkTheme.radii.lg)),
            ) {
                Image(
                    painter = painterResource(id = R.drawable.welcome_banner),
                    contentDescription = null,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxWidth().height(118.dp),
                )
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(UkTheme.colors.brandYellow)
                        .padding(
                            horizontal = UkTheme.space.step3,
                            vertical = UkTheme.space.step2,
                        ),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = "Kitchenware delivered to your door",
                        style = UkTheme.type.titleSmall.copy(fontWeight = FontWeight.Bold),
                        color = UkTheme.colors.onBrandYellow,
                        textAlign = TextAlign.Center,
                    )
                }
            }

            Text(
                text = "Welcome!",
                style = UkTheme.type.displayLarge.copy(fontWeight = FontWeight.Black),
                color = UkTheme.colors.primaryInk,
            )
            Text(
                text = "Sign in to continue shopping with Unique Kitchen.",
                style = UkTheme.type.body,
                color = UkTheme.colors.inkMuted,
            )

            state.error?.let { ErrorBanner(it) }

            // The phone block, first — Glovo's order, and the fastest way in
            // for a customer who knows their number but not their password.
            // The field is the video's: flag at the left, "+234" at the
            // right, "Phone Number" as the placeholder. It drives the same
            // state the UkTextField drove; only the dressing is its own.
            WelcomePhoneField(
                value = state.loginPhone,
                onValueChange = onPhoneChange,
                error = state.fieldErrors["phone"],
            )

            // WhatsApp and SMS side by side, as the video has them: green
            // WhatsApp pill, brand-yellow SMS pill. The palette has no
            // orange token and the video's orange is its yellow warmed —
            // brandYellow is that yellow, with the dark foreground the
            // palette pairs with it.
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
            ) {
                ChannelPillButton(
                    text = "WhatsApp",
                    onClick = onWhatsAppClick,
                    enabled = !state.busy && !state.phoneBusy,
                    loading = state.phoneBusy && state.phoneChannel == PhoneChannel.WhatsApp,
                    containerColor = UkTheme.colors.primary,
                    contentColor = UkTheme.colors.onDark,
                    modifier = Modifier.weight(1f),
                    icon = {
                        Icon(
                            painter = painterResource(id = R.drawable.ic_whatsapp),
                            contentDescription = null,
                            modifier = Modifier.size(20.dp),
                        )
                    },
                )
                ChannelPillButton(
                    text = "SMS",
                    onClick = onSmsClick,
                    enabled = !state.busy && !state.phoneBusy,
                    loading = state.phoneBusy && state.phoneChannel == PhoneChannel.Sms,
                    containerColor = UkTheme.colors.brandYellow,
                    contentColor = UkTheme.colors.onBrandYellow,
                    modifier = Modifier.weight(1f),
                    icon = {
                        Icon(
                            imageVector = Icons.Filled.Sms,
                            contentDescription = null,
                            modifier = Modifier.size(20.dp),
                        )
                    },
                )
            }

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

/** Nigeria's flag green. No palette token carries it, and a flag should be its own colours. */
private val NgFlagGreen = Color(0xFF008751)

/**
 * The logo lockup for the Welcome header: "Unique" in the deep green,
 * "Kitchen" in gold under its right half, the chef-hat cart emblem beside
 * them — the shape of the owner's logo, drawn with the app's type and a
 * vector emblem. The exact logo is a raster image; until a push route
 * that carries binaries exists, this stands in for it. Swapping in the
 * raster later is this one composable.
 */
@Composable
private fun LogoLockup() {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
    ) {
        Column {
            Text(
                text = "Unique",
                style = UkTheme.type.displayMedium.copy(fontWeight = FontWeight.Black),
                color = UkTheme.colors.primaryInk,
            )
            Text(
                text = "Kitchen",
                style = UkTheme.type.titleLarge.copy(fontWeight = FontWeight.Black),
                color = UkTheme.colors.brassInk,
                modifier = Modifier.padding(start = 30.dp),
            )
        }
        Image(
            painter = painterResource(id = R.drawable.ic_logo_emblem),
            contentDescription = null,
            modifier = Modifier.size(54.dp),
        )
    }
}

/**
 * The Welcome phone field, dressed as the onboarding video's: a Nigerian
 * flag at the left, "+234" at the right, "Phone Number" as the placeholder
 * instead of a floating label. The colours and shape are UkTextField's own,
 * copied the way the code step's field copies them, and the error sits
 * underneath for UkTextField's reason: a replaced label stops saying which
 * field it is. What the field drives is unchanged — the number as typed,
 * validated by the ViewModel and the server exactly as before.
 */
@Composable
private fun WelcomePhoneField(
    value: String,
    onValueChange: (String) -> Unit,
    error: String?,
) {
    Column(modifier = Modifier.fillMaxWidth()) {
        OutlinedTextField(
            value = value,
            onValueChange = onValueChange,
            placeholder = {
                Text(
                    text = "Phone Number",
                    style = UkTheme.type.body,
                    color = UkTheme.colors.inkSubtle,
                )
            },
            isError = error != null,
            singleLine = true,
            keyboardOptions = KeyboardOptions(
                keyboardType = KeyboardType.Phone,
                imeAction = ImeAction.Done,
            ),
            textStyle = UkTheme.type.body,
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
            leadingIcon = { NigerianFlag() },
            trailingIcon = {
                Text(
                    text = "+234",
                    style = UkTheme.type.body,
                    color = UkTheme.colors.inkMuted,
                )
            },
            modifier = Modifier.fillMaxWidth(),
        )
        if (error != null) {
            Text(
                text = error,
                style = UkTheme.type.bodySmall,
                color = UkTheme.colors.danger,
                modifier = Modifier.padding(
                    start = UkTheme.space.step4,
                    top = UkTheme.space.step1,
                ),
            )
        }
    }
}

/** The Nigerian flag as three stripes — drawn, so it is crisp at any density and needs no asset. */
@Composable
private fun NigerianFlag() {
    Row(
        modifier = Modifier
            .size(width = 26.dp, height = 18.dp)
            .border(0.5.dp, UkTheme.colors.line, RoundedCornerShape(3.dp))
            .clip(RoundedCornerShape(3.dp)),
    ) {
        Box(modifier = Modifier.weight(1f).fillMaxHeight().background(NgFlagGreen))
        Box(
            modifier = Modifier.weight(1f).fillMaxHeight()
                .background(UkTheme.colors.surface),
        )
        Box(modifier = Modifier.weight(1f).fillMaxHeight().background(NgFlagGreen))
    }
}

/**
 * One of the Welcome step's two channel pills. [DeepGreenPillButton] is the
 * full-width step CTA and forces its own width and colours; the video's
 * WhatsApp/SMS pair sit side by side at half width each in their own
 * colours, so they take this smaller sibling instead. Same 56dp pill, same
 * disabled treatment, same spinner-while-sending behaviour.
 */
@Composable
private fun ChannelPillButton(
    text: String,
    onClick: () -> Unit,
    enabled: Boolean,
    loading: Boolean = false,
    containerColor: Color,
    contentColor: Color,
    modifier: Modifier = Modifier,
    icon: @Composable () -> Unit,
) {
    Button(
        onClick = onClick,
        enabled = enabled && !loading,
        shape = RoundedCornerShape(UkTheme.radii.pill),
        colors = ButtonDefaults.buttonColors(
            containerColor = containerColor,
            contentColor = contentColor,
            disabledContainerColor = UkTheme.colors.surfaceSunken,
            disabledContentColor = UkTheme.colors.inkSubtle,
        ),
        modifier = modifier.height(56.dp),
    ) {
        if (loading) {
            CircularProgressIndicator(
                strokeWidth = 2.dp,
                color = contentColor,
                modifier = Modifier.size(18.dp),
            )
        } else {
            icon()
        }
        Spacer(modifier = Modifier.width(UkTheme.space.step2))
        Text(text = text, style = UkTheme.type.titleSmall.copy(fontWeight = FontWeight.Bold))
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
private fun StepScaffold(
    onStepBack: () -> Unit,
    topBarTitle: String? = null,
    content: @Composable () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(UkTheme.colors.surface)
            .verticalScroll(rememberScrollState())
            .imePadding(),
    ) {
        if (topBarTitle != null) {
            // The onboarding video's Code-step chrome: a full-width yellow
            // bar, back arrow at the left, the step's name centred. Only the
            // Code step passes a title — the other steps keep the quiet
            // back circle below, so the flow does not change its header
            // language halfway through.
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(UkTheme.colors.brandYellow)
                    .padding(
                        horizontal = UkTheme.space.step2,
                        vertical = UkTheme.space.step2,
                    ),
                contentAlignment = Alignment.Center,
            ) {
                IconButton(
                    onClick = onStepBack,
                    modifier = Modifier.align(Alignment.CenterStart).size(44.dp),
                ) {
                    Icon(
                        imageVector = Icons.AutoMirrored.Rounded.ArrowBack,
                        contentDescription = "Back",
                        tint = UkTheme.colors.onBrandYellow,
                    )
                }
                Text(
                    text = topBarTitle,
                    style = UkTheme.type.titleLarge.copy(fontWeight = FontWeight.Black),
                    color = UkTheme.colors.onBrandYellow,
                )
            }
        } else {
            // Back arrow in a light circle, top-left.
            Box(
                modifier = Modifier
                    .padding(
                        start = UkTheme.space.gutter,
                        top = UkTheme.space.step4,
                    )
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
        }
        Column(
            modifier = Modifier
                .padding(horizontal = UkTheme.space.gutter)
                .padding(
                    top = if (topBarTitle != null) UkTheme.space.step4 else 0.dp,
                    bottom = UkTheme.space.step4,
                ),
        ) {
            if (topBarTitle == null) {
                Spacer(modifier = Modifier.height(UkTheme.space.step5))
            }
            content()
        }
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

    // No illustration circle here: under the yellow "Verify Code" bar the
    // video goes straight to the headline, and the bar already carries the
    // step's identity.
    StepHeadline("Enter the code")
    StepSubtitle(
        "We sent a 6-digit code by ${state.phoneChannel.label} to ${state.normalisedLoginPhone}. " +
            "It expires in 10 minutes.",
    )
    Spacer(modifier = Modifier.height(UkTheme.space.step5))
    state.error?.let { ErrorBanner(it); Spacer(modifier = Modifier.height(UkTheme.space.step3)) }

    // Six separate boxes, as the video shows them — but one field, not six:
    // the state is a single string the ViewModel already owns (digits only,
    // six at most), and the boxes are only how that string is drawn. See
    // CodeDigitBoxes.
    CodeDigitBoxes(
        code = state.code,
        isError = state.error != null,
        enabled = !state.busy,
        onValueChange = viewModel::updateCode,
    )

    Spacer(modifier = Modifier.height(UkTheme.space.step6))
    DeepGreenPillButton(
        text = "VERIFY",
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

/**
 * The code as six boxes, drawn over one invisible [BasicTextField].
 *
 * The field itself is laid over the boxes at full size with transparent
 * text and no cursor, so a tap anywhere on the row focuses it and the
 * number keyboard opens, while what the customer sees is only the boxes:
 * each filled digit in its own cell, the next cell ringed as the active
 * one. The value is the ViewModel's single code string, unchanged —
 * [SignInViewModel.updateCode] still strips non-digits and caps it at six,
 * and `canVerifyCode` still reads its length, so nothing about how the
 * code is checked has moved.
 */
@Composable
private fun CodeDigitBoxes(
    code: String,
    isError: Boolean,
    enabled: Boolean,
    onValueChange: (String) -> Unit,
) {
    BasicTextField(
        value = code,
        onValueChange = onValueChange,
        enabled = enabled,
        singleLine = true,
        keyboardOptions = KeyboardOptions(
            keyboardType = KeyboardType.NumberPassword,
            imeAction = ImeAction.Done,
        ),
        cursorBrush = SolidColor(Color.Transparent),
        textStyle = TextStyle(color = Color.Transparent),
        modifier = Modifier
            .fillMaxWidth()
            .semantics { contentDescription = "6-digit code" },
        decorationBox = { innerTextField ->
            Box(modifier = Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
                ) {
                    repeat(6) { index ->
                        val digit = code.getOrNull(index)
                        val active = enabled && index == code.length
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .height(56.dp)
                                .border(
                                    width = if (active) 2.dp else 1.5.dp,
                                    color = when {
                                        isError -> UkTheme.colors.danger
                                        active -> UkTheme.colors.primaryInk
                                        else -> UkTheme.colors.lineControl
                                    },
                                    shape = RoundedCornerShape(UkTheme.radii.md),
                                )
                                .background(
                                    UkTheme.colors.surfaceSunken,
                                    RoundedCornerShape(UkTheme.radii.md),
                                ),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                text = digit?.toString() ?: "–",
                                style = TextStyle(
                                    fontSize = 24.sp,
                                    fontWeight = FontWeight.Bold,
                                ),
                                color = if (digit == null) {
                                    UkTheme.colors.inkSubtle
                                } else {
                                    UkTheme.colors.ink
                                },
                            )
                        }
                    }
                }
                // The real field, transparent and laid over the boxes so it
                // takes the taps and the typing; the boxes above are what
                // is seen.
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(56.dp)
                        .alpha(0f),
                ) {
                    innerTextField()
                }
            }
        },
    )
}
