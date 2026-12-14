"""Export only aggregated results and final-test fixtures for the research UI."""
import json
import math
import sys
from pathlib import Path

source, target = map(Path, sys.argv[1:3])
summary = json.loads((source / 'metrics.json').read_text(encoding='utf-8'))
records = json.loads((source / 'forecasts.json').read_text(encoding='utf-8'))
variants = ['V1', 'V2-A', 'V2-B', 'V2-B-H', 'V2-C', 'V2-D']
models = summary['splits']['final_test']['models']
out = {'finalCount': summary['splits']['final_test']['n'],
       'metrics': {v: {'brier': models[v]['brier_1x2'], 'logLoss': models[v]['log_loss_1x2'],
                       'rps': models[v]['rps'], 'brier1x': models[v]['1X']['brier'],
                       'brier2x': models[v]['2X']['brier']} for v in variants},
       'bands': {v: summary['bands'][v] for v in variants},
       'matches': [{'date': r['date'], 'league': r['league'], 'home': r['home'], 'away': r['away'],
                    'homeRating': r['home_rating'], 'awayRating': r['away_rating'],
                    'homeGames': r['home_games'], 'awayGames': r['away_games'],
                    'probabilities': {v: r[v] for v in variants}}
                   for r in records if r['date'] > '2026-12-04']}
history = {}
for r in records:
    for side in ('home', 'away'):
        key = r['league'] + '|' + r[side]
        history.setdefault(key, []).append({'date': r['date'], 'rating': r[side + '_rating']})
out['ratingHistory'] = {key: values[-15:] for key, values in history.items()}


def finite(x):
    if isinstance(x, float) and not math.isfinite(x): return None
    if isinstance(x, dict): return {k: finite(v) for k,v in x.items()}
    if isinstance(x, list): return [finite(v) for v in x]
    return x


target.parent.mkdir(parents=True, exist_ok=True)
target.write_text(json.dumps(finite(out), ensure_ascii=False, indent=2, allow_nan=False) + '\n', encoding='utf-8')
