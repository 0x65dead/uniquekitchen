package com.uniquekitchen.app.core.testing

import com.uniquekitchen.app.core.network.session.SessionStore

/**
 * A session store a test can set up and inspect.
 *
 * [cleared] is the assertion that matters: sign-out must drop the session
 * whether or not the network call succeeded, because a device being handed to
 * somebody else must not keep a live login because a request timed out.
 */
class FakeSessionStore(private var signedIn: Boolean = false) : SessionStore {

    var cleared: Boolean = false
        private set

    override fun hasSession(): Boolean = signedIn && !cleared

    override fun clear() {
        cleared = true
        signedIn = false
    }
}
