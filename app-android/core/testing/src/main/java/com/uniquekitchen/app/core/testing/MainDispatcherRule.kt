package com.uniquekitchen.app.core.testing

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import org.junit.rules.TestWatcher
import org.junit.runner.Description

/**
 * Gives `viewModelScope` a dispatcher a test controls.
 *
 * Without it every ViewModel under test throws on construction: `Dispatchers.Main`
 * has no Android looper on the JVM. [StandardTestDispatcher] rather than
 * `UnconfinedTestDispatcher` so a test has to `advanceUntilIdle()` — which
 * means the intermediate states are observable, and "does it show skeletons
 * before the data lands" is a question that can be asked.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class MainDispatcherRule(
    val dispatcher: TestDispatcher = StandardTestDispatcher(),
) : TestWatcher() {

    override fun starting(description: Description) {
        Dispatchers.setMain(dispatcher)
    }

    override fun finished(description: Description) {
        Dispatchers.resetMain()
    }
}
