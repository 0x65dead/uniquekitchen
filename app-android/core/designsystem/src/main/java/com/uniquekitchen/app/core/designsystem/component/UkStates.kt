package com.uniquekitchen.app.core.designsystem.component

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Inventory2
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.uniquekitchen.app.core.common.UkError
import com.uniquekitchen.app.core.designsystem.theme.UkTheme

/**
 * The three states every screen in this app has to be able to be.
 *
 * They live in the design system, together, because the audit's finding was not
 * that any one screen handled them badly — it was that each screen invented its
 * own, and several invented nothing at all ("empty department states that
 * strand the user"). A shared component means a new screen cannot forget, and
 * means "retry" and "explain, then offer one supported action" look the same
 * everywhere.
 *
 * The rule each of these follows: **say what happened, then offer exactly one
 * way forward.** Two buttons on an error state is a quiz.
 */
@Composable
private fun UkStateBlock(
    icon: ImageVector,
    title: String,
    body: String,
    modifier: Modifier = Modifier,
    action: (@Composable () -> Unit)? = null,
    secondaryAction: (@Composable () -> Unit)? = null,
) {
    Column(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = UkTheme.space.gutter, vertical = UkTheme.space.step10),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
    ) {
        Icon(
            imageVector = icon,
            // Decorative: the heading below says the same thing in words, and a
            // screen reader announcing "error icon, Something went wrong" says
            // it twice.
            contentDescription = null,
            tint = UkTheme.colors.inkSubtle,
            modifier = Modifier.size(32.dp),
        )
        Text(
            text = title,
            style = UkTheme.type.titleMedium,
            color = UkTheme.colors.ink,
            textAlign = TextAlign.Center,
        )
        Text(
            text = body,
            style = UkTheme.type.body,
            color = UkTheme.colors.inkMuted,
            textAlign = TextAlign.Center,
        )
        if (action != null || secondaryAction != null) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = UkTheme.space.step2),
                horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                action?.invoke()
                secondaryAction?.invoke()
            }
        }
    }
}

/**
 * An error, with a retry.
 *
 * The wording comes from the error *kind*, not from the exception: a customer
 * has no use for "SocketTimeoutException", and a [UkError.Refused] already
 * carries wording the server wrote for them, which is shown verbatim.
 */
@Composable
fun UkErrorState(
    error: UkError,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val (title, body) = when (error) {
        UkError.Offline -> "You are offline" to
            "We will load this as soon as you have a connection."
        is UkError.Timeout -> "That took too long" to
            "The connection dropped before we finished. Try again."
        is UkError.Refused -> "We could not do that" to error.message
        UkError.Unauthenticated -> "Please sign in" to
            "Your session has ended. Sign in to carry on where you left off."
        UkError.NotFound -> "Not here any more" to
            "This may have been removed or renamed."
        is UkError.RateLimited -> "Too many tries" to error.message
        is UkError.Unexpected -> "Something went wrong" to
            "This is on us, not on you. Try again in a moment."
    }

    UkStateBlock(
        icon = if (error is UkError.Offline) Icons.Outlined.CloudOff else Icons.Outlined.ErrorOutline,
        title = title,
        body = body,
        modifier = modifier,
        action = { UkButton(text = "Try again", onClick = onRetry, tone = UkButtonTone.Secondary) },
    )
}

/**
 * An empty state that explains and offers one way on.
 *
 * `actionLabel` and `onAction` are both-or-neither on purpose. The failure this
 * replaces is an empty department page with nothing but a heading — a dead end
 * the customer can only back out of.
 */
@Composable
fun UkEmptyState(
    title: String,
    body: String,
    modifier: Modifier = Modifier,
    actionLabel: String? = null,
    onAction: (() -> Unit)? = null,
    secondaryActionLabel: String? = null,
    onSecondaryAction: (() -> Unit)? = null,
) {
    UkStateBlock(
        icon = Icons.Outlined.Inventory2,
        title = title,
        body = body,
        modifier = modifier,
        action = if (actionLabel != null && onAction != null) {
            { UkButton(text = actionLabel, onClick = onAction, tone = UkButtonTone.Secondary) }
        } else {
            null
        },
        secondaryAction = if (secondaryActionLabel != null && onSecondaryAction != null) {
            { UkButton(text = secondaryActionLabel, onClick = onSecondaryAction, tone = UkButtonTone.Primary) }
        } else {
            null
        },
    )
}
