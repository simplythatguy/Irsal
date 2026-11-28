"""Isolated synthetic fixtures verify data/training mechanics, never visual quality."""
import importlib.util
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]


def module(name, path):
    spec = importlib.util.spec_from_file_location(name, ROOT / path)
    value = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(value)
    return value


dataset = module('dataset', 'scripts/poster-dataset.py')
trainer = module('trainer', 'scripts/train-poster-preference.py')


def fixture_rows():
    for split, count in [('train', 40), ('validation', 10), ('test', 10)]:
        for label in ['liked', 'disliked']:
            for index in range(count):
                identity = f'{split}-{label}-{index}'
                yield {'id': identity, 'groupId': identity, 'split': split, 'label': label,
                       'sources': [{'path': '/fixture-only/' + identity, 'rights': 'owned'}],
                       'annotation': {'family': 'illustrated', 'textDensity': 'moderate',
                                      'composition': 'flowing spacious playful' if label == 'liked' else 'cramped severe rigid',
                                      'typography': 'serif', 'imagery': 'drawing', 'palette': 'red blue',
                                      'scores': {'composition': 3, 'typography': 3},
                                      'isMockup': False, 'hasWatermark': False, 'description': 'Synthetic test fixture'}}


class PosterTrainingTests(unittest.TestCase):
    def test_exact_duplicate_conflicting_labels_preserve_lineage_and_split(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            liked, disliked, out = root/'liked', root/'disliked', root/'out'
            liked.mkdir(); disliked.mkdir()
            Image.new('RGB', (80, 100), 'orange').save(liked/'poster.png')
            (disliked/'same.png').write_bytes((liked/'poster.png').read_bytes())
            for source, label in [(liked, 'liked'), (disliked, 'disliked')]:
                dataset.ingest(SimpleNamespace(source=source, output=out, collection=label, label=label, rights='reference-only'))
            rows = [json.loads(line) for line in (out/'manifest.jsonl').read_text(encoding='utf-8').splitlines()]
            self.assertEqual(len(rows), 1)
            self.assertEqual(rows[0]['label'], 'conflict')
            self.assertEqual(len(rows[0]['sources']), 2)
            self.assertFalse(rows[0]['trainingEligible'])

    def test_training_learns_fixture_signal_without_claiming_release_quality(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            source = root/'fixtures.jsonl'
            source.write_text(''.join(json.dumps(row)+'\n' for row in fixture_rows()), encoding='utf-8')
            trainer.train(SimpleNamespace(input=source, output=root/'model', epochs=2))
            report = json.loads((root/'model/training-report.json').read_text(encoding='utf-8'))
            self.assertGreater(report['test']['balancedAccuracy'], .9)
            self.assertFalse(report['metricGatePassed'], 'A small synthetic fixture cannot authorize serving.')
            self.assertGreater(report['efficiency']['trainingSeconds'], 0)
            self.assertEqual(report['baselines']['chanceBalancedAccuracy'], .5)

    def test_dislikes_can_train_preferences_but_not_positive_supervision(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            source = root/'disliked'
            source.mkdir()
            Image.new('RGB', (80, 100), 'blue').save(source/'poster.png')
            dataset.ingest(SimpleNamespace(source=source, output=root/'out', collection='test-only', label='disliked', rights='owned'))
            row = json.loads((root/'out/manifest.jsonl').read_text(encoding='utf-8').strip())
            self.assertFalse(row['supervisedTrainingEligible'])
            self.assertTrue(row['preferenceTrainingEligible'])

    def test_repeated_identity_with_different_group_cannot_leak(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            source = root/'fixtures.jsonl'
            rows = list(fixture_rows())
            rows[-1]['id'] = rows[0]['id']
            source.write_text(''.join(json.dumps(row)+'\n' for row in rows), encoding='utf-8')
            with self.assertRaisesRegex(ValueError, 'Repeated image identity'):
                trainer.train(SimpleNamespace(input=source, output=root/'model', epochs=1))

    def test_all_likes_and_duplicate_split_leakage_cannot_train(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            source = root/'fixtures.jsonl'
            rows = list(fixture_rows())
            source.write_text(''.join(json.dumps(row)+'\n' for row in rows if row['label']=='liked'), encoding='utf-8')
            with self.assertRaisesRegex(ValueError, 'explicit disliked'):
                trainer.train(SimpleNamespace(input=source, output=root/'model', epochs=1))
            rows[-1]['groupId'] = rows[0]['groupId']
            source.write_text(''.join(json.dumps(row)+'\n' for row in rows), encoding='utf-8')
            with self.assertRaisesRegex(ValueError, 'leakage'):
                trainer.train(SimpleNamespace(input=source, output=root/'model', epochs=1))

    def test_training_exports_exclude_unknown_rights_and_never_invent_dpo_pairs(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            rows = list(fixture_rows())[:2]
            rows[1]['sources'][0]['rights'] = 'reference-only'
            source = root/'fixtures.jsonl'
            source.write_text(''.join(json.dumps(row)+'\n' for row in rows), encoding='utf-8')
            trainer.export(SimpleNamespace(input=source, output=root/'export'))
            report = json.loads((root/'export/export-report.json').read_text(encoding='utf-8'))
            self.assertEqual(report['exported']['sft'], 1)
            self.assertEqual(report['excluded']['rights-unconfirmed'], 1)
            self.assertEqual(report['dpoPairs'], 0)


if __name__ == '__main__':
    unittest.main()
