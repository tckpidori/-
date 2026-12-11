"""Готовит сгенерированные картинки для игры: обрезка, размер, WebP.

Использование:
  python3 tools/convert_art.py <папка_с_png> <public/art>

Файлы card_<id>.png → public/art/cards/<id>.webp (600×900, портрет 2:3)
Файлы tile_<id>.png → public/art/tiles/<id>.webp (512×512)
"""
import sys
from pathlib import Path

from PIL import Image, ImageOps

TARGETS = {
    "card_": ("cards", (600, 900)),
    "tile_": ("tiles", (512, 512)),
}


def main() -> None:
    src_dir, out_root = Path(sys.argv[1]), Path(sys.argv[2])
    for src in sorted(src_dir.glob("*.png")):
        for prefix, (folder, size) in TARGETS.items():
            if not src.stem.startswith(prefix):
                continue
            key = src.stem[len(prefix):]
            img = Image.open(src).convert("RGB")
            img = ImageOps.fit(img, size, Image.LANCZOS)
            dst = out_root / folder / f"{key}.webp"
            dst.parent.mkdir(parents=True, exist_ok=True)
            img.save(dst, "WEBP", quality=84, method=6)
            print(f"{folder}/{key}.webp")


if __name__ == "__main__":
    main()
