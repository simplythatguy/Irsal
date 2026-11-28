"""Offline RapidOCR/LaMa evaluation; never reads or writes the studio database.

Detection emits masks and source hashes. Inpainting consumes those masks plus
optional automatically generated regions.json files. Outputs stay unapproved.
LaMa weights and Python packages are external; see docs/MASKED-CLEANUP.md.
"""

import argparse
import hashlib
import json
import re
import time
from pathlib import Path


def record(path, value):
    path.write_text(json.dumps(value, indent=2), encoding="utf-8")


def checked_cases(root):
    cases = json.loads((root / "manifest.json").read_text(encoding="utf-8"))["cases"]
    ids = [case["id"] for case in cases]
    if len(ids) != len(set(ids)) or any(not re.fullmatch(r"[a-z0-9-]{1,80}", key) for key in ids):
        raise ValueError("Use unique short lowercase case IDs")
    return cases


def detect(args):
    import cv2
    import numpy as np
    import rapidocr
    from rapidocr.ch_ppocr_det import TextDetector
    from rapidocr.utils.parse_parameters import ParseParams

    cfg = ParseParams.load(Path(rapidocr.__file__).parent / "config.yaml")
    cfg.Det.engine_cfg = cfg.EngineConfig.onnxruntime
    cfg.Det.engine_cfg.intra_op_num_threads = 4
    cfg.Det.engine_cfg.inter_op_num_threads = 1
    cfg.Det.model_root_dir = str(args.models.resolve())
    cfg.Det.limit_side_len = 960
    started = time.perf_counter()
    detector = TextDetector(cfg.Det)
    initialization = round((time.perf_counter() - started) * 1000)
    for case in checked_cases(args.root):
        folder = args.root / case["id"]
        folder.mkdir(exist_ok=True)
        if (folder / "detection.json").exists():
            raise ValueError("Use a fresh evaluation folder; do not overwrite earlier attempts")
        source = Path(case["source"])
        image = cv2.imread(str(source))
        if image is None or image.shape[0] * image.shape[1] > 9_000_000:
            raise ValueError("Use an image of at most 9 MP")
        cv2.imwrite(str(folder / "source.png"), image)
        started = time.perf_counter()
        result = detector(image)
        detection_ms = round((time.perf_counter() - started) * 1000)
        boxes = result.boxes if result.boxes is not None else []
        mask = np.zeros(image.shape[:2], np.uint8)
        for box in boxes:
            cv2.fillPoly(mask, [np.rint(box).astype(np.int32)], 255)
        mask = cv2.dilate(mask, np.ones((7, 7), np.uint8))
        cv2.imwrite(str(folder / "ocr-mask.png"), mask)
        overlay = image.copy()
        overlay[mask > 0] = (overlay[mask > 0] * 0.45 + np.array([50, 50, 255]) * 0.55).astype(np.uint8)
        cv2.imwrite(str(folder / "ocr-overlay.jpg"), overlay)
        started = time.perf_counter()
        erased = cv2.inpaint(image, mask, 3, cv2.INPAINT_TELEA)
        inpaint_ms = round((time.perf_counter() - started) * 1000)
        cv2.imwrite(str(folder / "telea-ocr.png"), erased)
        evidence = {
            "id": case["id"], "source": str(source),
            "source_sha256": hashlib.sha256(source.read_bytes()).hexdigest(),
            "dimensions": list(image.shape[:2][::-1]),
            "detector": "RapidOCR PP-OCRv6 small, CPU, 4 threads, side limit 960",
            "model_init_ms": initialization, "detection_ms": detection_ms,
            "telea_ms": inpaint_ms, "boxes": [box.tolist() for box in boxes],
            "mask_coverage": float(np.mean(mask > 0)), "approved": False,
        }
        record(folder / "detection.json", evidence)
        print(json.dumps({key: value for key, value in evidence.items() if key != "boxes"}), flush=True)


