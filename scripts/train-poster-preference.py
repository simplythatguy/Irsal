"""Train an offline, streaming preference ranker from explicit likes/dislikes.

This learns a preference scorer, NOT Sunburst weights. No negative examples are
invented from unlabelled images, model scores, or unrelated prompt pairs.
Requires numpy and scikit-learn. Dataset fields are in evaluations.jsonl.
"""
import argparse
import hashlib
import json
import re
import time
import tracemalloc
from collections import Counter
from pathlib import Path

import numpy as np
from sklearn.feature_extraction import FeatureHasher
from sklearn.linear_model import SGDClassifier
from sklearn.metrics import balanced_accuracy_score, brier_score_loss, roc_auc_score

ENCODER_VERSION = "poster-attributes-v1"
FEATURE_COUNT = 4096


def read_rows(path):
    with path.open(encoding="utf-8") as source:
        for line in source:
            row = json.loads(line)
            if row["label"] in {"liked", "disliked"}:
                yield row


def features(row):
    a = row["annotation"]
    values = {"family:" + a["family"]: 1., "density:" + a["textDensity"]: 1.}
    # Content topics, identities, title transcription and language are excluded
    # to reduce shortcuts such as learning "all Arabic posters are preferred".
    for name in ["composition", "typography", "imagery", "palette"]:
        words = re.findall(r"[a-z]{3,}", a[name].lower())
        for word, count in Counter(words).items():
            values[name + ":" + word] = min(count, 3) / max(1, len(words)) ** .5
    for name, value in a["scores"].items():
        values["craft:" + name] = (value - 3) / 2
    return values


def batches(rows, size=512):
    batch = []
    for row in rows:
        batch.append(row)
        if len(batch) == size:
            yield batch
            batch = []
    if batch:
        yield batch


def metrics(model, encoder, rows):
    actual, probabilities = [], []
    for batch in batches(rows):
        x = encoder.transform(features(row) for row in batch)
        actual.extend(int(row["label"] == "liked") for row in batch)
        probabilities.extend(model.predict_proba(x)[:, 1].tolist())
    y, p = np.array(actual), np.array(probabilities)
    return {"n": len(actual), "labels": {str(k): v for k, v in Counter(actual).items()},
            "balancedAccuracy": float(balanced_accuracy_score(y, p >= .5)),
            "rocAuc": float(roc_auc_score(y, p)), "brier": float(brier_score_loss(y, p))}


def baselines(rows):
    actual, craft = [], []
    for row in rows:
        actual.append(int(row["label"] == "liked"))
        craft.append(np.mean(list(row["annotation"]["scores"].values())))
    return {"chanceBalancedAccuracy": .5,
            "craftThresholdBalancedAccuracy": float(balanced_accuracy_score(actual, np.array(craft) >= 3.5)),
            "craftRocAuc": float(roc_auc_score(actual, craft))}


