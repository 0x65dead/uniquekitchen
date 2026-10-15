package com.uniquekitchen.app.core.data

import com.uniquekitchen.app.core.common.UkResult
import com.uniquekitchen.app.core.common.valueOrNull
import com.uniquekitchen.app.core.model.AppConfig
import com.uniquekitchen.app.core.network.ApiCall
import com.uniquekitchen.app.core.network.UkApi
import com.uniquekitchen.app.core.network.dto.toModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import javax.inject.Inject
import javax.inject.Singleton

/**
 * `GET /config`, fetched once and held.
 *
 * Everything else in the app reads this synchronously — the image loader needs
 * the gateway, the state picker needs the state list, every optional control
 * needs its capability flag — so it is a `StateFlow` with a defined starting
 * value rather than a suspending call each screen has to await.
 *
 * The starting value is [AppConfig.FALLBACK], in which **every capability is
 * false and no media gateway is set**. A launch with no network therefore draws
 * placeholders and omits optional controls, which is the honest failure: the
 * alternative is a "Save to wishlist" button that 404s because the app assumed
 * a feature exists.
 *
 * Refreshing is idempotent and single-flighted: five screens appearing at once
 * must not produce five `/config` requests.
 */
@Singleton
class ConfigRepository @Inject constructor(private val api: UkApi) {

    private val state = MutableStateFlow(AppConfig.FALLBACK)
    private val lock = Mutex()
    private var loaded = false

    val config: StateFlow<AppConfig> = state.asStateFlow()

    /** The current value, for a non-composable caller. Never null. */
    fun current(): AppConfig = state.value

    /**
     * Fetch once per process unless [force].
     *
     * A failure is returned, not thrown and not cached as a failure: the next
     * caller tries again, because the usual cause is a connection that has
     * since come back.
     */
    suspend fun load(force: Boolean = false): UkResult<AppConfig> = lock.withLock {
        if (loaded && !force) return@withLock UkResult.Success(state.value)
        val result = ApiCall.execute { api.config() }.let { outcome ->
            when (outcome) {
                is UkResult.Success -> UkResult.Success(outcome.value.toModel())
                is UkResult.Failure -> outcome
            }
        }
        result.valueOrNull()?.let {
            state.value = it
            loaded = true
        }
        result
    }
}
