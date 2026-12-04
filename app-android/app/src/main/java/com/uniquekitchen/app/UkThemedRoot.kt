package com.uniquekitchen.app

import androidx.compose.runtime.Composable
import android.content.Context
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.remember
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.uniquekitchen.app.core.data.ConfigRepository
import com.uniquekitchen.app.core.data.MediaUrls
import com.uniquekitchen.app.core.designsystem.component.LocalUkImageResolver
import com.uniquekitchen.app.core.designsystem.component.UkImageResolver
import com.uniquekitchen.app.core.designsystem.theme.LocalUkThemePreference
import com.uniquekitchen.app.core.designsystem.theme.ThemePreferenceState
import com.uniquekitchen.app.core.designsystem.theme.UkTheme
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch

/**
 * The theme, plus the one thing the design system cannot know on its own.
 *
 * `:core:designsystem` may not depend on `:core:model`, so it cannot hold a
 * `MediaConfig` and cannot turn a CID into a URL. It declares
 * [UkImageResolver] instead and this is where the real one is supplied, built
 * from `GET /config`'s media block. The indirection is what keeps the design
 * system renderable in a screenshot test with no network and no gateway.
 *
 * The resolver is re-made whenever the config changes — which is once, when
 * `/config` lands — so images requested before that return null and draw the
 * placeholder rather than a broken URL.
 */
private val Context.ukThemePreferences by preferencesDataStore(name = "uk_preferences")
private val ThemePreferenceKey = stringPreferencesKey("theme_mode")

@Composable
fun UkThemedRoot(content: @Composable () -> Unit) {
    val configViewModel: ConfigViewModel = hiltViewModel()
    val config by configViewModel.config.collectAsStateWithLifecycle()

    val context = androidx.compose.ui.platform.LocalContext.current
    // The mapped flow must be remembered: building it in composition would
    // create a new Flow on every recomposition and reset collectAsState.
    val preferenceFlow = remember(context) {
        context.ukThemePreferences.data.map { preferences -> preferences[ThemePreferenceKey] }
    }
    val preference = preferenceFlow.collectAsState(initial = null)
    val systemDark = isSystemInDarkTheme()
    val darkTheme = when (preference.value) {
        "dark" -> true
        "light" -> false
        else -> systemDark
    }
    val scope = rememberCoroutineScope()

    val resolver = remember(config.media) {
        UkImageResolver { cid, targetPx, card ->
            MediaUrls.url(config.media, cid, targetPx, card)
        }
    }

    UkTheme(darkTheme = darkTheme) {
        CompositionLocalProvider(
            LocalUkImageResolver provides resolver,
            LocalUkThemePreference provides ThemePreferenceState(
                darkTheme = darkTheme,
                isExplicit = preference.value == "dark" || preference.value == "light",
                toggle = {
                    scope.launch {
                        context.ukThemePreferences.edit { preferences ->
                            preferences[ThemePreferenceKey] = if (darkTheme) "light" else "dark"
                        }
                    }
                },
                followSystem = {
                    scope.launch {
                        context.ukThemePreferences.edit { preferences -> preferences.remove(ThemePreferenceKey) }
                    }
                },
                mode = preference.value,
                setMode = { value ->
                    scope.launch {
                        context.ukThemePreferences.edit { preferences ->
                            if (value == null) {
                                preferences.remove(ThemePreferenceKey)
                            } else {
                                preferences[ThemePreferenceKey] = value
                            }
                        }
                    }
                },
            ),
        ) {
            content()
        }
    }
}


/**
 * Exposes the held config to the composition.
 *
 * A ViewModel rather than an injected field on the activity so the value is
 * observed: `/config` lands after the first frame, and the image resolver has
 * to be rebuilt when it does.
 */
@HiltViewModel
class ConfigViewModel @Inject constructor(
    repository: ConfigRepository,
) : ViewModel() {
    val config = repository.config
}