def train(args):
    started = time.perf_counter()
    tracemalloc.start()
    source, out = Path(args.input).resolve(strict=True), Path(args.output).resolve()
    if any((out/name).exists() for name in ['preference-model.json', 'training-report.json', 'preference-scores.jsonl']):
        raise ValueError('Use a fresh training output directory; model artifacts are immutable.')
    counts, groups, identities, digest = Counter(), {}, set(), hashlib.sha256()
    with source.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    for row in read_rows(source):
        if row['id'] in identities:
            raise ValueError('Repeated image identity in training input; reconcile duplicate judgments before training.')
        identities.add(row['id'])
        if row["split"] not in {"train", "validation", "test"}:
            raise ValueError("Every record must have a frozen split.")
        group = row["groupId"]
        if group in groups and groups[group] != row["split"]:
            raise ValueError("Duplicate-group leakage across splits.")
        groups[group] = row["split"]
        counts[(row["split"], row["label"])] += 1
    for split in ["train", "validation", "test"]:
        minimum = 20 if split == "train" else 5
        for label in ["liked", "disliked"]:
            if counts[(split, label)] < minimum:
                raise ValueError(f"Need at least {minimum} explicit {label} records in {split}; found {counts[(split, label)]}. No model was trained.")
    encoder = FeatureHasher(n_features=FEATURE_COUNT, input_type="dict", alternate_sign=True)
    total = sum(counts[("train", label)] for label in ["liked", "disliked"])
    weights = {label: total / (2 * counts[("train", label)]) for label in ["liked", "disliked"]}
    best, best_validation, best_alpha = None, None, None
    trials = []
    for alpha in [.0001, .001, .01]:
        trial_started = time.perf_counter()
        model = SGDClassifier(loss="log_loss", penalty="l2", alpha=alpha, random_state=42, average=True)
        rng = np.random.default_rng(42)
        for _ in range(args.epochs):
            for batch in batches(row for row in read_rows(source) if row["split"] == "train"):
                rng.shuffle(batch)
                model.partial_fit(encoder.transform(features(row) for row in batch),
                                  np.array([int(row["label"] == "liked") for row in batch]),
                                  classes=np.array([0, 1]), sample_weight=np.array([weights[row["label"]] for row in batch]))
        validation = metrics(model, encoder, (row for row in read_rows(source) if row["split"] == "validation"))
        trials.append({"alpha": alpha, "validation": validation, "seconds": time.perf_counter() - trial_started})
        if best_validation is None or validation["balancedAccuracy"] > best_validation["balancedAccuracy"]:
            best, best_validation, best_alpha = model, validation, alpha
    # The test partition is consulted only after hyperparameter selection.
    test = metrics(best, encoder, (row for row in read_rows(source) if row["split"] == "test"))
    baseline = baselines(row for row in read_rows(source) if row["split"] == "test")
    slices = {}
    test_families = set(row["annotation"]["family"] for row in read_rows(source) if row["split"] == "test")
    for family in test_families:
        selected = [row for row in read_rows(source) if row["split"] == "test" and row["annotation"]["family"] == family]
        if len(set(row["label"] for row in selected)) == 2:
            slices[family] = metrics(best, encoder, selected)
        else:
            slices[family] = {"n": len(selected), "status": "insufficient label coverage"}
    # Small fixtures may test mechanics, but cannot qualify a personal model.
    sufficient_test = min(counts[("test", label)] for label in ["liked", "disliked"]) >= 50
    out.mkdir(parents=True, exist_ok=True)
    dataset_hash = digest.hexdigest()
    report = {"kind": "attribute-preference-ranker", "encoderVersion": ENCODER_VERSION,
              "datasetHash": dataset_hash, "alpha": best_alpha, "epochs": args.epochs,
              "validation": best_validation, "test": test,
              "baselines": baseline, "testSlices": slices, "trials": trials,
              "metricGatePassed": sufficient_test and best_validation["balancedAccuracy"] >= .65 and test["balancedAccuracy"] >= .65 and test["balancedAccuracy"] >= baseline["craftThresholdBalancedAccuracy"] + .05,
              "efficiency": {"trainingSeconds": time.perf_counter() - started,
                             "trainingExamples": total, "batchSize": 512,
                             "passesPerTrial": args.epochs, "trialCount": len(trials),
                             "peakPythonAllocatedBytes": tracemalloc.get_traced_memory()[1]},
              "limitations": ["Model-labelled craft features are proxies, not human taste truth.",
                              "Python allocation measurement is not total process/GPU memory; no large-dataset throughput claim is implied.",
                              "Promotion requires >=50 liked and >=50 disliked held-out examples, and improvement over a simple craft threshold.",
                              "Independent human review and content-balanced slices are required before product promotion.",
                              "This does not fine-tune the image generator."]}
    model = {"encoderVersion": ENCODER_VERSION, "features": FEATURE_COUNT, "datasetHash": dataset_hash,
             "coefficients": best.coef_[0].tolist(), "intercept": float(best.intercept_[0])}
    (out / "preference-model.json").write_text(json.dumps(model), encoding="utf-8")
    (out / "training-report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    with (out / "preference-scores.jsonl").open("w", encoding="utf-8") as scores:
        for batch in batches(read_rows(source)):
            p = best.predict_proba(encoder.transform(features(row) for row in batch))[:, 1]
            for row, probability in zip(batch, p):
                scores.write(json.dumps({"id": row["id"], "preference": float(probability), "datasetHash": dataset_hash}) + "\n")
    print(json.dumps(report))


def export(args):
    source, out = Path(args.input).resolve(strict=True), Path(args.output).resolve()
    out.mkdir(parents=True, exist_ok=True)
    count, excluded = Counter(), Counter()
    with (out / "sft.jsonl").open("w", encoding="utf-8") as sft, (out / "binary-preferences.jsonl").open("w", encoding="utf-8") as binary:
        for row in read_rows(source):
            if not all(s["rights"] in {"owned", "licensed"} for s in row["sources"]):
                excluded["rights-unconfirmed"] += 1
                continue
            if row["annotation"]["isMockup"] or row["annotation"]["hasWatermark"]:
                excluded["mockup-or-watermark"] += 1
                continue
            # Original file paths and a content hash retain lineage. Training
            # adapters should reverify hash/rights and package immutable shards.
            example = {"id": row["id"], "image": row["sources"][0]["path"], "split": row["split"],
                       "groupId": row["groupId"], "caption": row["annotation"]["description"],
                       "label": row["label"], "labelSource": "human-folder",
                       "captionSource": "model-annotation", "prompt": None}
            binary.write(json.dumps(example, ensure_ascii=False) + "\n")
            count["binary"] += 1
            if row["split"] == "train" and row["label"] == "liked":
                sft.write(json.dumps(example, ensure_ascii=False) + "\n")
                count["sft"] += 1
    # A corpus of unrelated likes/dislikes is NOT a same-prompt DPO dataset.
    report = {"exported": dict(count), "excluded": dict(excluded), "dpoPairs": 0,
              "dpoRequirement": "Collect explicit chosen/rejected comparisons generated for the same exact prompt; never fabricate Cartesian pairs.",
              "ktoRequirement": "Binary labels are usable for a classifier; generator KTO additionally needs a verified conditioning prompt. Null prompts require annotation and review."}
    (out / "export-report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    for name in ["train", "export"]:
        sub = commands.add_parser(name)
        sub.add_argument("--input", required=True)
        sub.add_argument("--output", required=True)
        if name == "train":
            sub.add_argument("--epochs", type=int, default=5, choices=range(1, 21))
    args = parser.parse_args()
    {"train": train, "export": export}[args.command](args)
