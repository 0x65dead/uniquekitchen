package com.uniquekitchen.app.feature.design

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.uniquekitchen.app.core.designsystem.component.UkButton
import com.uniquekitchen.app.core.designsystem.component.UkChip
import com.uniquekitchen.app.core.designsystem.component.UkDivider
import com.uniquekitchen.app.core.designsystem.component.UkTextField
import com.uniquekitchen.app.core.designsystem.component.UkTopBar
import com.uniquekitchen.app.core.designsystem.theme.UkTheme

/**
 * The fitted-kitchen enquiry.
 *
 * Eight steps, and only two of them are compulsory: the layout and how to reach
 * you. Everything else may be skipped, because somebody who does not yet know
 * their worktop finish is exactly the person this service is for, and a wizard
 * that insisted on all eight answers would lose them at step four.
 *
 * Open to guests. No sign-in wall anywhere in this flow — a kitchen is specified
 * long before anybody wants an account.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun KitchenDesignScreen(
    onBack: () -> Unit,
    onFinished: () -> Unit,
    modifier: Modifier = Modifier,
    viewModel: KitchenDesignViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val states by viewModel.deliveryStates.collectAsStateWithLifecycle()

    val reference = state.reference
    if (reference != null) {
        EnquiryReceipt(reference = reference, reused = state.reused, onDone = onFinished)
        return
    }

    Scaffold(
        topBar = {
            UkTopBar(
                title = "Kitchen design",
                // Back walks the wizard backwards first, and leaves the screen
                // only from step one. Losing seven answers to a stray back
                // press is the defect this avoids.
                onBack = { if (!viewModel.back()) onBack() },
            )
        },
        bottomBar = {
            StepFooter(
                step = state.step,
                canAdvance = state.canAdvance,
                submitting = state.submitting,
                isLast = state.isLastStep,
                onNext = viewModel::next,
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
            verticalArrangement = Arrangement.spacedBy(UkTheme.space.step4),
        ) {
            StepHeader(step = state.step)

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

            when (state.step) {
                DesignStep.Layout -> ChoiceList(
                    choices = LayoutChoices,
                    selected = state.form.layout,
                    onPick = { value -> viewModel.update { it.copy(layout = value) } },
                )

                DesignStep.Dimensions -> Column(
                    verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
                ) {
                    Text(
                        text = "In millimetres, and a rough figure is fine — we measure " +
                            "the room properly before anything is made.",
                        style = UkTheme.type.bodySmall,
                        color = UkTheme.colors.inkMuted,
                    )
                    MeasurementField(
                        value = state.form.lengthMm,
                        label = "Length (mm)",
                        onChange = { value -> viewModel.update { it.copy(lengthMm = value) } },
                    )
                    MeasurementField(
                        value = state.form.widthMm,
                        label = "Width (mm)",
                        onChange = { value -> viewModel.update { it.copy(widthMm = value) } },
                    )
                    MeasurementField(
                        value = state.form.heightMm,
                        label = "Ceiling height (mm)",
                        onChange = { value -> viewModel.update { it.copy(heightMm = value) } },
                    )
                }

                DesignStep.Style -> ChoiceList(
                    choices = StyleChoices,
                    selected = state.form.style,
                    onPick = { value -> viewModel.update { it.copy(style = value) } },
                )

                DesignStep.Material -> ChoiceList(
                    choices = MaterialChoices,
                    selected = state.form.material,
                    onPick = { value -> viewModel.update { it.copy(material = value) } },
                )

                DesignStep.Budget -> Column(
                    verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
                ) {
                    Text(
                        text = "A range in naira. This shapes what we propose; it is not " +
                            "a quote and nothing is committed.",
                        style = UkTheme.type.bodySmall,
                        color = UkTheme.colors.inkMuted,
                    )
                    UkTextField(
                        value = state.form.budgetMinNaira,
                        onValueChange = { value ->
                            viewModel.update { it.copy(budgetMinNaira = value) }
                        },
                        label = "From (₦)",
                        keyboardType = KeyboardType.Number,
                    )
                    UkTextField(
                        value = state.form.budgetMaxNaira,
                        onValueChange = { value ->
                            viewModel.update { it.copy(budgetMaxNaira = value) }
                        },
                        label = "To (₦)",
                        keyboardType = KeyboardType.Number,
                        error = if (!state.budgetIsCoherent) {
                            "The maximum must be at least the minimum"
                        } else {
                            null
                        },
                    )
                }

                DesignStep.Timeline -> Column(
                    verticalArrangement = Arrangement.spacedBy(UkTheme.space.step4),
                ) {
                    ChoiceList(
                        choices = TimelineChoices,
                        selected = state.form.timeline,
                        onPick = { value -> viewModel.update { it.copy(timeline = value) } },
                    )
                    UkDivider()
                    Text(
                        text = "Anything we need to leave space for?",
                        style = UkTheme.type.titleSmall,
                        color = UkTheme.colors.ink,
                    )
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
                        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
                    ) {
                        ApplianceChoices.forEach { appliance ->
                            UkChip(
                                text = appliance,
                                selected = appliance in state.form.appliances,
                                onClick = { viewModel.toggleAppliance(appliance) },
                            )
                        }
                    }
                }

                DesignStep.Photos -> PhotoStep(signedIn = state.signedIn)

                DesignStep.Contact -> Column(
                    verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
                ) {
                    UkTextField(
                        value = state.form.contactName,
                        onValueChange = { value ->
                            viewModel.update { it.copy(contactName = value) }
                        },
                        label = "Your name",
                        error = state.fieldErrors["contactName"],
                    )
                    UkTextField(
                        value = state.form.contactPhone,
                        onValueChange = { value ->
                            viewModel.update { it.copy(contactPhone = value) }
                        },
                        label = "Phone",
                        supporting = "0803 123 4567",
                        keyboardType = KeyboardType.Phone,
                        error = state.fieldErrors["contactPhone"],
                    )
                    UkTextField(
                        value = state.form.contactEmail,
                        onValueChange = { value ->
                            viewModel.update { it.copy(contactEmail = value) }
                        },
                        label = "Email (optional)",
                        keyboardType = KeyboardType.Email,
                        error = state.fieldErrors["contactEmail"],
                    )
                    if (states.isNotEmpty()) {
                        Text(
                            text = "Which state?",
                            style = UkTheme.type.label,
                            color = UkTheme.colors.inkMuted,
                        )
                        FlowRow(
                            horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
                            verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
                        ) {
                            states.forEach { candidate ->
                                UkChip(
                                    text = candidate,
                                    selected = candidate == state.form.state,
                                    onClick = { viewModel.update { it.copy(state = candidate) } },
                                )
                            }
                        }
                    }
                    UkTextField(
                        value = state.form.city,
                        onValueChange = { value -> viewModel.update { it.copy(city = value) } },
                        label = "City or town (optional)",
                    )
                    UkTextField(
                        value = state.form.notes,
                        onValueChange = { value -> viewModel.update { it.copy(notes = value) } },
                        label = "Anything else (optional)",
                        placeholder = "Access, existing units, what you want to keep",
                        singleLine = false,
                        minLines = 3,
                        imeAction = ImeAction.Done,
                    )
                }
            }
        }
    }
}

@Composable
private fun StepHeader(step: DesignStep) {
    Column(verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2)) {
        Text(
            text = "Step ${step.number} of ${DesignStep.count}",
            style = UkTheme.type.eyebrow,
            color = UkTheme.colors.brassInk,
        )
        Text(
            text = step.title,
            style = UkTheme.type.displaySmall,
            color = UkTheme.colors.ink,
        )
        // A plain proportional bar, announced as a percentage rather than left
        // as decoration a screen reader skips.
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(4.dp)
                .background(UkTheme.colors.line, RoundedCornerShape(UkTheme.radii.pill))
                .semantics {
                    contentDescription =
                        "Step ${step.number} of ${DesignStep.count}"
                },
        ) {
            Box(
                modifier = Modifier
                    .fillMaxWidth(step.number.toFloat() / DesignStep.count)
                    .height(4.dp)
                    .background(UkTheme.colors.inkMuted, RoundedCornerShape(UkTheme.radii.pill)),
            )
        }
    }
}

@Composable
private fun ChoiceList(
    choices: List<KitchenChoice>,
    selected: String?,
    onPick: (String) -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(UkTheme.space.step1)) {
        choices.forEach { choice ->
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    // The whole row is the target, so a one-handed tap does not
                    // have to land on a 20dp radio button.
                    .selectable(
                        selected = choice.value == selected,
                        role = Role.RadioButton,
                        onClick = { onPick(choice.value) },
                    )
                    .padding(vertical = UkTheme.space.step3),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
            ) {
                RadioButton(selected = choice.value == selected, onClick = null)
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = choice.label,
                        style = UkTheme.type.body,
                        color = UkTheme.colors.ink,
                    )
                    if (choice.hint.isNotEmpty()) {
                        Text(
                            text = choice.hint,
                            style = UkTheme.type.bodySmall,
                            color = UkTheme.colors.inkMuted,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun MeasurementField(value: String, label: String, onChange: (String) -> Unit) {
    UkTextField(
        value = value,
        onValueChange = onChange,
        label = label,
        keyboardType = KeyboardType.Number,
        error = if (parseAmount(value) == AmountInput.Invalid) {
            "Digits only, for example 3200"
        } else {
            null
        },
    )
}

/**
 * The photo step, which honestly cannot take a photo.
 *
 * `POST /api/media/signed-url` requires a session, and this enquiry is open to
 * guests — so a guest reaching this step can upload nothing at all. Rather than
 * showing a picker and discarding the result, the step says so and offers the
 * notes field instead. Recorded in BACKEND_GAP.md §4.
 */
