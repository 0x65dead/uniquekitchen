package com.uniquekitchen.app.core.network.dto

import kotlinx.serialization.Serializable

/** Google ID token issued by Credential Manager for the configured web OAuth client. */
@Serializable
data class GoogleTokenRequest(
    val idToken: String,
)
