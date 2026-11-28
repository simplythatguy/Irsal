"""Fetch a frozen sample of published professional poster preferences.

This is an external judge-calibration set, NOT the collector's dislikes or
training data. Only selected images are extracted; archive paths are never used
as filesystem destinations. The upstream image archive is approximately 870 MB.
"""
import argparse
import hashlib
import json
import tarfile
import urllib.request
from pathlib import Path


def fetch_json(url):
    with urllib.request.urlopen(url, timeout=60) as response:
        return json.load(response)


def run(args):
    out = Path(args.output).resolve()
    out.mkdir(parents=True, exist_ok=True)
    metadata = fetch_json('https://api.github.com/repos/MeiGen-AI/PosterReward/commits/main')
    commit = metadata['sha']
    records = fetch_json(f'https://raw.githubusercontent.com/MeiGen-AI/PosterReward/{commit}/poster_reward_bench/PRB_advanced_relative.json')
    revision = fetch_json('https://huggingface.co/api/models/MeiGen-AI/PosterReward_v1')['sha']
    selected = sorted(enumerate(records), key=lambda pair: hashlib.sha256(f'irsal-calibration-v1:{pair[0]}'.encode()).hexdigest())[:args.limit]
    pairs, needed = [], {}
    for index, record in selected:
        entry = {'id': f'prb-{index:04d}', 'brief': record['messages'][0]['content']}
        if entry['brief'] != record['rejected_messages'][0]['content']:
            raise ValueError('Mismatched pair conditioning.')
        for role, field in [('chosen', 'images'), ('rejected', 'rejected_images')]:
            name = Path(record[field][0]).name
            destination = entry['id']+'-'+role+'.jpg'
            entry[role] = destination
            if not (out/destination).exists():
                needed[name] = destination
        pairs.append(entry)
    manifest = {'dataset': 'PosterRewardBench-Advanced', 'labelSource': 'published-professional-consensus',
                'collectorPreference': False, 'forTraining': False, 'githubCommit': commit,
                'huggingfaceRevision': revision, 'selection': 'sha256(irsal-calibration-v1:index), ascending',
                'totalPairs': len(records), 'pairs': pairs}
    previous = out/'manifest.json'
    if previous.exists() and json.loads(previous.read_text(encoding='utf-8')) != manifest:
        raise ValueError('This directory contains a different frozen sample.')
    previous.write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding='utf-8')
    print(f'Calibration pairs: {len(pairs)}; images remaining: {len(needed)}', flush=True)
    if needed:
        url = f'https://huggingface.co/MeiGen-AI/PosterReward_v1/resolve/{revision}/PRB_advanced_images.tar.gz'
        with urllib.request.urlopen(url, timeout=60) as response, tarfile.open(fileobj=response, mode='r|gz') as archive:
            for member in archive:
                name = Path(member.name).name
                if name not in needed:
                    continue
                if not member.isfile() or member.size > 10_000_000:
                    raise ValueError('Unexpected calibration archive member.')
                payload = archive.extractfile(member).read()
                if not payload.startswith(b'\xff\xd8\xff'):
                    raise ValueError('Expected JPEG image.')
                (out/needed.pop(name)).write_bytes(payload)
                print(f'Images remaining: {len(needed)}', flush=True)
                if not needed:
                    break
    if needed:
        raise ValueError('Selected images were missing from the archive.')
    hashes = {path.name: hashlib.sha256(path.read_bytes()).hexdigest() for path in out.glob('*.jpg')}
    (out/'image-hashes.json').write_text(json.dumps(hashes, indent=2), encoding='utf-8')
    print('Frozen calibration sample complete.', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', required=True)
    parser.add_argument('--limit', type=int, default=30)
    args = parser.parse_args()
    if args.limit < 1 or args.limit > 100:
        parser.error('Limit must be 1–100.')
    run(args)
