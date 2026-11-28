"""Summarize saved benchmark evidence; never infer visual acceptance from model approval."""
import argparse
import json
import statistics
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]


def summarize(round_name, dataset_name):
    folder = ROOT / 'work' / 'benchmark' / ('round-' + round_name)
    dataset = json.loads((ROOT / 'docs' / dataset_name).read_text(encoding='utf-8'))
    records = []
    for case in dataset['cases']:
        case_folder = folder / case['id']
        evaluation = case_folder / 'evaluation.json'
        if not evaluation.exists():
            continue
        record = json.loads(evaluation.read_text(encoding='utf-8'))
        records.append({'id': case['id'], 'category': case['category'], **record})
    stages = sorted({stage for r in records for stage in r.get('timings', {})})
    timing = {}
    for stage in stages:
        values = sorted(r['timings'][stage] for r in records if stage in r.get('timings', {}))
        timing[stage] = {'n': len(values), 'median': statistics.median(values),
                         'min': min(values), 'max': max(values),
                         'mean': round(statistics.mean(values), 1)}
    summary = {'round': round_name, 'evaluated': len(records), 'expected': len(dataset['cases']), 'dataset': dataset_name,
               'model_statuses': {status: sum(r.get('status') == status for r in records)
                                  for status in sorted({r.get('status', 'unknown') for r in records})},
               'agent_accepted': sum(r.get('agent_review', {}).get('verdict') == 'accept' for r in records),
               'timings_ms': timing,
               'note': 'Master-only timings. Resumed browser runs are flagged in evaluations; not uninterrupted end-to-end measurements.'}
    folder.mkdir(parents=True, exist_ok=True)
    (folder / 'summary.json').write_text(json.dumps(summary, indent=2), encoding='utf-8')
    for category in sorted({r['category'] for r in records}):
        group = [r for r in records if r['category'] == category]
        sheet = Image.new('RGB', (5 * 330, ((len(group) + 4) // 5) * 460), '#e9e6e0')
        draw = ImageDraw.Draw(sheet)
        font = ImageFont.truetype('C:/Windows/Fonts/arial.ttf', 14)
        for index, record in enumerate(group):
            x, y = (index % 5) * 330, (index // 5) * 460
            case_folder = folder / record['id']
            target = case_folder / 'final.jpg'
            if not target.exists():
                target = case_folder / ('candidate-' + str(record.get('choice', {}).get('index', 0)) + '.jpg')
            if target.exists():
                poster = Image.open(target).convert('RGB')
                poster.thumbnail((310, 400))
                sheet.paste(poster, (x + 10, y + 8))
            draw.text((x + 10, y + 414), record['id'], fill='#151515', font=font)
            draw.text((x + 10, y + 436), record.get('status', 'unknown'), fill='#803000', font=font)
        sheet.save(folder / (category + '-contact-sheet.jpg'), quality=94)
    print(json.dumps(summary, indent=2))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('round')
    parser.add_argument('--dataset', default='poster-benchmark-60.json')
    args = parser.parse_args()
    summarize(args.round, args.dataset)
