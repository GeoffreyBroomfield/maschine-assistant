#!/usr/bin/env python3
"""Recolour a Maschine+ Custom Resources export onto the Maschine Assistant palette.

Usage:
    recolor.py <Built-in dir> <Custom dir> [options]

Default palette is the Maschine Assistant app's original theme:
    bg #111214  panel #181a1e  fg #d8dbe0  accent #d98a3a  ok #5fbf7f  bad #d9625a

Greys are mapped by luminance onto a ramp from --dark to --light. Saturated
colours keep their meaning: yellow/orange becomes the accent, red the error
colour, green the ok colour, blue a muted blue, and everything else the accent.
Only stylesheets that contain colour literals and PNGs are written; Lua scripts
are never copied, so the built-in scripts stay in charge.
"""
import argparse
import colorsys
import re
import sys
from pathlib import Path

try:
    import numpy as np
    from PIL import Image
except ImportError:
    sys.exit("needs Pillow + numpy (use the bundled python)")

RGB_RE = re.compile(r'(rgba?)\s*\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*(\d+)\s*)?\)')
HEX_RE = re.compile(r'#([0-9a-fA-F]{6})\b')
GREY_SAT = 0.18


def ramp(lum, dark, light):
    t = lum / 255.0
    return tuple(int(round(dark[i] + (light[i] - dark[i]) * t)) for i in range(3))


def target_for(r, g, b, pal):
    """Return (target colour, brightness 0..1) for a saturated pixel."""
    h, s, v = colorsys.rgb_to_hsv(r / 255.0, g / 255.0, b / 255.0)
    hue = h * 360.0
    if 15 <= hue < 70 or hue >= 345 or hue < 15 or 270 <= hue < 345:
        target = pal['accent'] if 15 <= hue < 70 or 270 <= hue < 345 else pal['bad']
    elif 70 <= hue < 170:
        target = pal['ok']
    elif 170 <= hue < 270:
        target = pal['blue']
    else:
        target = pal['accent']
    t = min(1.0, max(r, g, b) / 240.0)
    return target, t


def recolour_rgb(r, g, b, pal):
    mx, mn = max(r, g, b), min(r, g, b)
    sat = 0.0 if mx == 0 else (mx - mn) / mx
    if sat < GREY_SAT:
        lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
        return ramp(lum, pal['dark'], pal['light'])
    target, t = target_for(r, g, b, pal)
    return tuple(int(round(pal['dark'][i] + (target[i] - pal['dark'][i]) * t)) for i in range(3))


GROUP_COLOUR_LINE = re.compile(r'^\s*(?:@define\s+\$color(?:1[0-6]|[0-9])\b|palette\d+-color\d+\s*:)')


def recolour_text(text, pal):
    lines = text.splitlines(keepends=True)
    keep = {i: line for i, line in enumerate(lines) if GROUP_COLOUR_LINE.match(line)}

    def sub_rgb(m):
        r, g, b = int(m.group(2)), int(m.group(3)), int(m.group(4))
        rr, gg, bb = recolour_rgb(r, g, b, pal)
        a = ',%s' % m.group(5) if m.group(5) is not None else ''
        return '%s(%d,%d,%d%s)' % (m.group(1), rr, gg, bb, a)

    def sub_hex(m):
        h = m.group(1)
        rr, gg, bb = recolour_rgb(int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), pal)
        return '#%02x%02x%02x' % (rr, gg, bb)

    out = HEX_RE.sub(sub_hex, RGB_RE.sub(sub_rgb, text))
    if keep:
        out_lines = out.splitlines(keepends=True)
        for i, line in keep.items():
            if i < len(out_lines):
                out_lines[i] = line
        out = ''.join(out_lines)
    return out


def recolour_png(src, dst, pal):
    with Image.open(src) as im0:
        im = im0.convert('RGBA')
    arr = np.asarray(im).astype(np.float32)
    rgb = arr[..., :3]
    mx = rgb.max(axis=-1)
    mn = rgb.min(axis=-1)
    sat = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1), 0)
    lum = rgb[..., 0] * 0.2126 + rgb[..., 1] * 0.7152 + rgb[..., 2] * 0.0722

    d = np.maximum(mx - mn, 1e-6)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    h = np.zeros_like(lum)
    mr = (mx == r) & (mx > mn)
    mg = (mx == g) & (mx > mn) & ~mr
    mb = (mx == b) & (mx > mn) & ~mr & ~mg
    h[mr] = (60 * ((g - b) / d) % 360)[mr]
    h[mg] = (60 * ((b - r) / d + 2))[mg]
    h[mb] = (60 * ((r - g) / d + 4))[mb]

    out = np.empty_like(rgb)
    grey = sat < GREY_SAT
    t = (lum / 255.0)[..., None]
    out[grey] = (np.array(pal['dark'], np.float32)
                 + (np.array(pal['light'], np.float32) - np.array(pal['dark'], np.float32)) * t)[grey]

    targets = np.empty_like(rgb)
    targets[...] = np.array(pal['accent'], np.float32)
    targets[(h >= 70) & (h < 170)] = np.array(pal['ok'], np.float32)
    targets[(h >= 170) & (h < 270)] = np.array(pal['blue'], np.float32)
    red = (h < 15) | (h >= 345)
    targets[red] = np.array(pal['bad'], np.float32)
    tc = np.clip(mx / 240.0, 0, 1)[..., None]
    out[~grey] = (np.array(pal['dark'], np.float32)
                  + (targets - np.array(pal['dark'], np.float32)) * tc)[~grey]

    out = np.clip(np.rint(np.concatenate([out, arr[..., 3:4]], axis=-1)), 0, 255).astype(np.uint8)
    dst.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(out, 'RGBA').save(dst, 'PNG')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('builtin')
    ap.add_argument('custom')
    ap.add_argument('--dark', default='17,18,20')
    ap.add_argument('--light', default='216,219,224')
    ap.add_argument('--accent', default='217,138,58')
    ap.add_argument('--ok', default='95,191,127')
    ap.add_argument('--bad', default='217,98,90')
    ap.add_argument('--blue', default='100,140,190')
    ap.add_argument('--no-pictures', action='store_true')
    a = ap.parse_args()
    pal = {k: tuple(int(x) for x in getattr(a, k).split(','))
           for k in ('dark', 'light', 'accent', 'ok', 'bad', 'blue')}
    src_root, dst_root = Path(a.builtin), Path(a.custom)
    if not src_root.is_dir():
        sys.exit('no such built-in folder: %s' % src_root)
    n_css = n_png = 0
    for f in sorted(src_root.rglob('*')):
        if not f.is_file():
            continue
        rel = f.relative_to(src_root)
        if rel.parts[0] == 'Scripts':
            continue
        if f.suffix.lower() == '.txt' and rel.parts[0] == 'stylesheets':
            text = f.read_text(encoding='utf-8', errors='replace')
            if RGB_RE.search(text) or HEX_RE.search(text):
                dst = dst_root / rel
                dst.parent.mkdir(parents=True, exist_ok=True)
                dst.write_text(recolour_text(text, pal), encoding='utf-8')
                n_css += 1
        elif f.suffix.lower() == '.png' and rel.parts[0] == 'pictures' and not a.no_pictures:
            recolour_png(f, dst_root / rel, pal)
            n_png += 1
    print('wrote %d stylesheets, %d pictures to %s' % (n_css, n_png, dst_root))


if __name__ == '__main__':
    main()
