package com.uniquekitchen.app.navigation

import androidx.compose.animation.AnimatedContentTransitionScope
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.runtime.Composable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.ui.Alignment
import androidx.compose.ui.unit.dp
import androidx.compose.ui.Modifier
import androidx.navigation.NavController
import androidx.navigation.NavHostController
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.navArgument
import com.uniquekitchen.app.BrandIntroScreen
import com.uniquekitchen.app.core.data.ProductQuery
import com.uniquekitchen.app.core.data.ProductSort
import com.uniquekitchen.app.core.designsystem.theme.LocalUkReducedMotion
import com.uniquekitchen.app.core.designsystem.theme.UkTheme
import com.uniquekitchen.app.feature.account.AccountScreen
import com.uniquekitchen.app.feature.account.AppearanceScreen
import com.uniquekitchen.app.feature.account.DeleteAccountScreen
import com.uniquekitchen.app.feature.account.FaqScreen
import com.uniquekitchen.app.feature.account.PasswordResetScreen
import com.uniquekitchen.app.feature.account.SignInScreen
import com.uniquekitchen.app.feature.account.WalletScreen
import com.uniquekitchen.app.feature.cart.CartScreen
import com.uniquekitchen.app.feature.checkout.CheckoutScreen
import com.uniquekitchen.app.feature.home.HomeScreen
import com.uniquekitchen.app.feature.orders.OrderDetailScreen
import com.uniquekitchen.app.feature.orders.OrdersScreen
import com.uniquekitchen.app.feature.product.ProductScreen
import com.uniquekitchen.app.feature.shop.SearchScreen
import com.uniquekitchen.app.feature.shop.ShopScreen

/**
 * The graph.
 *
 * The only place in the app that knows every screen. A feature exposes
 * composables taking callbacks — `onOpenProduct: (slug) -> Unit` — and this
 * file supplies the destinations, which is what stops `:feature:cart` from
 * depending on `:feature:checkout` and the two from becoming one thing.
 *
 * Arguments arrive URL-encoded (see [UkDestination.encode]) and
 * `navigation-compose` decodes them, so a slug containing `%` or `/` survives
 * the round trip.
 */