@Composable
private fun PhotoStep(signedIn: Boolean) {
    Column(verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3)) {
        Text(
            text = if (signedIn) {
                "Photos help a lot, and uploading them is on the website for now. " +
                    "Open your account on uniquekitchen and add them to this enquiry " +
                    "after you send it — or describe the room in the next step."
            } else {
                "Photos help a lot, but uploading needs an account. You can send this " +
                    "enquiry without them and describe the room in the next step; we " +
                    "will ask for photos when we call."
            },
            style = UkTheme.type.body,
            color = UkTheme.colors.inkMuted,
        )
        Text(
            text = "Nothing here is required.",
            style = UkTheme.type.bodySmall,
            color = UkTheme.colors.inkSubtle,
        )
    }
}

@Composable
private fun StepFooter(
    step: DesignStep,
    canAdvance: Boolean,
    submitting: Boolean,
    isLast: Boolean,
    onNext: () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(UkTheme.colors.surface)
            .navigationBarsPadding()
            .padding(UkTheme.space.step4),
    ) {
        UkButton(
            text = if (isLast) "Send enquiry" else "Continue",
            onClick = onNext,
            enabled = canAdvance,
            loading = submitting,
            modifier = Modifier.fillMaxWidth(),
        )
        if (step == DesignStep.Layout && !canAdvance) {
            Text(
                text = "Choose a layout to continue.",
                style = UkTheme.type.bodySmall,
                color = UkTheme.colors.inkMuted,
                modifier = Modifier.padding(top = UkTheme.space.step2),
            )
        }
    }
}

