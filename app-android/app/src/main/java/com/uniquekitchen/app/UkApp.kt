package com.uniquekitchen.app

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.rounded.Home
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.navigation.NavHostController
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.uniquekitchen.app.core.designsystem.theme.UkTheme
import com.uniquekitchen.app.navigation.UkDestination
import com.uniquekitchen.app.navigation.UkNavGraph

/**
 * The root.
 *
 * **Three tabs, not four, and the cart is not one of them.** The cart is a top
 * bar action on every browsing screen (`UkTopBar`'s `cartItemCount`), which
 * is where its badge already lives. Putting it in both places would show the
 * same count twice, and it would make the cart a *tab* — a destination that
 * keeps the bar visible underneath its own "Checkout" button.
 *
 * The bar is shown only on the tab destinations themselves. Everything reached
 * by drilling in — a product, the cart, checkout, an order, the enquiry wizard —
 * owns the whole viewport. That is not only an aesthetic call: the product
 * page and the cart both carry a **sticky bottom bar of their own** with
 * `navigationBarsPadding()`, and stacking the tab bar under one of those both
 * doubles the chrome and double-counts the navigation-bar inset. On a 320dp
 * phone that is over a third of the height gone before any content.
 */
@Composable
fun UkApp(
    startDestination: UkDestination?,
    pendingDestination: UkDestination?,
    onPendingConsumed: () -> Unit,
    onOpenPaymentPage: (String) -> Unit,
) {
    UkThemedRoot {
        val navController = rememberNavController()
        val backStackEntry by navController.currentBackStackEntryAsState()
        val currentRoute = backStackEntry?.destination?.route

        /*
         * A link that arrived while running. Navigated from the composition so
         * there is one navigator: doing it in `onNewIntent` would mean two
         * things mutating the back stack with no ordering between them.
         */
        LaunchedEffect(pendingDestination) {
            val destination = pendingDestination ?: return@LaunchedEffect
            onPendingConsumed()
            navController.navigate(destination.route) { launchSingleTop = true }
        }

        Scaffold(
            bottomBar = {
                if (currentRoute.showsBottomBar()) {
                    UkBottomBar(navController = navController, currentRoute = currentRoute)
                }
            },
            containerColor = UkTheme.colors.chalk,
        ) { padding ->
            Box(modifier = Modifier.fillMaxSize()) {
                UkNavGraph(
                    navController = navController,
                    onOpenPaymentPage = onOpenPaymentPage,
                    // Only the bottom inset is applied here; each screen's own
                    // Scaffold handles its top bar and the status bar, which is
                    // what keeps the forest top bar running under the status
                    // bar rather than stopping short of it.
                    modifier = Modifier.fillMaxSize().padding(bottom = padding.calculateBottomPadding()),
                    startDestination = startDestination?.route ?: UkDestination.Home.PATTERN,
                )
            }
        }
    }
}

/**
 * The tabs, and the destination each one owns.
 *
 * [prefix] is what a current route is matched against, because a route carries
 * its arguments (`shop?term=oak`) and a tab has to recognise its own.
 */
private enum class UkTab(
    val destination: UkDestination,
    val prefix: String,
    val label: String,
    val icon: ImageVector,
) {
    Home(UkDestination.Home, "home", "Home", Icons.Rounded.Home),
    Search(UkDestination.Shop(), "shop", "Search", Icons.Rounded.Search),
    Account(UkDestination.Account, "account", "Account", Icons.Outlined.Person),
}

/**
 * The bar appears on the tab destinations and the orders list, and nowhere else.
 *
 * An allow-list rather than a deny-list, deliberately. The previous version
 * excluded four routes and showed the bar everywhere else, which meant every
 * screen added later got a tab bar by default — including the two that already
 * had sticky bars of their own.
 */
private fun String?.showsBottomBar(): Boolean {
    val route = this ?: return true
    return UkTab.entries.any { route.startsWith(it.prefix) } ||
        route.startsWith(UkDestination.Orders.PATTERN)
}

@Composable
private fun UkBottomBar(navController: NavHostController, currentRoute: String?) {
    NavigationBar(containerColor = UkTheme.colors.surface) {
        UkTab.entries.forEach { tab ->
            val selected = currentRoute?.startsWith(tab.prefix) == true
            NavigationBarItem(
                selected = selected,
                onClick = {
                    navController.navigate(tab.destination.route) {
                        // One instance of each tab, and the stack unwinds to
                        // home rather than growing a chain of tab switches the
                        // back button has to walk back through.
                        popUpTo(UkDestination.Home.PATTERN) { saveState = true }
                        launchSingleTop = true
                        restoreState = true
                    }
                },
                // No badge here: the cart's count lives on the top bar's cart
                // action, and one number in two places is one number too many.
                icon = { Icon(imageVector = tab.icon, contentDescription = null) },
                label = { Text(text = tab.label, style = UkTheme.type.labelSmall) },
                colors = NavigationBarItemDefaults.colors(
                    selectedIconColor = UkTheme.colors.primaryInk,
                    selectedTextColor = UkTheme.colors.primaryInk,
                    indicatorColor = UkTheme.colors.primarySoft,
                    unselectedIconColor = UkTheme.colors.inkMuted,
                    unselectedTextColor = UkTheme.colors.inkMuted,
                ),
                modifier = Modifier.semantics { contentDescription = tab.label },
            )
        }
    }
}
