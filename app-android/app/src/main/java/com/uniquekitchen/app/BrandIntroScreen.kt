package com.uniquekitchen.app

import android.net.Uri
import android.widget.VideoView
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.viewinterop.AndroidView

/**
 * The brand film, played once at the front of the app.
 *
 * Ten seconds of the logo animation on the brand cream, then [onFinished]
 * hands over to the real start destination. Three ways out, deliberately:
 * the film ends, the customer taps anywhere, or the film fails — a decode
 * error, a missing resource, anything — and the app proceeds immediately.
 * An intro that can trap a customer on a cream screen is worse than no
 * intro, so every failure path here calls the same finish.
 *
 * The player is the platform [VideoView] in an [AndroidView]: one bundled
 * clip at a known size does not justify a media framework, and the file is
 * in `res/raw`, so there is no network involved and nothing to buffer.
 *
 * The ground is the film's own background colour, not the brand cream.
 * The film was rendered on a slightly duller cream than `FFF4D4` — sampled
 * from the edges of its frames, it is `F8EEE0` — and that small difference
 * was enough to draw the film's rectangle on the screen: a brighter page
 * around a duller film reads as a pasted video. Painting the page the
 * film's exact edge colour makes the rectangle disappear; the film simply
 * appears, full width, on a continuous ground. It is a fixed colour rather
 * than `UkTheme.colors.chalk` for the same reason: chalk flips to espresso
 * in dark mode, and a dark frame around a cream film would be a border
 * again.
 */
@Composable
fun BrandIntroScreen(onFinished: () -> Unit) {
    // Finish exactly once. The completion listener, a tap and an error can
    // race each other, and navigating twice would put two copies of the
    // start destination on the stack.
    val finished = remember { mutableStateOf(false) }
    val currentOnFinished = rememberUpdatedState(onFinished)
    val finish: () -> Unit = remember {
        {
            if (!finished.value) {
                finished.value = true
                currentOnFinished.value()
            }
        }
    }

    val player = remember { mutableStateOf<VideoView?>(null) }
    DisposableEffect(Unit) {
        onDispose { runCatching { player.value?.stopPlayback() } }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color(0xFFF8EEE0))
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
            ) { finish() },
        contentAlignment = Alignment.Center,
    ) {
        AndroidView(
            // The film is landscape (1296×704): full width, its own height,
            // centred — the cream above and below is the page ground showing
            // through, not a crop. Nothing is stretched to fill the portrait
            // screen, which would fatten the wordmark it ends on.
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(1296f / 704f),
            factory = { context ->
                VideoView(context).apply {
                    player.value = this
                    setOnCompletionListener { finish() }
                    setOnErrorListener { _, _, _ ->
                        finish()
                        true
                    }
                    val uri = Uri.parse(
                        "android.resource://${context.packageName}/${R.raw.brand_intro}",
                    )
                    val prepared = runCatching {
                        setVideoURI(uri)
                        setOnPreparedListener { start() }
                    }.isSuccess
                    if (!prepared) post { finish() }
                }
            },
        )
    }
}
