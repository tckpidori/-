"""Собирает картинки по слоям: тело без рук → u_<имя>.webp, оружие с кистями → u_<имя>_w.webp.
Правит src/art/units.json. Запуск: python3 tools/art/build_parts.py [имя ...]"""
import sys, os, json
import numpy as np
from PIL import Image
from scipy import ndimage

# Рабочая папка с листами: gen/dl/<имя>_parts.png. Можно задать свою через KT_GEN.
BASE = os.environ.get('KT_GEN', 'gen').rstrip('/') + '/'
ART = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'src', 'art') + os.sep

# span — высота тела на картинке (пикселей листа юнитов), c — центр шлема (доли вырезки).
# Оружие: i — номер вырезки, s — суффикс файла, g — точка хвата, tip — кончик, blade — где начинается лезвие (доля ширины).
CFG = {
    'kharn': dict(span=146, c=(0.68, 0.50), w=[dict(i=1, s='w', g=(0.32, 0.42), tip=(1.0, 0.50), blade=0.70)]),
    'loken': dict(span=150, c=(0.62, 0.50), w=[dict(i=1, s='w', g=(0.17, 0.50), tip=(1.0, 0.52), blade=0.33)]),
    'tarvitz': dict(span=174, c=(0.70, 0.42), w=[dict(i=1, s='w', g=(0.20, 0.50), tip=(1.0, 0.50), blade=0.33)]),
    'ahriman': dict(span=182, c=(0.72, 0.42), w=[dict(i=1, s='w', g=(0.27, 0.60), tip=(1.0, 0.60), blade=0.78)]),
    'abaddon': dict(span=160, c=(0.62, 0.50), haze=True, w=[
        dict(i=2, s='w', g=(0.13, 0.50), tip=(1.0, 0.50), blade=0.33),
        dict(i=1, s='w2', g=(0.08, 0.47), tip=(1.0, 0.50), blade=0.70)]),
    'regulus': dict(span=270, c=(0.68, 0.50), w=[dict(i=1, s='w', g=(0.25, 0.42), tip=(1.0, 0.40), blade=0.9)]),
    'berserker': dict(span=146, c=(0.62, 0.50), w=[dict(i=1, s='w', g=(0.22, 0.42), tip=(1.0, 0.55), blade=0.55)]),
    'cultist': dict(span=140, c=(0.72, 0.50), w=[dict(i=1, s='w', g=(0.25, 0.48), tip=(1.0, 0.40), blade=0.40)]),
    'bolter': dict(span=146, c=(0.68, 0.50), w=[dict(i=1, s='w', g=(0.30, 0.40), tip=(1.0, 0.33), blade=0.9)]),
    'kakophoni': dict(span=146, c=(0.70, 0.50), w=[dict(i=1, s='w', g=(0.28, 0.52), tip=(1.0, 0.50), blade=0.9)]),
    'terminator': dict(span=160, c=(0.62, 0.50), w=[dict(i=1, s='w', g=(0.10, 0.50), tip=(1.0, 0.50), blade=0.60)]),
    'eidolon': dict(span=168, c=(0.69, 0.50), w=[dict(i=1, s='w', g=(0.35, 0.50), tip=(1.0, 0.50), blade=0.80, scale=0.92)]),
    'lucius': dict(span=150, c=(0.52, 0.50), w=[dict(i=1, s='w', g=(0.21, 0.47), tip=(1.0, 0.32), blade=0.31)]),
}
if os.path.exists(BASE + 'cfg_extra.json'):
    CFG.update(json.load(open(BASE + 'cfg_extra.json')))

def clean(img, haze):
    """Убирает дымку вокруг части: мягкое свечение, которое модель иногда добавляет."""
    a = np.array(img).astype(np.float32)
    al = a[..., 3]
    if haze:
        al = np.clip((al - 150) / (255 - 150), 0, 1) * 255
    else:
        al = np.clip((al - 30) / (255 - 30), 0, 1) * 255
    a[..., 3] = al
    return Image.fromarray(a.astype(np.uint8))

def trim(img):
    box = img.getchannel('A').point(lambda v: 255 if v > 8 else 0).getbbox()
    return img.crop(box), box

def r4(v):
    return round(float(v), 4)

def main(names):
    data = json.load(open(ART + 'units.json'))
    units = data['units']
    for n in names:
        cfg = CFG[n]
        body = clean(Image.open(BASE + f'crops/{n}_0.png').convert('RGBA'), cfg.get('haze'))
        k = cfg['span'] / body.height
        cx, cy = cfg['c'][0] * body.width, cfg['c'][1] * body.height
        body, box = trim(body)
        cx -= box[0]
        cy -= box[1]
        w, h = max(1, round(body.width * k)), max(1, round(body.height * k))
        body = body.resize((w, h), Image.LANCZOS)
        body.save(ART + f'u_{n}.webp', quality=92, method=6)
        units[n] = dict(w=w, h=h, ox=r4(cx * k / w), oy=r4(cy * k / h))
        atk = f'{n}_atk'
        if atk in units:
            del units[atk]
            if os.path.exists(ART + f'u_{atk}.webp'):
                os.remove(ART + f'u_{atk}.webp')
        for wc in cfg['w']:
            img = clean(Image.open(BASE + f"crops/{n}_{wc['i']}.png").convert('RGBA'), cfg.get('haze'))
            kk = k * wc.get('scale', 1)
            gx, gy = wc['g'][0] * img.width, wc['g'][1] * img.height
            tx, ty = wc['tip'][0] * img.width, wc['tip'][1] * img.height
            bx = wc['blade'] * img.width
            img, box = trim(img)
            ww, hh = max(1, round(img.width * kk)), max(1, round(img.height * kk))
            img = img.resize((ww, hh), Image.LANCZOS)
            img.save(ART + f"u_{n}_{wc['s']}.webp", quality=92, method=6)
            units[f"{n}_{wc['s']}"] = dict(
                w=ww, h=hh, ox=r4((gx - box[0]) * kk / ww), oy=r4((gy - box[1]) * kk / hh),
                tx=round((tx - gx) * kk, 1), ty=round((ty - gy) * kk, 1), bx=round((bx - gx) * kk, 1))
        print(n, units[n], [units[f"{n}_{wc['s']}"] for wc in cfg['w']])
    lines = ['{', f'  "body": {data["body"]},', '  "units": {']
    keys = list(units.keys())
    for i, key in enumerate(keys):
        lines.append(f'    {json.dumps(key)}: {json.dumps(units[key])}' + (',' if i < len(keys) - 1 else ''))
    lines += ['  }', '}', '']
    open(ART + 'units.json', 'w').write('\n'.join(lines))

if __name__ == '__main__':
    main(sys.argv[1:] or list(CFG.keys()))
