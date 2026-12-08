"""Режет лист «тело + оружие» на части. Запуск: python3 tools/art/split.py имя [имя ...]
Кладёт вырезки в gen/crops/<name>_<i>.png (0 — тело, дальше оружие сверху вниз) и сетку для разметки."""
import sys, os
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

# Рабочая папка с листами: gen/dl/<имя>_parts.png. Можно задать свою через KT_GEN.
BASE = os.environ.get('KT_GEN', 'gen').rstrip('/') + '/'

def split(name):
    os.makedirs(BASE + 'crops', exist_ok=True)
    im = Image.open(BASE + f'dl/{name}_parts.png').convert('RGBA')
    a = np.array(im)
    alpha = a[..., 3]
    solid = alpha > 110
    lab, n = ndimage.label(solid)
    sizes = ndimage.sum(solid, lab, range(1, n + 1))
    keep = [i + 1 for i, s in enumerate(sizes) if s > 2500]
    boxes = []
    for i in keep:
        m = lab == i
        # Края со сглаживанием: берём и полупрозрачные пиксели вплотную к части.
        grow = ndimage.binary_dilation(m, iterations=3) & (alpha > 40)
        ys, xs = np.where(grow)
        boxes.append((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1, grow))
    boxes.sort(key=lambda b: b[0])
    body = boxes[0]
    rest = sorted(boxes[1:], key=lambda b: b[1])
    out = []
    for idx, (x0, y0, x1, y1, m) in enumerate([body] + rest):
        part = a.copy()
        part[~m] = 0
        crop = Image.fromarray(part[y0:y1, x0:x1])
        crop.save(BASE + f'crops/{name}_{idx}.png')
        out.append(crop)
    return out

def grid(img, cell=420):
    k = min(cell / img.width, cell / img.height)
    w, h = int(img.width * k), int(img.height * k)
    bg = Image.new('RGBA', (w, h), (60, 80, 60, 255))
    bg.alpha_composite(img.resize((w, h), Image.LANCZOS))
    d = ImageDraw.Draw(bg)
    for i in range(1, 10):
        c = (255, 255, 0, 255) if i == 5 else (255, 255, 255, 110)
        d.line([(w * i / 10, 0), (w * i / 10, h)], fill=c, width=1)
        d.line([(0, h * i / 10), (w, h * i / 10)], fill=c, width=1)
    return bg

if __name__ == '__main__':
    names = sys.argv[1:]
    cells = []
    for n in names:
        parts = split(n)
        print(n, [p.size for p in parts])
        for i, p in enumerate(parts):
            cells.append((f'{n}_{i}', grid(p)))
    W = 440
    cols = 4
    rows = (len(cells) + cols - 1) // cols
    sheet = Image.new('RGB', (W * cols, W * rows), (30, 30, 30))
    d = ImageDraw.Draw(sheet)
    for i, (label, g) in enumerate(cells):
        x, y = (i % cols) * W, (i // cols) * W
        sheet.paste(g.convert('RGB'), (x + (W - g.width) // 2, y + 18 + (W - 18 - g.height) // 2))
        d.text((x + 4, y + 3), f'{label} {g.width}x{g.height}', fill=(255, 255, 255))
    sheet.save(BASE + 'grid_' + '_'.join(names[:2]) + '.jpg', quality=88)
