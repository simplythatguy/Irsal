"""Private, resumable poster-corpus ingestion. Originals are never modified.

Requires Python 3.11, Pillow and numpy. Outputs belong in ignored work/.
IDs hash original bytes; exact duplicates retain every source path. Perceptual
neighbors are review candidates, never automatic claims of duplication.
"""
import argparse
import hashlib
import json
import io
import subprocess
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps


def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def visual_hash(image):
    # Low-frequency DCT pHash, excluding DC. Independent of optional ML runtimes.
    pixels = np.asarray(image.convert("L").resize((32, 32)), dtype=float)
    basis = np.cos(np.pi / 32 * (np.arange(32) + .5)[None, :] * np.arange(8)[:, None])
    low = (basis @ pixels @ basis.T).ravel()[1:]
    bits = low > np.median(low)
    return f"{sum(int(v) << i for i, v in enumerate(bits)):016x}"


def split_for(group):
    n = int(hashlib.sha256(("irsal-poster-split-v1:" + group).encode()).hexdigest()[:8], 16) % 100
    return "test" if n < 15 else "validation" if n < 30 else "train"


def write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def ingest(args):
    source = Path(args.source).resolve(strict=True)
    output = Path(args.output).resolve()
    if source == output or source in output.parents:
        raise ValueError("Keep output outside the input corpus.")
    output.mkdir(parents=True, exist_ok=True)
    (output / "assets").mkdir(exist_ok=True)
    (output / "annotations").mkdir(exist_ok=True)
    manifest = output / "manifest.jsonl"
    rows = {r["id"]: r for r in (json.loads(line) for line in manifest.read_text(encoding="utf-8").splitlines())} if manifest.exists() else {}
    reference_library = getattr(args, 'reference_library', False)
    if rows and any((r.get('split') == 'reference') != reference_library for r in rows.values()):
        raise ValueError('Use a separate corpus for a reference library; frozen evaluation splits cannot be reassigned.')
    failures, encountered = [], []
    files = sorted(p for p in source.rglob("*") if p.is_file())
    for path in files:
        if path.suffix.lower() not in {".jpg", ".jpeg", ".png", ".webp", ".gif", ".mp4"}:
            failures.append({"source": str(path), "reason": "unsupported extension"})
            continue
        asset_id = digest(path)
        encountered.append(asset_id)
        provenance = {"path": str(path), "collection": args.collection, "label": args.label,
                      "labelSource": "human-folder", "rights": args.rights}
        if asset_id in rows:
            if provenance not in rows[asset_id]["sources"]:
                rows[asset_id]["sources"].append(provenance)
            continue
        try:
            image_source = path
            if path.suffix.lower() == '.mp4':
                import imageio_ffmpeg
                frame = subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), '-v', 'error', '-i', str(path),
                                        '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', '-'],
                                       check=True, capture_output=True, timeout=30).stdout
                image_source = io.BytesIO(frame)
            with Image.open(image_source) as raw:
                if getattr(raw, 'is_animated', False):
                    raw.seek(raw.n_frames // 2)
                raw.load()
                image = ImageOps.exif_transpose(raw).convert("RGB")
            w, h = image.size
            small = np.asarray(image.resize((128, 128)), dtype=float) / 255
            luminance = small @ np.array([.2126, .7152, .0722])
            pal = image.resize((128, 128)).quantize(colors=5, method=Image.Quantize.MEDIANCUT)
            palette = pal.getpalette()
            colors = ["#" + "".join(f"{v:02x}" for v in palette[i*3:i*3+3]) for _, i in sorted(pal.getcolors(), reverse=True)]
            asset = "assets/" + asset_id + ".jpg"
            preview = image.copy()
            preview.thumbnail((1200, 1200))
            preview.save(output / asset, "JPEG", quality=93, optimize=True)
            rows[asset_id] = {
                "schemaVersion": 1, "id": asset_id, "sources": [provenance],
                "asset": asset, "width": w, "height": h, "aspectRatio": round(w/h, 4),
                "bytes": path.stat().st_size, "phash": visual_hash(image), "palette": colors,
                "metrics": {"luminanceMean": round(float(luminance.mean()), 4),
                            "luminanceStd": round(float(luminance.std()), 4),
                            "edgeDensity": round(float((np.abs(np.diff(luminance, axis=0)) > .12).mean()), 4)},
                "ingestedAt": datetime.now(timezone.utc).isoformat(),
            }
        except (OSError, ValueError, Image.DecompressionBombError, subprocess.SubprocessError) as error:
            failures.append({"source": str(path), "reason": type(error).__name__})

    # Band index bounds candidate comparisons for future larger collections.
    # With <= 6 differing bits and 8 bands at least one band must match.
    buckets, pairs, parent = defaultdict(list), [], {i: i for i in rows}
    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x
    for asset_id, row in sorted(rows.items()):
        ph = int(row["phash"], 16)
        candidates = set()
        bands = [(band, (ph >> (8*band)) & 255) for band in range(8)]
        for band in bands:
            candidates.update(buckets[band])
        for other in candidates:
            distance = (ph ^ int(rows[other]["phash"], 16)).bit_count()
            if distance <= 6:
                pairs.append({"a": other, "b": asset_id, "distance": distance, "status": "needs-human-review"})
                # Conservative grouping prevents near-duplicate evaluation leakage;
                # neither record is deleted or assigned the other's preference.
                a, b = find(other), find(asset_id)
                parent[max(a, b)] = min(a, b)
        for band in bands:
            buckets[band].append(asset_id)
    ordered = sorted(rows.values(), key=lambda row: row["sources"][0]["path"].lower())
    for index, row in enumerate(ordered, 1):
        row["index"] = index
        labels = set(s["label"] for s in row["sources"])
        row["label"] = next(iter(labels)) if len(labels) == 1 else "conflict"
        row["groupId"] = find(row["id"])
        # A serving-only collection is not an evaluation dataset. Keep it
        # separate so none of its exposed images can claim held-out status.
        row["split"] = "reference" if reference_library else split_for(row["groupId"])
        rights_cleared = all(s["rights"] in {"owned", "licensed"} for s in row["sources"])
        row["supervisedTrainingEligible"] = row["label"] == "liked" and rights_cleared
        row["preferenceTrainingEligible"] = row["label"] in {"liked", "disliked"} and rights_cleared
        # Compatibility with initial manifests: this legacy flag meant SFT.
        row["trainingEligible"] = row["supervisedTrainingEligible"]
    manifest.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in ordered), encoding="utf-8")
    write_json(output / "near-duplicates.json", pairs)
    write_json(output / "ingest-errors.json", failures)
    summary = {"sourceFiles": len(files), "uniqueImages": len(rows), "exactDuplicateFiles": len(encountered)-len(set(encountered)),
               "decodeFailures": len(failures), "nearDuplicatePairs": len(pairs),
               "labels": dict(Counter(r["label"] for r in ordered)), "splits": dict(Counter(r["split"] for r in ordered)),
               "trainingEligible": sum(r["trainingEligible"] for r in ordered),
               "preferenceTrainingEligible": sum(r["preferenceTrainingEligible"] for r in ordered),
               "minimumDimensions": [min(r["width"] for r in ordered), min(r["height"] for r in ordered)] if ordered else None}
    write_json(output / "summary.json", summary)
    print(json.dumps(summary))
    if failures:
        raise SystemExit("Ingestion recorded failures; inspect ingest-errors.json.")


