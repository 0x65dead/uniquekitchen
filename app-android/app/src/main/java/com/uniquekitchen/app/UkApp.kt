package com.uniquekitchen.app

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AccountBalanceWallet
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.ShoppingBag
import androidx.compose.material.icons.rounded.Home
import androidx.compose.material3.Icon
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.navigation.NavHostController
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.uniquekitchen.app.core.designsystem.theme.UkTheme
import com.uniquekitchen.app.navigation.UkDestination
import com.uniquekitchen.app.navigation.UkNavGraph

/**
 * The root.
 *
 * **Four tabs in a floating yellow pill bar** (Glovo-style): Home, Orders,
 * Wallet and Profile — the set the owner settled on 2026-12-05, replacing
 * the five-tab set (Home / Shop / Cart / Wallet / Profile) settled earlier
 * the same day, and the original Home / Discover / Orders / Profile before
 * it. Shop and Cart are not tabs any more, but neither has gone anywhere:
 * their destinations, routes and deep links are untouched. The shop is
 * reached through the home categories, the collections and search; the
 * cart through the bag action in the home header and on every browsing
 * screen's top bar (`UkTopBar`'s `cartItemCount`, which is also where the
 * cart count lives — the bar itself has never carried a badge).
 *
 * The bar is shown only on the tab destinations. Everything reached by
 * drilling in — a product, checkout, an order — owns the whole viewport:
 * the product page carries a **sticky bottom bar of its own** with
 * `navigationBarsPadding()`, and stacking the tab bar under one of those
 * both doubles the chrome and double-counts the navigation-bar inset.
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
                    // Scaffold handles its top bar and the status bar.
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
 * Profile is the existing Account destination; only its tab label differs.
 */
private enum class UkTab(
    val destination: UkDestination,
    val prefix: String,
    val label: String,
    val icon: ImageVector,
) {
    Home(UkDestination.Home, "home", "Home", Icons.Rounded.Home),
    Orders(UkDestination.Orders, "orders", "Orders", Icons.Outlined.ShoppingBag),
    Wallet(UkDestination.Wallet, "wallet", "Wallet", Icons.Filled.AccountBalanceWallet),
    Profile(UkDestination.Account, "account", "Profile", Icons.Outlined.Person),
}

/**
 * The bar appears on the four tab destinations, and nowhere else.
 *
 * An allow-list rather than a deny-list, deliberately: every screen added
 * later would otherwise get a tab bar by default — including the ones that
 * already have sticky bars of their own. Note the Orders prefix ("orders")
 * does not match a single order's route ("order/{orderNumber}…": the sixth
 * character differs), so the orders list shows the bar as the Orders tab's
 * own screen while a single order stays full-screen.
 */
private fun String?.showsBottomBar(): Boolean {
    val route = this ?: return true
    return UkTab.entries.any { route.startsWith(it.prefix) }
}

@Composable
private fun UkBottomBar(navController: NavHostController, currentRoute: String?) {
    // Floating yellow pill: horizontal margin, rounded-full, elevated above
    // the page ground rather than flush with the screen edges.
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .background(UkTheme.colors.chalk)
            .padding(horizontal = UkTheme.space.gutter, vertical = UkTheme.space.step3),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(64.dp)
                .shadow(10.dp, RoundedCornerShape(UkTheme.radii.pill))
                .background(UkTheme.colors.brandYellow, RoundedCornerShape(UkTheme.radii.pill))
                .padding(horizontal = UkTheme.space.step2, vertical = UkTheme.space.step2),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            UkTab.entries.forEach { tab ->
                val selected = currentRoute?.startsWith(tab.prefix) == true
                Column(
                    modifier = Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(UkTheme.radii.pill))
                        .background(
                            if (selected) UkTheme.colors.chalk else UkTheme.colors.brandYellow,
                            RoundedCornerShape(UkTheme.radii.pill),
                        )
                        .clickable {
                            navController.navigate(tab.destination.route) {
                                // One instance of each tab, and the stack unwinds to
                                // home rather than growing a chain of tab switches.
                                popUpTo(UkDestination.Home.PATTERN) { saveState = true }
                                launchSingleTop = true
                                restoreState = true
                            }
                        }
                        .padding(vertical = UkTheme.space.step1)
                        .semantics { contentDescription = tab.label },
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Center,
                ) {
                    Icon(
                        imageVector = tab.icon,
                        contentDescription = null,
                        tint = UkTheme.colors.onBrandYellow,
                    )
                    Text(
                        text = tab.label,
                        style = UkTheme.type.labelSmall,
                        color = UkTheme.colors.onBrandYellow,
                    )
                }
            }
        }
    }
}
