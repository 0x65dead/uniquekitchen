package com.uniquekitchen.app.core.network.session

/**
 * The two things a repository needs to ask of the session.
 *
 * `PersistentCookieJar` implements it. The interface exists so that
 * `:core:data` can depend on *being able to end a session* rather than on
 * OkHttp's `CookieJar` — which is both a cleaner boundary and the difference
 * between a repository that can be tested on the JVM and one that needs a real
 * `Context` and a real DataStore to construct at all.
 *
 * Deliberately narrow. There is no "read the session cookie" method and there
 * will not be: the cookie is `HttpOnly` on the server's own terms, the app
 * never inspects its value, and a method that returned it would be an
 * invitation to log it.
 */
interface SessionStore {

    /** True when an unexpired `uk_session` cookie is held. */
    fun hasSession(): Boolean

    /**
     * Drop everything: the session, the guest cart token and the order grants.
     *
     * Blocks until the change has reached disk — see the note on
     * `PersistentCookieJar.clear`.
     */
    fun clear()
}
