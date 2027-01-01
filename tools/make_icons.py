#!/usr/bin/env python3
"""Makes the app icons in a few colours from the original foreground (a TV with two dots: the two of you).
Writes per variant: mipmap-*/ic_<v>_fg.png, ic_<v>.png, ic_<v>_round.png, mipmap-anydpi-v26/ic_<v>.xml and _round.xml,
values/icons.xml (background colours), previews in web/icons/<v>.png for the settings screen, and the launch splash."""
import os, sys
from PIL import Image, ImageDraw
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RES = os.path.join(ROOT, "android/app/src/main/res")
SRC = os.path.join(ROOT, "tools/icon_fg_source.png")
BASE = {"tv": (245, 166, 91), "a": (76, 201, 196), "b": (240, 110, 160)}
V = {  # name: (background, tv (or gradient top/bottom), dot 1, dot 2)
    "standaard": ("#0E1016", "#F5A65B", "#4CC9C4", "#F06EA0"),
    "licht": ("#F6F3EE", "#D97A26", "#22A39C", "#E0528A"),
    "zwart": ("#000000", "#FFFFFF", "#4CC9C4", "#F06EA0"),
    "goud": ("#16130D", ("#F6DC8C", "#B98A2E"), "#FBE7B0", "#E8A87C"),
    "oranje": ("#EE8A3A", "#FFFFFF", "#15171F", "#15171F"),
}
# dot pairs: pink & blue (default), blue & blue, pink & pink, for the styles that have the coloured dots
for _v in ("standaard", "licht", "zwart"):
    _bg, _tv, _a, _b = V[_v]
    V[_v + "_bb"] = (_bg, _tv, _a, _a)
    V[_v + "_pp"] = (_bg, _tv, _b, _b)
V["me"] = V["standaard"]  # Me on the Couch: the classic icon with one dot in the TV's own colour (one_dot)
DENS = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}
hx = lambda h: tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))

def recolor(fg, tv, a, b):
    out = fg.copy(); px = out.load(); W, H = out.size
    for y in range(H):
        t = y / (H - 1)
        for x in range(W):
            r, g, bl, al = px[x, y]
            if not al: continue
            k = min(BASE, key=lambda n: sum((c1 - c2) ** 2 for c1, c2 in zip((r, g, bl), BASE[n])))
            if k == "tv":
                if isinstance(tv, tuple):
                    c1, c2 = hx(tv[0]), hx(tv[1]); tt = min(1, max(0, (t - .3) / .4))
                    col = tuple(round(c1[i] + (c2[i] - c1[i]) * tt) for i in range(3))
                else: col = hx(tv)
            else: col = hx(a if k == "a" else b)
            px[x, y] = (*col, al)
    return out

def legacy(fg, bg, size, round_):
    S = 432; crop = fg.crop((S * 18 // 108, S * 18 // 108, S * 90 // 108, S * 90 // 108))
    big = 288; im = Image.new("RGBA", (big, big), (0, 0, 0, 0)); m = Image.new("L", (big, big), 0); d = ImageDraw.Draw(m)
    (d.ellipse if round_ else lambda box, **k: d.rounded_rectangle(box, radius=big * 0.22, **k))((0, 0, big - 1, big - 1), fill=255)
    im.paste(Image.new("RGBA", (big, big), (*hx(bg), 255)), (0, 0), m)
    c = crop.resize((big, big), Image.LANCZOS); im.alpha_composite(c)
    return im.resize((size, size), Image.LANCZOS)

def one_dot(fg):
    """the two dots make way for one, 1.4 times as big, in the middle of the screen"""
    im = fg.copy(); box = (156, 168, 276, 242); im.paste((0, 0, 0, 0), box); d = Image.new("L", (1728, 1728), 0); x, y, r = 216, 204.5, 15.5 * 1.4
    ImageDraw.Draw(d).ellipse([4 * (x - r), 4 * (y - r), 4 * (x + r) - 1, 4 * (y + r) - 1], fill=255)
    im.paste(Image.new("RGBA", im.size, (*BASE["tv"], 255)), (0, 0), d.resize(im.size, Image.LANCZOS)); return im

fg0 = Image.open(SRC).convert("RGBA")
os.makedirs(os.path.join(ROOT, "web/icons"), exist_ok=True)
cols = []
for v, (bg, tv, a, b) in V.items():
    fg = one_dot(fg0) if v == "me" else recolor(fg0, tv, a, b)
    for dn, f in DENS.items():
        d = os.path.join(RES, "mipmap-" + dn); os.makedirs(d, exist_ok=True)
        fg.resize((round(108 * f), round(108 * f)), Image.LANCZOS).save(os.path.join(d, f"ic_{v}_fg.png"))
        legacy(fg, bg, round(48 * f), False).save(os.path.join(d, f"ic_{v}.png"))
        legacy(fg, bg, round(48 * f), True).save(os.path.join(d, f"ic_{v}_round.png"))
    for suf in ("", "_round"):
        open(os.path.join(RES, "mipmap-anydpi-v26", f"ic_{v}{suf}.xml"), "w").write(
            f'<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
            f'    <background android:drawable="@color/icbg_{v}"/>\n    <foreground android:drawable="@mipmap/ic_{v}_fg"/>\n</adaptive-icon>\n')
    cols.append(f'    <color name="icbg_{v}">{bg}</color>')
    legacy(fg, bg, 120, False).save(os.path.join(ROOT, "web/icons", v + ".png"))
open(os.path.join(RES, "values/icons.xml"), "w").write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n' + "\n".join(cols) + "\n</resources>\n")
# launch splash: dark background, classic icon in the middle
fgs = recolor(fg0, *V["standaard"][1:])
for d in [x for x in os.listdir(RES) if x.startswith("drawable")]:
    sp = os.path.join(RES, d, "splash.png")
    if not os.path.exists(sp): continue
    w, h = Image.open(sp).size
    im = Image.new("RGBA", (w, h), (*hx("#0E1016"), 255)); side = int(min(w, h) * 0.55)
    im.alpha_composite(fgs.resize((side, side), Image.LANCZOS), ((w - side) // 2, (h - side) // 2)); im.convert("RGB").save(sp)
print("icons ready:", ", ".join(V))
