# Brand assets — the canonical list

These files ARE the brand in the app. They were restored on 2026-12-05
after a CI build shipped without them and nothing failed. The guard test
`app/src/test/java/com/uniquekitchen/app/BrandAssetsTest.kt` runs in the
ordinary unit-test task and fails the build if any of them goes missing
or the intro stops being wired.

| Asset | Exact path | Used by |
| --- | --- | --- |
| Brand intro film (10s logo animation on cream `#F8EEE0`) | `app/src/main/res/raw/brand_intro.mp4` | `BrandIntroScreen` (`R.raw.brand_intro`), the graph's start destination |
| Logo lockup (brand-video wordmark) | `feature/home/src/main/res/drawable-nodpi/logo_lockup.webp` | Home header (`R.drawable.logo_lockup`) |
| Logo lockup (same file) | `feature/account/src/main/res/drawable-nodpi/logo_lockup.webp` | Welcome header (`R.drawable.logo_lockup`) |
| Launcher icon art (fitted logo — whole wordmark inside the shape, transparent corners) | `app/src/main/res/drawable-nodpi/ic_launcher_art.png` | `drawable/ic_launcher_foreground.xml` (14dp insets) on the cream `ic_launcher_background` |

## Rules

- Never replace, rename, move or resize any of these without updating
  this list, the guard test, and every reference in the same change.
- File names for Android resources must be lowercase `a-z`, `0-9` and
  underscore only. An upload named e.g. `logo_lockup for Home.webp`
  (spaces, capitals) breaks resource packaging for the whole project —
  that exact mistake broke main and every PR on 2026-12-04.
- The intro film and the launcher art are binary: if a change route
  cannot carry binaries, the code change and the asset upload are still
  ONE change — do not merge the code without the assets, or CI goes red
  at resource linking (by design; that red is the guard working).
- The enlarged launcher art (logo nearly edge-to-edge) is NOT the icon:
  it gets cropped by circle/squircle masks. The fitted art has clear
  margins on every side.