@Composable
fun UkNavGraph(
    navController: NavHostController,
    onOpenPaymentPage: (url: String) -> Unit,
    modifier: Modifier = Modifier,
    startDestination: String = UkDestination.Home.PATTERN,
) {
    /*
     * Motion is read here and captured, not inside the transition lambdas:
     * those run outside composition and cannot read a CompositionLocal. The
     * duration is already scaled by the system animator setting, so a customer
     * who has turned animations off gets `tween(0)` below rather than a faster
     * slide.
     */
    val reducedMotion = LocalUkReducedMotion.current
    val duration = UkTheme.duration(UkTheme.motion.base)
    val easing = UkTheme.motion.emphasised

    NavHost(
        navController = navController,
        // The brand film is the graph's front door: [startDestination] is
        // where the customer is actually headed (home, or a deep link's
        // screen), and the intro navigates there — popping itself off the
        // stack — the moment it ends, is tapped, or fails.
        startDestination = UkDestination.Intro.PATTERN,
        modifier = modifier,
        // A horizontal slide, which is what Android's own back gesture
        // implies. With animations switched off it is a plain cut, not a
        // faster slide — see the note on `LocalUkReducedMotion`.
        enterTransition = {
            if (reducedMotion) {
                fadeIn(animationSpec = tween(0))
            } else {
                slideIntoContainer(
                    AnimatedContentTransitionScope.SlideDirection.Start,
                    animationSpec = tween(duration, easing = easing),
                )
            }
        },
        exitTransition = {
            if (reducedMotion) {
                fadeOut(animationSpec = tween(0))
            } else {
                slideOutOfContainer(
                    AnimatedContentTransitionScope.SlideDirection.Start,
                    animationSpec = tween(duration, easing = easing),
                )
            }
        },
        popEnterTransition = {
            if (reducedMotion) {
                fadeIn(animationSpec = tween(0))
            } else {
                slideIntoContainer(
                    AnimatedContentTransitionScope.SlideDirection.End,
                    animationSpec = tween(duration, easing = easing),
                )
            }
        },
        popExitTransition = {
            if (reducedMotion) {
                fadeOut(animationSpec = tween(0))
            } else {
                slideOutOfContainer(
                    AnimatedContentTransitionScope.SlideDirection.End,
                    animationSpec = tween(duration, easing = easing),
                )
            }
        },
    ) {
        composable(UkDestination.Intro.PATTERN) {
            BrandIntroScreen(
                onFinished = {
                    navController.navigate(startDestination) {
                        popUpTo(UkDestination.Intro.PATTERN) { inclusive = true }
                        launchSingleTop = true
                    }
                },
            )
        }

        composable(UkDestination.Home.PATTERN) {
            HomeScreen(
                onSearch = { navController.go(UkDestination.Shop()) },
                onOpenCategory = { navController.go(UkDestination.Category(it)) },
                onOpenCollection = { navController.go(UkDestination.Collection(it)) },
                onOpenProduct = { navController.go(UkDestination.Product(it)) },
                onOpenCart = { navController.go(UkDestination.Cart) },
                onBrowseShop = { navController.go(UkDestination.Shop()) },
            )
        }

        /*
         * Search and the listing are the same feature and the same ViewModel
         * type, but two destinations — so each gets its own ViewModel instance
         * scoped to its own back-stack entry. A search typed on one does not
         * mutate the results showing on the other.
         */
        composable(
            route = UkDestination.Shop.PATTERN,
            arguments = listOf(
                navArgument(UkDestination.Shop.ARG_TERM) {
                    type = NavType.StringType
                    defaultValue = ""
                },
            ),
        ) { entry ->
            val term = entry.arguments
                ?.getString(UkDestination.Shop.ARG_TERM)
                ?.takeIf { it.isNotBlank() }

            if (term == null) {
                SearchScreen(
                    onBack = { navController.popBackStack() },
                    onSubmit = { submitted ->
                        // Replaces itself rather than stacking: back from the
                        // results should reach the shop, not the search field
                        // the customer has already left.
                        navController.go(UkDestination.Shop(submitted)) {
                            popUpTo(UkDestination.Shop.PATTERN) { inclusive = true }
                        }
                    },
                )
            } else {
                ShopScreen(
                    categorySlug = null,
                    initialTerm = term,
                    title = "Search",
                    onBack = { navController.popBackStack() },
                    onOpenProduct = { navController.go(UkDestination.Product(it)) },
                    onOpenSearch = { navController.go(UkDestination.Shop()) },
                    onOpenCart = { navController.go(UkDestination.Cart) },
                )
            }
        }

        /* The bottom bar's Shop tab: the all-products grid, unfiltered. */
        composable(UkDestination.Browse.PATTERN) {
            ShopScreen(
                categorySlug = null,
                initialTerm = null,
                title = "Shop",
                onBack = { navController.popBackStack() },
                onOpenProduct = { navController.go(UkDestination.Product(it)) },
                onOpenSearch = { navController.go(UkDestination.Shop()) },
                onOpenCart = { navController.go(UkDestination.Cart) },
            )
        }

        composable(
            route = UkDestination.Category.PATTERN,
            arguments = listOf(
                navArgument(UkDestination.Category.ARG_SLUG) { type = NavType.StringType },
            ),
        ) { entry ->
            val slug = entry.arguments?.getString(UkDestination.Category.ARG_SLUG).orEmpty()
            ShopScreen(
                categorySlug = slug,
                initialTerm = null,
                // The slug is the only title available before the first
                // response; the screen replaces it with the search term when
                // there is one. Humanised so "wall-cabinets" does not appear
                // raw in the bar.
                title = slug.humanise(),
                onBack = { navController.popBackStack() },
                onOpenProduct = { navController.go(UkDestination.Product(it)) },
                onOpenSearch = { navController.go(UkDestination.Shop()) },
                onOpenCart = { navController.go(UkDestination.Cart) },
            )
        }

        /*
         * A home Collections shortcut is a shop listing with its filter
         * already set — the same ProductQuery the filter sheet edits — so
         * the three cards land on real listings: a ₦100,000 price ceiling
         * (in kobo, as every money figure in the app is), in-stock only,
         * and the best-sellers ordering.
         */
        composable(
            route = UkDestination.Collection.PATTERN,
            arguments = listOf(
                navArgument(UkDestination.Collection.ARG_KIND) { type = NavType.StringType },
            ),
        ) { entry ->
            val kind = entry.arguments?.getString(UkDestination.Collection.ARG_KIND).orEmpty()
            val (title, preset) = when (kind) {
                "under-100k" -> "Under ₦100,000" to ProductQuery(maxPriceKobo = 10_000_000)
                "ready-to-deliver" -> "Ready to deliver" to ProductQuery(inStockOnly = true)
                "customer-picks" -> "Customer picks" to ProductQuery(sort = ProductSort.BestSelling)
                else -> "Shop" to ProductQuery()
            }
            ShopScreen(
                categorySlug = null,
                initialTerm = null,
                initialQuery = preset,
                title = title,
                onBack = { navController.popBackStack() },
                onOpenProduct = { navController.go(UkDestination.Product(it)) },
                onOpenSearch = { navController.go(UkDestination.Shop()) },
                onOpenCart = { navController.go(UkDestination.Cart) },
            )
        }

        composable(
            route = UkDestination.Product.PATTERN,
            arguments = listOf(
                navArgument(UkDestination.Product.ARG_SLUG) { type = NavType.StringType },
            ),
        ) { entry ->
            ProductScreen(
                slug = entry.arguments?.getString(UkDestination.Product.ARG_SLUG).orEmpty(),
                onBack = { navController.popBackStack() },
                onOpenProduct = { navController.go(UkDestination.Product(it)) },
                onOpenCategory = { navController.go(UkDestination.Category(it)) },
                onOpenCart = { navController.go(UkDestination.Cart) },
            )
        }

        composable(UkDestination.Cart.PATTERN) {
            CartScreen(
                onBack = { navController.popBackStack() },
                onCheckout = { navController.go(UkDestination.Checkout) },
                onOpenProduct = { navController.go(UkDestination.Product(it)) },
                onKeepShopping = { navController.goHome() },
            )
        }

        composable(UkDestination.Checkout.PATTERN) {
            CheckoutScreen(
                onBack = { navController.popBackStack() },
                onPlaced = { orderNumber ->
                    /*
                     * The cart and the checkout are cleared from the back stack
                     * once an order exists. Pressing back from a placed order
                     * must not return to a checkout form that would place a
                     * second one — the idempotency key makes that safe on the
                     * server, and removing the screen makes it impossible to
                     * try.
                     */
                    navController.go(UkDestination.Order(orderNumber)) {
                        popUpTo(UkDestination.Home.PATTERN) { inclusive = false }
                    }
                },
                onOpenCart = { navController.popBackStack() },
            )
        }

        composable(
            route = UkDestination.Order.PATTERN,
            arguments = listOf(
                navArgument(UkDestination.Order.ARG_ORDER_NUMBER) { type = NavType.StringType },
                navArgument(UkDestination.Order.ARG_PAYMENT_RETURN) {
                    type = NavType.BoolType
                    defaultValue = false
                },
            ),
        ) { entry ->
            OrderDetailScreen(
                orderNumber = entry.arguments
                    ?.getString(UkDestination.Order.ARG_ORDER_NUMBER)
                    .orEmpty(),
                // Set by the payment-return deep link, which routes through
                // `MainActivity`. Arriving here is a reason to *ask* the server
                // about the payment, never to assume it succeeded.
                returningFromPayment = entry.arguments
                    ?.getBoolean(UkDestination.Order.ARG_PAYMENT_RETURN, false) == true,
                onBack = { navController.popBackStackOrHome() },
                onOpenPaymentPage = onOpenPaymentPage,
                onOpenProduct = { navController.go(UkDestination.Product(it)) },
                onStartShopping = { navController.goHome() },
            )
        }

        composable(UkDestination.Orders.PATTERN) {
            OrdersScreen(
                onBack = { navController.popBackStack() },
                onOpenOrder = { navController.go(UkDestination.Order(it)) },
                onSignIn = { navController.go(UkDestination.SignIn) },
                onStartShopping = { navController.goHome() },
            )
        }

        composable(UkDestination.Account.PATTERN) {
            AccountScreen(
                onSignIn = { navController.go(UkDestination.SignIn) },
                onOpenOrders = { navController.go(UkDestination.Orders) },
                onOpenProduct = { navController.go(UkDestination.Product(it)) },
                onStartShopping = { navController.goHome() },
                onManageAddressesClick = { navController.go(UkDestination.ManageAddresses) },
                onPasswordResetClick = { navController.go(UkDestination.PasswordReset) },
                onHelpClick = { navController.go(UkDestination.Help) },
                onOpenCart = { navController.go(UkDestination.Cart) },
                onAppearanceClick = { navController.go(UkDestination.Appearance) },
                onFaqClick = { navController.go(UkDestination.Faq) },
                onDeleteAccountClick = { navController.go(UkDestination.DeleteAccount) },
                onWalletClick = { navController.go(UkDestination.Wallet) },
                appVersion = com.uniquekitchen.app.BuildConfig.VERSION_NAME,
            )
        }

        composable(UkDestination.Wallet.PATTERN) {
            WalletScreen(
                onBack = { navController.popBackStack() },
                onOpenPaymentPage = onOpenPaymentPage,
            )
        }

        composable(UkDestination.Appearance.PATTERN) {
            AppearanceScreen(onBack = { navController.popBackStack() })
        }

        composable(UkDestination.Faq.PATTERN) {
            FaqScreen(onBack = { navController.popBackStack() })
        }

        composable(UkDestination.DeleteAccount.PATTERN) {
            DeleteAccountScreen(
                onBack = { navController.popBackStack() },
                // The account is gone and this device is a guest again:
                // home, with the whole account stack cleared behind it.
                onDeleted = { navController.goHome() },
            )
        }

        composable(UkDestination.ManageAddresses.PATTERN) {
            AccountPlaceholderScreen(title = "Manage addresses", onBack = { navController.popBackStack() })
        }

        composable(UkDestination.PasswordReset.PATTERN) {
            PasswordResetScreen(onBack = { navController.popBackStack() })
        }

        composable(UkDestination.Help.PATTERN) {
            AccountPlaceholderScreen(title = "Help & contact", onBack = { navController.popBackStack() })
        }

        composable(UkDestination.SignIn.PATTERN) {
            SignInScreen(
                onBack = { navController.popBackStack() },
                // Back to wherever the customer was when they were asked to
                // sign in — the cart, the orders list — rather than to home.
                onSignedIn = { navController.popBackStackOrHome() },
            )
        }
    }
}

