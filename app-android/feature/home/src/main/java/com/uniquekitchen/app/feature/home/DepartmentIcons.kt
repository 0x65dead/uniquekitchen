package com.uniquekitchen.app.feature.home

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Bed
import androidx.compose.material.icons.filled.Blender
import androidx.compose.material.icons.filled.Category
import androidx.compose.material.icons.filled.Chair
import androidx.compose.material.icons.filled.Checkroom
import androidx.compose.material.icons.filled.Inventory
import androidx.compose.material.icons.filled.Kitchen
import androidx.compose.material.icons.filled.Lightbulb
import androidx.compose.material.icons.filled.Palette
import androidx.compose.material.icons.filled.Restaurant
import androidx.compose.material.icons.filled.Tv
import androidx.compose.material.icons.filled.Weekend
import androidx.compose.ui.graphics.vector.ImageVector

/**
 * The picture each department wears in the home screen's category circles.
 *
 * A department *can* carry an uploaded image (the API's `imageCid`), and when
 * one exists it wins — the tile tries the image first. None is set in the
 * catalogue today, so without this map every circle fell back to the first
 * letter of the department's name: a row of bare alphabets (K, B, R…) that
 * told the customer nothing. The owner's ruling (2026-12-05): category
 * circles carry icons, like the reference apps' illustrated tiles — a pot
 * for cookware, a blender for appliances — never alphabets.
 *
 * Keyed by slug, because the slug is the one part of a department that does
 * not change when someone renames it. A department this map does not know
 * (a new one, added in the admin tomorrow) gets the generic category glyph
 * rather than a letter, so the row never regresses to initials.
 */
internal fun departmentIcon(slug: String): ImageVector = when (slug) {
    "kitchens-cabinets" -> Icons.Filled.Kitchen
    "kitchen-utensils" -> Icons.Filled.Restaurant
    "appliances" -> Icons.Filled.Blender
    "beds-bedroom" -> Icons.Filled.Bed
    "room-decorations" -> Icons.Filled.Palette
    "womens-fashion" -> Icons.Filled.Checkroom
    "home-electronics" -> Icons.Filled.Tv
    "home-living" -> Icons.Filled.Weekend
    "furniture" -> Icons.Filled.Chair
    "lighting" -> Icons.Filled.Lightbulb
    "storage-organization" -> Icons.Filled.Inventory
    else -> Icons.Filled.Category
}