def inpaint(args):
    import cv2
    import numpy as np
    import torch

    weights = args.models / "big-lama.pt"
    digest = hashlib.md5(weights.read_bytes()).hexdigest()
    if digest != "e3aa4aaa15225a33ec84f9f4bc47e500":
        raise ValueError("Weights do not match the IOPaint Big-LaMa release checksum")
    device = args.device
    if device == "cuda" and not torch.cuda.is_available():
        raise ValueError("CUDA is unavailable; use --device cpu for a separately labeled CPU run")
    torch.set_num_threads(4)
    started = time.perf_counter()
    model = torch.jit.load(str(weights), map_location=device).eval()

    def sync():
        if device == "cuda":
            torch.cuda.synchronize()

    def paint(image, mask, longest):
        h, w = image.shape[:2]
        ratio = min(1, longest / max(h, w))
        ih, iw = round(h * ratio), round(w * ratio)
        scaled = cv2.resize(image, (iw, ih), interpolation=cv2.INTER_AREA) if ratio < 1 else image
        scaled_mask = cv2.resize(mask, (iw, ih), interpolation=cv2.INTER_NEAREST) if ratio < 1 else mask
        ph, pw = -ih % 8, -iw % 8
        scaled = cv2.copyMakeBorder(scaled, 0, ph, 0, pw, cv2.BORDER_REFLECT)
        scaled_mask = cv2.copyMakeBorder(scaled_mask, 0, ph, 0, pw, cv2.BORDER_CONSTANT, value=0)
        rgb = np.ascontiguousarray(scaled[:, :, ::-1].transpose(2, 0, 1)).astype(np.float32) / 255
        binary = np.ascontiguousarray(scaled_mask[None] > 0).astype(np.float32)
        with torch.inference_mode():
            prediction = model(torch.from_numpy(rgb[None]).to(device), torch.from_numpy(binary[None]).to(device))
        generated = np.clip(prediction[0].permute(1, 2, 0).cpu().numpy() * 255, 0, 255).astype(np.uint8)[:ih, :iw, ::-1]
        if ratio < 1:
            generated = cv2.resize(generated, (w, h), interpolation=cv2.INTER_CUBIC)
        # Exact compositing is essential: an inpainter is not entitled to change
        # the entire source. Lossless PNG retains this invariant after saving.
        output = image.copy()
        output[mask > 0] = generated[mask > 0]
        return output

    def flat_sections(image, mask):
        """Experimental routing by observed boundary color, never by case ID."""
        count, labels, stats, _ = cv2.connectedComponentsWithStats(mask)
        flat_mask = np.zeros(mask.shape, np.uint8)
        decisions = []
        for n in range(1, count):
            component = (labels == n).astype(np.uint8) * 255
            ring = (cv2.dilate(component, np.ones((11, 11), np.uint8)) > 0) & (mask == 0)
            samples = image[ring].astype(np.float32)
            deviation = float(np.percentile(np.max(np.abs(samples - np.median(samples, axis=0)), axis=1), 95)) if len(samples) else 256.0
            flat = len(samples) >= 32 and deviation <= 4
            if flat:
                flat_mask[labels == n] = 255
            decisions.append({"bounds": stats[n, :4].tolist(), "ring_pixels": len(samples), "color_deviation_95": deviation, "uses_classical_fill": bool(flat)})
        return flat_mask, decisions

    blank = np.zeros((512, 512, 3), np.uint8)
    warm_mask = np.zeros((512, 512), np.uint8)
    warm_mask[200:250, 200:250] = 255
    paint(blank, warm_mask, 512)
    sync()
    initialization = round((time.perf_counter() - started) * 1000)
    print(json.dumps({"device": device, "torch": torch.__version__, "initialization_and_warmup_ms": initialization}), flush=True)
    for case in checked_cases(args.root):
        folder = args.root / case["id"]
        image = cv2.imread(str(folder / "source.png"))
        mask = cv2.imread(str(folder / "ocr-mask.png"), cv2.IMREAD_GRAYSCALE)
        if image is None or mask is None or mask.shape != image.shape[:2]:
            raise ValueError("Run detection first and retain same-size source/mask pairs")
        h, w = mask.shape
        if h * w > 9_000_000:
            raise ValueError("Use an image of at most 9 MP")
        semantic = mask.copy()
        region_file = folder / "regions.json"
        regions = json.loads(region_file.read_text(encoding="utf-8"))["regions"] if region_file.exists() else []
        for box in regions:
            values = [box[key] for key in ["x", "y", "width", "height"]]
            if any(isinstance(value, bool) or not isinstance(value, (int, float)) or not 0 <= value <= 1000 for value in values):
                raise ValueError("Cleanup rectangles must use normalized 0-1000 coordinates")
            if not box["width"] or not box["height"] or box["x"] + box["width"] > 1000 or box["y"] + box["height"] > 1000:
                raise ValueError("Cleanup rectangles must stay inside the image")
            x, y = max(0, int(box["x"] * w / 1000) - 2), max(0, int(box["y"] * h / 1000) - 2)
            right = min(w, int((box["x"] + box["width"]) * w / 1000) + 3)
            bottom = min(h, int((box["y"] + box["height"]) * h / 1000) + 3)
            semantic[y:bottom, x:right] = 255
        if args.extra_padding:
            semantic = cv2.dilate(semantic, np.ones((args.extra_padding * 2 + 1,) * 2, np.uint8))
        mask_suffix = f"-pad{args.extra_padding}" if args.extra_padding else ""
        cv2.imwrite(str(folder / f"semantic-mask{mask_suffix}.png"), semantic)
        overlay = image.copy()
        overlay[semantic > 0] = (overlay[semantic > 0] * 0.45 + np.array([50, 50, 255]) * 0.55).astype(np.uint8)
        cv2.imwrite(str(folder / f"semantic-overlay{mask_suffix}.jpg"), overlay)
        measurements = []
        variants = [("semantic", semantic)] if args.extra_padding else [("ocr", mask), ("semantic", semantic)]
        for kind, current_mask in variants:
            for longest in args.long_edges:
                label = f"{kind}-{longest}" + (f"-pad{args.extra_padding}" if args.extra_padding else "")
                if args.blend == "poisson":
                    label += "-poisson"
                if args.flat_fill:
                    label += "-flat"
                output_path = folder / f"lama-{label}.png"
                if output_path.exists():
                    raise ValueError("Use a fresh method/resolution; preserve previous attempts")
                sync()
                started = time.perf_counter()
                try:
                    flat_mask = np.zeros(current_mask.shape, np.uint8)
                    decisions = []
                    flat_ms = 0
                    flat_result = image
                    if args.flat_fill:
                        flat_mask, decisions = flat_sections(image, current_mask)
                        if np.any(flat_mask):
                            flat_result = cv2.inpaint(image, flat_mask, 3, cv2.INPAINT_NS)
                        flat_ms = round((time.perf_counter() - started) * 1000)
                    needs_lama = bool(np.any((current_mask > 0) & (flat_mask == 0)))
                    inpaint_started = time.perf_counter()
                    result = paint(image, current_mask, longest) if needs_lama else flat_result.copy()
                    sync()
                    elapsed = round((time.perf_counter() - inpaint_started) * 1000)
                    blend_ms = 0
                    if args.blend == "poisson" and needs_lama:
                        blend_started = time.perf_counter()
                        x, y, bw, bh = cv2.boundingRect(current_mask)
                        # OpenCV mutates the supplied mask. Keep our original
                        # binary mask intact for final composition and evidence.
                        blended = cv2.seamlessClone(result, image, current_mask.copy(), (x + bw // 2, y + bh // 2), cv2.NORMAL_CLONE)
                        result = image.copy()
                        result[current_mask > 0] = blended[current_mask > 0]
                        blend_ms = round((time.perf_counter() - blend_started) * 1000)
                    result[flat_mask > 0] = flat_result[flat_mask > 0]
                    processing_ms = round((time.perf_counter() - started) * 1000)
                    cv2.imwrite(str(output_path), result)
                    decoded = cv2.imread(str(output_path))
                    outside_changed = int(np.count_nonzero(np.any(decoded != image, axis=2) & (current_mask == 0)))
                    if outside_changed:
                        raise ValueError("Saved output changed pixels outside its mask")
                    evidence = {"inpaint_ms": elapsed, "blend_ms": blend_ms, "flat_fill_ms": flat_ms, "processing_ms": processing_ms, "used_lama": needs_lama, "flat_regions": decisions, "outside_mask_changed_pixels": outside_changed, "output_sha256": hashlib.sha256(output_path.read_bytes()).hexdigest()}
                except Exception as error:
                    evidence = {"error": str(error), "failed_after_ms": round((time.perf_counter() - started) * 1000)}
                evidence.update({"id": case["id"], "method": label, "output_dimensions": [w, h], "internal_long_edge_limit": longest, "extra_mask_padding": args.extra_padding, "blend": args.blend, "mask_file": f"semantic-mask{mask_suffix}.png" if kind == "semantic" else "ocr-mask.png", "model_init_ms": initialization, "device": device, "approved": False})
                measurements.append(evidence)
                record(folder / f"lama-{label}.json", evidence)
                print(json.dumps(evidence), flush=True)
        record(folder / f"inpaint-results-{int(time.time())}.json", measurements)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("phase", choices=["detect", "inpaint"])
    parser.add_argument("--root", type=Path, required=True, help="Evidence directory containing manifest.json")
    parser.add_argument("--models", type=Path, required=True)
    parser.add_argument("--device", choices=["cuda", "cpu"], default="cpu")
    parser.add_argument("--long-edges", type=int, nargs="+", default=[512, 1024])
    parser.add_argument("--extra-padding", type=int, default=0, help="Explicit mask expansion for a separately recorded retry")
    parser.add_argument("--blend", choices=["none", "poisson"], default="none", help="Optional OpenCV blend, recorded as a separate candidate")
    parser.add_argument("--flat-fill", action="store_true", help="Experimental classical fill for components with nearly uniform surrounding color; still requires review")
    args = parser.parse_args()
    if any(value < 256 or value > 2304 for value in args.long_edges):
        parser.error("Use inference long edges between 256 and 2304")
    if not 0 <= args.extra_padding <= 20:
        parser.error("Use mask padding between 0 and 20 pixels")
    if args.phase == "inpaint" and args.device == "cuda" and max(args.long_edges) > 1152:
        parser.error("This local GPU probe is limited to 1152 pixels after a 2304-pixel driver failure; larger GPU runs need a separately validated environment")
    {"detect": detect, "inpaint": inpaint}[args.phase](args)


if __name__ == "__main__":
    main()
