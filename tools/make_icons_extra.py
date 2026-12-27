#!/usr/bin/env python3
"""The extra app icons, drawn here as SVG (needs rsvg-convert): more colours of the TV, and other shapes with the same two dots.
Coordinates: 0-100 is what you see of the icon; Android cuts it to a circle or square, so everything important stays within 45 of the middle.
Writes the same files as make_icons.py per icon, plus values/icons_extra.xml, and prints nothing else to change: the aliases live in AndroidManifest.xml."""
import base64, os, random, subprocess
from PIL import Image
import io
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); RES = os.path.join(ROOT, "android/app/src/main/res")
T, P = "#4CC9C4", "#F06EA0"
def tv(c, inside):
    return (f'<rect x="25" y="29" width="50" height="35" rx="5" fill="none" stroke="{c}" stroke-width="4.6"/>'
            f'<path d="M50 64v11M40.5 75.500h19" stroke="{c}" stroke-width="4.6" fill="none"/>{inside}')
dots = lambda a, b: f'<circle cx="42.600" cy="46.500" r="5.600" fill="{a}"/><circle cx="57.400" cy="46.500" r="5.600" fill="{b}"/>'
RETRO = ('<path d="M50 29L39 15M50 29L61 15" stroke="#7A3E1D" stroke-width="4" stroke-linecap="round"/><rect x="21" y="29" width="58" height="40" rx="9" fill="#B5562B" stroke="#7A3E1D" stroke-width="4"/>'
         f'<rect x="28" y="36" width="34" height="26" rx="6" fill="#1B2A2F"/><circle cx="39" cy="49" r="4.800" fill="{T}"/><circle cx="51" cy="49" r="4.800" fill="{P}"/>'
         '<circle cx="70.500" cy="43" r="2.800" fill="#F2DDAE"/><circle cx="70.500" cy="53" r="2.800" fill="#F2DDAE"/><path d="M33 71l-4 8M67 71l4 8" stroke="#7A3E1D" stroke-width="4" stroke-linecap="round"/>')
POPCORN = ('<g fill="#FFF1C9"><circle cx="37" cy="37" r="8"/><circle cx="50" cy="31" r="9"/><circle cx="63" cy="37" r="8"/><circle cx="44" cy="41" r="7"/><circle cx="57" cy="41" r="7"/></g>'
           '<path d="M29 43h42l-6 36H35z" fill="#FFF"/><path d="M36.500 43h7l1.500 36h-6zM56.500 43h7l-2.500 36h-6z" fill="#E23B4E"/>'
           f'<circle cx="44" cy="58" r="5" fill="{T}" stroke="#fff" stroke-width="1.500"/><circle cx="56" cy="58" r="5" fill="{P}" stroke="#fff" stroke-width="1.500"/>')
BARS = "".join(f'<rect x="{x}" y="0" width="9.100" height="35" fill="{c}"/>' for x, c in zip((0, 9, 18, 27, 36, 45), ("#F2F2F2", "#F4D03F", "#4CC9C4", "#58B368", "#F06EA0", "#4F7BE8")))
TEST = ('<path d="M50 66v9M40.500 75.500h19" stroke="#F2F2F2" stroke-width="4.600"/><defs><clipPath id="c"><rect x="23" y="27" width="54" height="39" rx="5"/></clipPath></defs>'
        f'<g clip-path="url(#c)"><g transform="translate(23 27)">{BARS}</g><rect x="23" y="55" width="54" height="11" fill="#14161C"/></g>'
        '<rect x="23" y="27" width="54" height="39" rx="5" fill="none" stroke="#F2F2F2" stroke-width="4"/>'
        f'<rect x="33.500" y="33" width="33" height="16.500" rx="8.250" fill="#14161C"/><circle cx="42.600" cy="41.250" r="4.800" fill="{T}"/><circle cx="57.400" cy="41.250" r="4.800" fill="{P}"/>')
HEART = '<path transform="translate(50 48) scale(1.05)" d="M0 9C-14 -1-9-10-4-10-1.500-10 0-8 0-6.500 0-8 1.500-10 4-10 9-10 14-1 0 9Z" fill="#FF5C8A"/>'
CLAP = ('<rect x="23" y="44" width="54" height="33" rx="4" fill="#F2F2F2"/><g transform="rotate(-14 23 42)"><rect x="23" y="31" width="54" height="11" rx="2.500" fill="#F2F2F2"/>'
        '<path d="M31.500 30h8l-6 13h-8zM47.500 30h8l-6 13h-8zM63.500 30h8l-6 13h-8z" fill="#1B1E27"/></g><rect x="23" y="44" width="54" height="4" fill="#F5A65B"/>'
        f'<circle cx="41.600" cy="62.500" r="6.200" fill="{T}"/><circle cx="58.400" cy="62.500" r="6.200" fill="{P}"/>')
CURTAIN = ('<rect x="-25" y="-25" width="150" height="150" fill="#0B0C10"/><path d="M-25-25H50V0C46 40 34 66 18 100L6 125H-25z" fill="#B3182D"/><path d="M125-25H50V0C54 40 66 66 82 100L94 125H125z" fill="#B3182D"/>'
           '<path d="M-4 0C-4 45-8 80-14 125M12 0C12 45 8 75-1 125M27 0C26 42 20 75 5 115M41 0C38 38 28 68 13 104M104 0C104 45 108 80 114 125M88 0C88 45 92 75 101 125M73 0C74 42 80 75 95 115M59 0C62 38 72 68 87 104" stroke="#8A0F20" stroke-width="2.500" fill="none"/>'
           '<path d="M-25-25H125V13' + "c-8 8-17 8-25 0" * 6 + 'z" fill="#D9A441"/>')
