"""Measure scorer compute throughput, explicitly without measuring taste quality.

Uses real visual feature shapes with synthetic binary targets. Repeated source
examples are intentional for this compute test; these records are NEVER exported
as training labels, evaluation evidence, or a serving model.
"""
import argparse
import ctypes
import hashlib
import json
import os
import platform
import time
import tracemalloc
from pathlib import Path
import importlib.util

import numpy as np
from sklearn.feature_extraction import FeatureHasher
from sklearn.linear_model import SGDClassifier

spec = importlib.util.spec_from_file_location('preference', Path(__file__).with_name('train-poster-preference.py'))
preference = importlib.util.module_from_spec(spec)
spec.loader.exec_module(preference)


def peak_rss():
    if os.name == 'nt':
        class Counters(ctypes.Structure):
            _fields_ = [('cb', ctypes.c_ulong), ('PageFaultCount', ctypes.c_ulong)] + [(name, ctypes.c_size_t) for name in ['PeakWorkingSetSize', 'WorkingSetSize', 'QuotaPeakPagedPoolUsage', 'QuotaPagedPoolUsage', 'QuotaPeakNonPagedPoolUsage', 'QuotaNonPagedPoolUsage', 'PagefileUsage', 'PeakPagefileUsage']]
        counters = Counters()
        counters.cb = ctypes.sizeof(counters)
        ctypes.windll.kernel32.GetCurrentProcess.restype = ctypes.c_void_p
        process = ctypes.windll.kernel32.GetCurrentProcess()
        get_memory = ctypes.windll.psapi.GetProcessMemoryInfo
        get_memory.argtypes = [ctypes.c_void_p, ctypes.POINTER(Counters), ctypes.c_ulong]
        get_memory.restype = ctypes.c_bool
        if get_memory(process, ctypes.byref(counters), counters.cb):
            return counters.PeakWorkingSetSize
        return None
    import resource
    amount = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    return amount if platform.system() == 'Darwin' else amount * 1024


def run(args):
    source = Path(args.input).resolve(strict=True)
    templates = [preference.features(json.loads(line)) for line in source.read_text(encoding='utf-8').splitlines()]
    if not templates:
        raise ValueError('Provide evaluated examples for representative feature shapes.')
    encoder = FeatureHasher(n_features=4096, input_type='dict')
    trials = []
    for count in args.sizes:
        model = SGDClassifier(loss='log_loss', average=True, random_state=42)
        rng = np.random.default_rng(42)
        tracemalloc.start()
        started = time.perf_counter()
        for start in range(0, count, 512):
            n = min(512, count - start)
            x = encoder.transform(templates[(start+i) % len(templates)] for i in range(n))
            targets = rng.integers(0, 2, n)
            model.partial_fit(x, targets, classes=np.array([0, 1]))
        seconds = time.perf_counter() - started
        trials.append({'examples': count, 'passes': 1, 'batchSize': 512,
                       'featureEncodeAndFitSeconds': seconds, 'examplesPerSecond': count / seconds,
                       'peakPythonAllocatedBytes': tracemalloc.get_traced_memory()[1],
                       'processPeakWorkingSetBytes': peak_rss()})
        tracemalloc.stop()
    report = {'benchmarkType': 'synthetic-compute-only', 'humanTasteQualityMeasured': False,
              'modelExported': False, 'templates': len(templates), 'encoderVersion': preference.ENCODER_VERSION,
              'sourceHash': hashlib.sha256(source.read_bytes()).hexdigest(),
              'platform': platform.platform(), 'python': platform.python_version(), 'trials': trials,
              'limitations': ['Synthetic labels and repeated feature shapes measure compute, not generalization.',
                              'Excludes ingestion, annotation, image embeddings, validation, hyperparameter search and provider generation.',
                              'Process peak includes imports and earlier trials; do not interpret it as incremental model memory.']}
    Path(args.output).write_text(json.dumps(report, indent=2), encoding='utf-8')
    print(json.dumps(report))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--input', required=True)
    parser.add_argument('--output', required=True)
    parser.add_argument('--sizes', type=int, nargs='+', default=[1000, 10000, 100000])
    args = parser.parse_args()
    if any(count < 1 or count > 1000000 for count in args.sizes):
        parser.error('Size must be 1–1,000,000.')
    run(args)
