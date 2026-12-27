"""Pripravi slike likov: data/slike/icons/stock.webp (mreža 10 x n v vrstnem redu fighters.js) in data/slike/art/<id>.webp.

Vir: https://github.com/joaorb64/StreamHelperAssets, games/ssbu. Potrebuje Pillow.
Uporaba: python3 tools/fighter-art.py <mapa z icon__<id>.png in full__<id>.png>
"""
import re, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from PIL import Image

root, src = Path(__file__).resolve().parent.parent, Path(sys.argv[1])
rows = re.findall(r"`([^`]+)`", (root / "public/fighters.js").read_text())
ids = [x.split(" ", 2)[1] for row in rows[:2] for x in row.split("|")]
sheet = Image.new("RGBA", (640, 64 * -(-len(ids) // 10)))
out = root / "data/slike"
for d in ("art", "icons"):
    (out / d).mkdir(parents=True, exist_ok=True)


def convert(i):
    art = Image.open(src / f"full__{i}.png").convert("RGBA")
    art = art.crop(art.getbbox())
    art.thumbnail((400, 400))
    art.save(out / f"art/{i}.webp", quality=80)


for n, i in enumerate(ids):
    sheet.paste(Image.open(src / f"icon__{i}.png").convert("RGBA").resize((64, 64)), (n % 10 * 64, n // 10 * 64))
with ThreadPoolExecutor() as pool:
    list(pool.map(convert, ids))
sheet.save(out / "icons/stock.webp", quality=90)
print(len(ids), "likov")