/** Navigate, with the destination's own encoded route. */
private fun NavController.go(
    destination: UkDestination,
    builder: androidx.navigation.NavOptionsBuilder.() -> Unit = {},
) {
    navigate(destination.route) {
        launchSingleTop = true
        builder()
    }
}

/**
 * Home, clearing everything above it.
 *
 * `popUpTo(home) { inclusive = true }` plus a fresh navigate, so "start
 * shopping" from a dead end does not leave the dead end one back press away.
 */
private fun NavController.goHome() {
    navigate(UkDestination.Home.route) {
        popUpTo(UkDestination.Home.PATTERN) { inclusive = true }
        launchSingleTop = true
    }
}

/**
 * Back, or home when there is nothing behind us.
 *
 * A deep link opens the app directly on a screen with an empty back stack, and
 * a back press there would otherwise close the app from the middle of an
 * order — which reads as a crash.
 */
private fun NavController.popBackStackOrHome() {
    if (!popBackStack()) goHome()
}

/** `wall-cabinets` → `Wall cabinets`. A title, not a slug. */
private fun String.humanise(): String = replace('-', ' ')
    .replace('_', ' ')
    .trim()
    .replaceFirstChar { it.uppercaseChar() }


@Composable
private fun AccountPlaceholderScreen(title: String, onBack: () -> Unit) {
    Column(
        modifier = Modifier.fillMaxSize().padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(title, style = UkTheme.type.displaySmall, color = UkTheme.colors.ink)
        Text("Coming soon", style = UkTheme.type.body, color = UkTheme.colors.inkMuted)
        Button(onClick = onBack) { Text("Back") }
    }
}
