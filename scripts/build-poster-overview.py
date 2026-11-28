"""Build the private, fixed-resolution library overview once, outside generation."""
import argparse
import hashlib
import json
import math
from pathlib import Path
from PIL import Image, ImageOps

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--corpus', required=True)
args = parser.parse_args()
root = Path(args.corpus)
rows = [json.loads(line) for line in (root / 'manifest.jsonl').read_text().splitlines()]
if not rows or len(rows) > 2000:
    raise ValueError('Overview needs 1-2000 images.')
columns = math.ceil(math.sqrt(len(rows) * 1.1))
lines = math.ceil(len(rows) / columns)
cell_width = min(200, 1792 // columns)
cell_height = min(250, 2048 // lines)
overview = Image.new('RGB', (columns * cell_width, lines * cell_height), '#eeeae4')
for index, row in enumerate(rows):
    with Image.open(root / row['asset']) as image:
        tile = ImageOps.contain(image.convert('RGB'), (cell_width - 4, cell_height - 4))
        x = (index % columns) * cell_width + (cell_width - tile.width) // 2
        y = (index // columns) * cell_height + (cell_height - tile.height) // 2
        overview.paste(tile, (x, y))
# A palette PNG keeps the input small while preserving every tile. The overview
# communicates layout and visual variety; close references retain fine detail.
overview.quantize(colors=256).save(root / 'overview.png', optimize=True)
data = (root / 'overview.png').read_bytes()
if len(data) > 4_000_000:
    raise ValueError('Overview exceeds the fixed private image budget.')
record = dict(hash=hashlib.sha256(data).hexdigest(), width=overview.width,
              height=overview.height, imageCount=len(rows))
(root / 'overview.json').write_text(json.dumps(record))
print(json.dumps(dict(**record, bytes=len(data))))
