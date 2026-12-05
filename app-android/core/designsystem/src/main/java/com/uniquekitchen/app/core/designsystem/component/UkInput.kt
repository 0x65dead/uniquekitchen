package com.uniquekitchen.app.core.designsystem.component

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Remove
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.uniquekitchen.app.core.designsystem.theme.UkTheme

/**
 * A text field, with its error underneath rather than inside.
 *
 * Why the error is a separate line and not a replaced label: the label is what
 * the customer needs to re-read when they are fixing a mistake, and a field
 * whose label has become "Enter a valid Nigerian phone number" no longer says
 * which field it is. On a long checkout form that difference is a form people
 * can finish and one they abandon.
 *
 * [error] is the server's own wording wherever there is one — the mobile API
 * returns `fields` keyed by the schema path the value was sent under
 * (`deliveryAddress.state`), so a screen looks its error up by the same name
 * it sent.
 */
@Composable
fun UkTextField(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    modifier: Modifier = Modifier,
    error: String? = null,
    supporting: String? = null,
    enabled: Boolean = true,
    singleLine: Boolean = true,
    minLines: Int = 1,
    keyboardType: KeyboardType = KeyboardType.Text,
    imeAction: ImeAction = ImeAction.Next,
    isPassword: Boolean = false,
    placeholder: String? = null,
    /** When [isPassword], whether the password is currently shown in plain text. */
    passwordVisible: Boolean = false,
    trailingIcon: (@Composable () -> Unit)? = null,
) {
    Column(modifier = modifier.fillMaxWidth()) {
        // The label sits ABOVE the field, as the checkout form in the
        // owner's demo video draws it — always visible, never shrunk into
        // the border the way a floating label is once the field has text.
        Text(
            text = label,
            style = UkTheme.type.label,
            color = if (error != null) UkTheme.colors.danger else UkTheme.colors.inkMuted,
            modifier = Modifier.padding(bottom = UkTheme.space.step1),
        )
        OutlinedTextField(
            value = value,
            onValueChange = onValueChange,
            placeholder = placeholder?.let {
                { Text(text = it, style = UkTheme.type.body, color = UkTheme.colors.inkSubtle) }
            },
            isError = error != null,
            enabled = enabled,
            singleLine = singleLine,
            minLines = minLines,
            visualTransformation = if (isPassword && !passwordVisible) {
                PasswordVisualTransformation()
            } else {
                VisualTransformation.None
            },
            trailingIcon = trailingIcon,
            keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(
                keyboardType = keyboardType,
                imeAction = imeAction,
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
            modifier = Modifier.fillMaxWidth(),
        )
        val helper = error ?: supporting
        if (helper != null) {
            Text(
                text = helper,
                style = UkTheme.type.bodySmall,
                color = if (error != null) UkTheme.colors.danger else UkTheme.colors.inkMuted,
                modifier = Modifier.padding(
                    start = UkTheme.space.step4,
                    top = UkTheme.space.step1,
                ),
            )
        }
    }
}

/**
 * The quantity stepper.
 *
 * Two things it does not do. It does not let the customer past [max], which is
 * the server's `maxQuantity` for that line — a stepper that can reach 5 when
 * stock is 2 is a refusal waiting to happen. And it does not change the number
 * itself: [onChange] fires, the server answers, and the caller re-renders from
 * the response. While [busy] it stops accepting taps rather than queueing them.
 *
 * Down to zero is allowed and means "remove", which is what a stepper pressed
 * to the floor means to everybody who has ever used one.
 */
@Composable
fun UkQuantityStepper(
    quantity: Int,
    onChange: (Int) -> Unit,
    modifier: Modifier = Modifier,
    /** Null where the merchant does not track stock: no ceiling to enforce. */
    max: Int? = null,
    min: Int = 0,
    busy: Boolean = false,
    itemLabel: String? = null,
) {
    val canDecrease = !busy && quantity > min
    val canIncrease = !busy && (max == null || quantity < max)
    val subject = itemLabel?.let { " of $it" } ?: ""

    Row(
        modifier = modifier,
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step1),
    ) {
        IconButton(
            onClick = { onChange(quantity - 1) },
            enabled = canDecrease,
            modifier = Modifier
                .size(UkTheme.space.minTouchTarget)
                .semantics {
                    contentDescription =
                        if (quantity - 1 <= 0) "Remove$subject" else "Decrease quantity$subject"
                },
        ) {
            Icon(
                imageVector = Icons.Rounded.Remove,
                contentDescription = null,
                tint = if (canDecrease) UkTheme.colors.ink else UkTheme.colors.inkSubtle,
            )
        }

        // The count sits in a yellow box, as the cart in the owner's demo
        // video draws it. Fixed width so 9 → 10 does not nudge the buttons.
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier
                .width(36.dp)
                .background(UkTheme.colors.brandYellow, RoundedCornerShape(UkTheme.radii.sm))
                .padding(vertical = UkTheme.space.step1)
                .semantics { contentDescription = "Quantity $quantity$subject" },
        ) {
            Text(
                text = quantity.toString(),
                style = UkTheme.type.titleSmall,
                color = UkTheme.colors.onBrandYellow,
                textAlign = TextAlign.Center,
            )
        }

        IconButton(
            onClick = { onChange(quantity + 1) },
            enabled = canIncrease,
            modifier = Modifier
                .size(UkTheme.space.minTouchTarget)
                .semantics { contentDescription = "Increase quantity$subject" },
        ) {
            // A filled green box for "+", again as the video's cart draws
            // it; the button itself keeps its full 48dp touch target.
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .size(32.dp)
                    .background(
                        if (canIncrease) UkTheme.colors.primary else UkTheme.colors.surfaceSunken,
                        RoundedCornerShape(UkTheme.radii.sm),
                    ),
            ) {
                Icon(
                    imageVector = Icons.Rounded.Add,
                    contentDescription = null,
                    tint = if (canIncrease) UkTheme.colors.onDark else UkTheme.colors.inkSubtle,
                    modifier = Modifier.size(18.dp),
                )
            }
        }
    }
}