SUN = ("#6B2FA0", "#E0527A", "#F6A14B")
V = {"blauw": ("#1F4E9E", tv("#FFFFFF", dots("#8FE3FF", "#FFB3D1"))), "paars": ("#5B2A86", tv("#F3E3FF", dots("#7FE7DF", "#FF9CC6"))),
     "roze": ("#F48FB4", tv("#4A1230", dots("#4A1230", "#FFFFFF"))), "zonsondergang": (SUN, tv("#FFFFFF", dots("#FFE08A", "#FFFFFF"))),
     "retro": ("#E9D8B4", RETRO), "popcorn": ("#7C1220", POPCORN),
     "testbeeld": ("noise", TEST), 
     "hart": ("#2A0F1D", tv("#FF8FB0", HEART)), "klapper": ("#1B1E27", CLAP), "doek": (CURTAIN, f'<circle cx="42.400" cy="66" r="6" fill="{T}"/><circle cx="57.600" cy="66" r="6" fill="{P}"/>')}   # the last four are the secret ones (badges)
DENS = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}
def svg(body, box, defs=""): return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{box}">{defs}{body}</svg>'
def png(s, size, path):
    r = subprocess.run(["rsvg-convert", "-w", str(size), "-h", str(size)], input=s.encode(), capture_output=True, check=True).stdout
    Image.open(io.BytesIO(r)).convert("RGBA").save(path)
def noise():
    """TV static, always the same: 72 x 72 grey blocks over the full 108 dp"""
    r = random.Random(7); im = Image.new("RGB", (72, 72)); im.putdata([(v, v, v + 4) for v in (r.randint(50, 150) for _ in range(72 * 72))]); return im.resize((432, 432), Image.NEAREST)
def drawn(b):
    """a background that is a drawing itself: over the full 108 dp, so nothing is missing when a launcher moves it"""
    return Image.open(io.BytesIO(subprocess.run(["rsvg-convert", "-w", "864", "-h", "864"], input=svg(b, "-25 -25 150 150").encode(), capture_output=True, check=True).stdout)).convert("RGB")
cols = []
for v, (bg, body) in V.items():
    grad = isinstance(bg, tuple); static = noise() if bg == "noise" else drawn(bg) if bg[0] == "<" else None
    defs = (f'<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{bg[0]}"/><stop offset=".5" stop-color="{bg[1]}"/><stop offset="1" stop-color="{bg[2]}"/></linearGradient></defs>' if grad else "")
    fill = "url(#g)" if grad or static else bg
    if static:
        b = io.BytesIO(); static.save(b, "PNG")
        defs = ('<defs><pattern id="g" x="-25" y="-25" width="150" height="150" patternUnits="userSpaceOnUse"><image width="150" height="150" '
                f'href="data:image/png;base64,{base64.b64encode(b.getvalue()).decode()}"/></pattern></defs>')
    full = lambda shape: svg(shape + body, "0 0 100 100", defs)
    sq, ro = f'<rect width="100" height="100" rx="22" fill="{fill}"/>', f'<circle cx="50" cy="50" r="50" fill="{fill}"/>'
    for dn, f in DENS.items():
        d = os.path.join(RES, "mipmap-" + dn)
        png(svg(body, "-25 -25 150 150"), round(108 * f), os.path.join(d, f"ic_{v}_fg.png"))  # 100 units = the 72 of 108 dp that show
        if static: static.resize((round(108 * f),) * 2, Image.BOX).save(os.path.join(d, f"ic_{v}_bg.png"))
        png(full(sq), round(48 * f), os.path.join(d, f"ic_{v}.png")); png(full(ro), round(48 * f), os.path.join(d, f"ic_{v}_round.png"))
    for suf in ("", "_round"):
        open(os.path.join(RES, "mipmap-anydpi-v26", f"ic_{v}{suf}.xml"), "w").write(
            f'<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
            f'    <background android:drawable="@{f"mipmap/ic_{v}_bg" if static else f"drawable/icbg_{v}" if grad else f"color/icbg_{v}"}"/>\n    <foreground android:drawable="@mipmap/ic_{v}_fg"/>\n</adaptive-icon>\n')
    if grad:
        open(os.path.join(RES, "drawable", f"icbg_{v}.xml"), "w").write('<?xml version="1.0" encoding="utf-8"?>\n<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">\n'
            f'    <gradient android:angle="270" android:startColor="{bg[0]}" android:centerColor="{bg[1]}" android:endColor="{bg[2]}"/>\n</shape>\n')
    elif not static: cols.append(f'    <color name="icbg_{v}">{bg}</color>')
    png(full(sq), 120, os.path.join(ROOT, "web/icons", v + ".png"))
open(os.path.join(RES, "values/icons_extra.xml"), "w").write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n' + "\n".join(cols) + "\n</resources>\n")
print("extra icons ready:", ", ".join(V))
