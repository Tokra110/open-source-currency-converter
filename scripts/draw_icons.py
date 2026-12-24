"""Draws the icon: a price tag with a euro sign whose two bars are arrows.

Every size has a drawing of its own, so that the edges sit on whole pixels. The small
ones leave out what would only blur there: the arrow heads and the hole.
Needs ImageMagick. Writes icons/icon.svg and the PNG files next to it.
"""

import math
import subprocess
from pathlib import Path

YELLOW = '#ffd400'
BLACK = '#000'
ICONS = Path(__file__).resolve().parent.parent / 'icons'


def f(value):
    return f'{value:.3f}'.rstrip('0').rstrip('.')


def tag(size, cut, radius, hole=None, soft=0):
    """A square with one corner cut off. The hole (x, y, radius) shows what is behind it, `soft` rounds the cut."""
    slope = soft * math.sqrt(0.5)
    outline = (
        f'M{f(cut + soft)} 0H{f(size - radius)}A{radius} {radius} 0 0 1 {size} {radius}'
        f'V{f(size - radius)}A{radius} {radius} 0 0 1 {f(size - radius)} {size}'
        f'H{radius}A{radius} {radius} 0 0 1 0 {f(size - radius)}V{f(cut + soft)}'
        f'Q0 {f(cut)} {f(slope)} {f(cut - slope)}L{f(cut - slope)} {f(slope)}Q{f(cut)} 0 {f(cut + soft)} 0Z'
    )
    if hole:
        x, y, r = hole
        outline += f'M{f(x - r)} {f(y)}a{r} {r} 0 1 0 {f(2 * r)} 0a{r} {r} 0 1 0 {f(-2 * r)} 0Z'
    return f'<path fill="{YELLOW}" fill-rule="evenodd" d="{outline}"/>'


def curve(x, y, outer, width, angle):
    """The round part of the euro sign, open on the right by `angle` degrees up and down."""
    r = outer - width / 2
    dx, dy = r * math.cos(math.radians(angle)), r * math.sin(math.radians(angle))
    return (f'<path fill="none" stroke="{BLACK}" stroke-width="{f(width)}" '
            f'd="M{f(x + dx)} {f(y - dy)}A{f(r)} {f(r)} 0 1 0 {f(x + dx)} {f(y + dy)}"/>')


def bar(start, end, top, width, head=(0, 0)):
    """A bar of the euro sign. With a head (length, height) it is an arrow with its tip at `end`."""
    length, height = head
    neck = end - length if end > start else end + length
    middle, wing = top + width / 2, (height - width) / 2 if length else 0
    return (f'<path fill="{BLACK}" d="M{f(start)} {f(top)}H{f(neck)}V{f(top - wing)}L{f(end)} {f(middle if length else top)}'
            f'L{f(neck)} {f(top + width + wing)}V{f(top + width)}H{f(start)}Z"/>')


def svg(size, *parts):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 {size} {size}">'
            f'{"".join(parts)}</svg>\n')


DRAWINGS = {
    16: svg(16, tag(16, 4, 3), curve(9.5, 8.5, 6.5, 2.5, 46), bar(1, 11, 6, 2), bar(1, 10, 9, 2)),
    24: svg(24, tag(24, 7, 4, (5.5, 5.5, 1.5)), curve(14.5, 13, 9, 3.25, 47), bar(3, 17, 9, 3), bar(3, 15, 14, 3)),
    32: svg(32, tag(32, 10, 5, (7.5, 7.5, 2)), curve(19.5, 17.5, 11.5, 4, 49),
            bar(4, 26, 13, 3, (4.5, 7)), bar(22, 2, 19, 3, (4.5, 7))),
    48: svg(48, tag(48, 14, 7, (11, 11, 2.75), 2), curve(29.5, 26, 17, 5.75, 50),
            bar(6, 39, 20, 4, (6.5, 10)), bar(33, 3, 28, 4, (6.5, 10))),
    96: svg(96, tag(96, 28, 14, (22, 22, 5.5), 4), curve(59, 52, 34, 12, 49),
            bar(13, 78, 38, 9, (13.5, 20)), bar(66, 5, 56, 9, (13.5, 20))),
    128: svg(128, tag(128, 37, 19, (29.5, 29.5, 7.25), 5), curve(79, 69, 45.5, 16, 49),
             bar(18, 104, 51, 12, (18, 27)), bar(88, 7, 75, 12, (18, 27))),
}


def draw(size, name, canvas=None):
    canvas = canvas or size
    subprocess.run(
        ['magick', '-background', 'none', 'svg:-', '-gravity', 'center', '-extent', f'{canvas}x{canvas}',
         '-strip', '-define', 'png:compression-level=9', f'PNG32:{ICONS / name}'],
        input=DRAWINGS[size].encode(), check=True,
    )


if __name__ == '__main__':
    (ICONS / 'icon.svg').write_text(DRAWINGS[128], encoding='utf8')
    for size in (16, 24, 32, 48):
        draw(size, f'icon{size}.png')
    # The Chrome Web Store wants 16 pixels of space on every side of the large one.
    draw(96, 'icon128.png', canvas=128)