def sheets(args):
    output = Path(args.output).resolve(strict=True)
    rows = [json.loads(line) for line in (output / "manifest.jsonl").read_text(encoding="utf-8").splitlines()]
    directory = output / "sheets"
    directory.mkdir(exist_ok=True)
    try:
        font = ImageFont.truetype("C:/Windows/Fonts/arial.ttf", 17)
    except OSError:
        font = ImageFont.load_default()
    for start in range(0, len(rows), 20):
        sheet = Image.new("RGB", (1400, 1860), "#e5e5e5")
        draw = ImageDraw.Draw(sheet)
        for n, row in enumerate(rows[start:start+20]):
            x, y = (n % 4)*350, (n//4)*372
            with Image.open(output / row["asset"]) as image:
                image.thumbnail((334, 340))
                sheet.paste(image, (x+(350-image.width)//2, y+5+(340-image.height)//2))
            draw.text((x+10, y+348), f'{row["index"]:03d}  {row["id"][:8]}  {row["width"]}x{row["height"]}', font=font, fill="#111111")
        sheet.save(directory / f"sheet-{start//20+1:02d}.jpg", quality=93)
    print(f"Wrote {(len(rows)+19)//20} contact sheets.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    load = commands.add_parser("ingest")
    load.add_argument("source")
    load.add_argument("--output", required=True)
    load.add_argument("--collection", required=True)
    load.add_argument("--label", choices=["liked", "disliked", "unrated"], required=True)
    load.add_argument("--rights", choices=["reference-only", "owned", "licensed"], default="reference-only")
    load.add_argument("--reference-library", action="store_true", help="Create a separate serving-only library, never a held-out training evaluation.")
    contact = commands.add_parser("sheets")
    contact.add_argument("--output", required=True)
    args = parser.parse_args()
    {"ingest": ingest, "sheets": sheets}[args.command](args)
