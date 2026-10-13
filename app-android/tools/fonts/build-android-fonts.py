#!/usr/bin/env python3
"""
Turn the storefront's variable WOFF2 webfonts into static TTFs Android can load.

`public/fonts/*.woff2` are variable fonts, subset to Latin, and Android's font
loader takes neither WOFF2 nor — before a pile of API-level caveats — a
variable axis. So each weight the Compose type scale actually uses is
instanced out of the variable font here, at build-prep time, and committed as
a plain TTF.

Static instances rather than one variable font per family on purpose:
`FontVariationSettings` needs API 26+ and a `FontFamily` per axis value, and
the saving is a few hundred kilobytes against a real risk of a weight
silently falling back to the variable font's default instance — which for
Fraunces is 900, i.e. every heading rendered black. Six exact files are
cheaper to reason about than one clever one.

    python3 tools/fonts/build-android-fonts.py

Reads   public/fonts/{figtree,fraunces}-latin.woff2
Writes  app-android/core/designsystem/src/main/res/font/*.ttf
"""
from __future__ import annotations

import sys
from pathlib import Path

try:
    from fontTools.ttLib import TTFont
    from fontTools.varLib.instancer import instantiateVariableFont
except ImportError:  # pragma: no cover - tooling hint
    sys.exit("fontTools is required: pip install fonttools brotli")

REPO = Path(__file__).resolve().parents[3]
SOURCE = REPO / "public" / "fonts"
DEST = REPO / "app-android" / "core" / "designsystem" / "src" / "main" / "res" / "font"

# Android resource names: lowercase, digits and underscores only.
WANTED = {
    "figtree-latin.woff2": [
        ("figtree_regular", 400),
        ("figtree_medium", 500),
        ("figtree_semibold", 600),
        ("figtree_bold", 700),
    ],
    # Fraunces is display only: two weights, both for headings. Its optical
    # size and "soft"/"wonk" axes are left at the file's defaults — the web
    # app does not vary them either, and matching it matters more than taste.
    "fraunces-latin.woff2": [
        ("fraunces_semibold", 600),
        ("fraunces_bold", 700),
    ],
}


def main() -> int:
    DEST.mkdir(parents=True, exist_ok=True)
    written = 0

    for filename, instances in WANTED.items():
        source = SOURCE / filename
        if not source.exists():
            print(f"missing {source}", file=sys.stderr)
            return 1

        for name, weight in instances:
            font = TTFont(source)  # re-read: instancing mutates in place
            if "fvar" not in font:
                print(f"{filename} is not a variable font", file=sys.stderr)
                return 1

            axes = {axis.axisTag: axis for axis in font["fvar"].axes}
            if "wght" not in axes:
                print(f"{filename} has no wght axis", file=sys.stderr)
                return 1

            low, high = axes["wght"].minValue, axes["wght"].maxValue
            if not low <= weight <= high:
                print(f"{filename}: wght {weight} outside {low}-{high}", file=sys.stderr)
                return 1

            instantiateVariableFont(font, {"wght": weight}, inplace=True, updateFontNames=False)
            target = DEST / f"{name}.ttf"
            font.flavor = None  # TTF, not WOFF2
            font.save(target)
            written += 1
            print(f"  {target.relative_to(REPO)}  {target.stat().st_size // 1024} KB  (wght {weight})")

    print(f"{written} static fonts written")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