/**
 * The receipt.
 *
 * Shows the server's reference, and says plainly when the server matched this
 * to an enquiry it already had — "we already have this" is more useful than a
 * second reference for the same request.
 */
@Composable
private fun EnquiryReceipt(reference: String, reused: Boolean, onDone: () -> Unit) {
    Scaffold(containerColor = UkTheme.colors.chalk) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(UkTheme.space.gutter),
            verticalArrangement = Arrangement.spacedBy(UkTheme.space.step4),
        ) {
            Text(
                text = if (reused) "We already have this enquiry" else "Thank you",
                style = UkTheme.type.displayMedium,
                color = UkTheme.colors.ink,
            )
            Text(
                text = if (reused) {
                    "We matched this to an enquiry you already sent, so we have not " +
                        "created a second one. Our team will be in touch about it."
                } else {
                    "Our design team will call you to arrange a measurement. " +
                        "Keep this reference for any questions."
                },
                style = UkTheme.type.body,
                color = UkTheme.colors.inkMuted,
            )
            Text(
                text = reference,
                style = UkTheme.type.mono,
                color = UkTheme.colors.ink,
                modifier = Modifier
                    .fillMaxWidth()
                    .background(UkTheme.colors.surface, RoundedCornerShape(UkTheme.radii.md))
                    .padding(UkTheme.space.step4)
                    .semantics { contentDescription = "Your reference is $reference" },
            )
            UkButton(
                text = "Back to the shop",
                onClick = onDone,
                modifier = Modifier.fillMaxWidth(),
            )
        }
    }
}
