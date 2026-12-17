"""Reconstruct historical ScoreLab probabilities and describe similar games.

Data: public football-data.co.uk CSV copies, not a direct export of fd_match.
The engine constants were developed through December 2026: all earlier results
are conditional retrospective analyses, NOT genuine historical predictions or
an independently validated model. Publication times are unknown. This script
does not touch production services, models, financial logic or database.

Usage: python scripts/research/pattern_backtest.py CSV_DIR OUTPUT_DIR
"""
from __future__ import annotations

import csv
import json
import math
import sys
from bisect import bisect_left
from datetime import date, timedelta
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / 'backend'), str(ROOT / 'scripts')]
import audit_1x2 as audit
import model
from research.pattern_intelligence import MARKETS, Observation, PatternIndex


def forecast(data, key):
    """Approximate production central probabilities using deterministic draws."""
    data.shrinkage_matches = 6.0
    lh, la = model.estimate_lambdas(data)
    ctx = model.get_league_context(data)
    n = (model.effective_sample(data.jogos_casa, data.jogos_casa_rec) +
         model.effective_sample(data.jogos_fora, data.jogos_fora_rec))/2
    rng = np.random.default_rng(audit.stable_seed(key))
    ph = np.clip(rng.normal(lh, model.clamp(.28/math.sqrt(n), .03, .16), 128), .05, 4.5)
    pa = np.clip(rng.normal(la, model.clamp(.30/math.sqrt(n), .03, .16), 128), .05, 4.0)
    matrices = model._score_matrices_vector(ph, pa, ctx.rho)
    values = model._apply_goal_pressure_vector(model._market_probs_vector(matrices), ph, pa, data)
    means = {k: (float(np.mean(v)),)*3 for k,v in values.items()}
    calibrated = model.calibrate_distributions(means)
    return lh, la, {k: calibrated[k][0] for k in MARKETS}


def reconstruct(folder, output):
    output.parent.mkdir(parents=True, exist_ok=True)
    files = sorted(folder.glob('*.csv'))
    count = 0
    with output.open('w', encoding='utf-8', newline='') as dest:
        for path in files:
            parts = path.stem.split('-')
            if len(parts) != 2 or parts[1] not in audit.LEAGUES:
                continue
            with path.open(encoding='latin-1', newline='') as f:
                rows = [r for r in csv.DictReader(f) if r.get('FTR') in ('H','D','A')
                        and audit.date_of(r.get('Date')) and audit.number(r.get('FTHG')) is not None
                        and audit.number(r.get('FTAG')) is not None]
            rows.sort(key=lambda r: audit.date_of(r['Date']))
            days = [audit.date_of(r['Date']) for r in rows]
            written = 0
            for game, day in zip(rows, days):
                prior = rows[:bisect_left(days, day - timedelta(days=1))]
                data = audit.build_input(prior, game)
                if data is None:
                    continue
                key = path.stem + game['Date'] + game['HomeTeam'] + game['AwayTeam']
                lh, la, probs = forecast(data, key)
                gh, ga = int(game['FTHG']), int(game['FTAG'])
                row = {'date': day.isoformat(), 'season': parts[0], 'league': audit.LEAGUES[parts[1]],
                       'home': game['HomeTeam'], 'away': game['AwayTeam'],
                       'home_sample': data.jogos_casa, 'away_sample': data.jogos_fora,
                       'lambda_home': lh, 'lambda_away': la, 'probabilities': probs,
                       'outcomes': {'1X': gh >= ga, '2X': gh <= ga, 'Ambas Marcam': gh > 0 and ga > 0,
                                    'Mais de 2.5 Golos': gh + ga > 2},
                       'result': [gh, ga], 'kind': 'retrospective_reconstruction'}
                dest.write(json.dumps(row, ensure_ascii=False, allow_nan=False)+'\n')
                count += 1; written += 1
            print(path.name, 'reconstructed', written, flush=True)
    return count


def load_records(path):
    with path.open(encoding='utf-8') as f:
        return [json.loads(line) for line in f]


def to_observation(r):
    return Observation(date.fromisoformat(r['date']), r['league'], r['probabilities'],
                       r['outcomes'], r['lambda_home'] + r['lambda_away'])


def evaluate(records, start, end):
    """Freeze index before each period, with no results from this period."""
    cutoff = date.fromisoformat(start)
    index = PatternIndex((to_observation(r) for r in records), cutoff)
    targets = [r for r in records if start <= r['date'] < end]
    summaries = {}
    for market in MARKETS:
        hits = []; reference = []; own = []; support = []; examples = []
        for r in targets:
            p = r['probabilities'][market]
            match = index.match(match_day=date.fromisoformat(r['date']), league=r['league'], market=market,
                                probability=p, total_lambda=r['lambda_home']+r['lambda_away'])
            if match is None:
                continue
            hit = int(r['outcomes'][market])
            hits.append(hit); own.append(p); reference.append(match['observed_frequency']); support.append(match['n'])
            if len(examples) < 3:
                examples.append({'date':r['date'], 'home':r['home'], 'away':r['away'],
                                 'model_probability':p, 'observed':bool(hit), 'pattern':match})
        if not hits:
            summaries[market] = {'matched':0, 'target_matches':len(targets)}
            continue
        y = np.array(hits); p = np.array(own); q = np.array(reference)
        summaries[market] = {'target_matches':len(targets), 'matched':len(hits),
            'coverage':len(hits)/len(targets), 'median_similar_matches':float(np.median(support)),
            'similar_matches_min':int(min(support)), 'similar_matches_max':int(max(support)),
            'model_brier':float(np.mean((p-y)**2)),
            'naive_pattern_frequency_brier':float(np.mean((q-y)**2)),
            'note':'Pattern frequency is an illustrative, unshrunk diagnostic, not an enabled probability correction.',
            'examples':examples}
    return {'start':start,'end_exclusive':end,'history_matches':index.included_matches,
            'target_matches':len(targets),'markets':summaries}


def main(folder, out):
    out.mkdir(parents=True, exist_ok=True)
    raw = out/'reconstrucoes.jsonl'
    count = reconstruct(folder, raw)
    records = load_records(raw)
    report = {'sources':'Public CSV mirror; not verified identical to the ScoreLab database.',
              'reconstructed':count, 'simulations_per_match':128,
              'integrity':'Fixture and preceding day excluded. Data availability times unverified. Engine coefficients fitted through 2026; retrospective periods are not independently validated.',
              'classification':'experimental only; zero validated patterns; no production forecasts or betting recommendations',
              'periods':{'validation_2024_25':evaluate(records,'2024-07-01','2025-07-01'),
                         'test_2025_26':evaluate(records,'2025-07-01','2026-07-01'),
                         'post_cutoff_2026':evaluate(records,'2026-12-05','2027-01-01')}}
    (out/'resultados.json').write_text(json.dumps(report,indent=2,ensure_ascii=False,allow_nan=False),encoding='utf-8')
    print('Reconstructed:', count, flush=True)


if __name__ == '__main__':
    main(Path(sys.argv[1]), Path(sys.argv[2]))
