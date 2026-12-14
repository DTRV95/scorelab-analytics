"""Offline fixed-hyperparameter comparison, not a historically deployable model.

Usage: python scripts/research/backtest_v2.py CSV_DIR DIAGNOSTICS_CSV OUTPUT_DIR
The V1 model constants were fitted in 2026; older predictions are conditional
retrospective diagnostics. All opponent Elo states and input rows exclude the
fixture day and preceding day. No production module or database is modified.
"""
from __future__ import annotations

import csv
import json
import math
import sys
from collections import defaultdict
from datetime import timedelta
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / 'backend'), str(ROOT / 'scripts')]
import model
import audit_1x2 as audit
from research.elo import LeagueElo, opponent_factor, available_before

audit.N = 128
VARIANTS = ('V1', 'V2-A', 'V2-B', 'V2-B-H', 'V2-C', 'V2-D', 'V2-C-w7', 'V2-C-w10', 'V2-C-w15', 'V2-C-w20')


def load_games(folder):
    games = []
    for path in sorted(folder.glob('*.csv')):
        parts = path.stem.split('-')
        if len(parts) != 2 or parts[0] not in ('2324', '2425', '2526', '2627') or parts[1] not in audit.LEAGUES:
            continue
        with path.open(encoding='latin-1', newline='') as f:
            for row in csv.DictReader(f):
                day = audit.date_of(row.get('Date'))
                if day and row.get('FTR') in ('H', 'D', 'A') and audit.number(row.get('FTHG')) is not None and audit.number(row.get('FTAG')) is not None:
                    games.append(dict(row=row, day=day, league=audit.LEAGUES[parts[1]], season=parts[0]))
    return sorted(games, key=lambda x: (x['day'], x['league'], x['row']['HomeTeam'], x['row']['AwayTeam']))


def day_update(league, items, opponent_history):
    """All ratings for a matchday are frozen before applying any result."""
    changes = defaultdict(float)
    appearances = defaultdict(int)
    for g in items:
        r = g['row']; h, a = r['HomeTeam'], r['AwayTeam']
        rh, ra = league.get(h), league.get(a)
        expected = 1 / (1 + 10 ** (-(rh + league.home_advantage - ra) / 400))
        actual = 1 if r['FTR'] == 'H' else 0 if r['FTR'] == 'A' else .5
        delta = league.k * (actual - expected)
        changes[h] += delta; changes[a] -= delta
        appearances[h] += 1; appearances[a] += 1
        opponent_history[(g['league'], g['season'], h, 'home')].append((g['day'], ra))
        opponent_history[(g['league'], g['season'], a, 'away')].append((g['day'], rh))
    for team, delta in changes.items():
        league.ratings[team] = league.get(team) + delta
        league.games[team] = league.games.get(team, 0) + appearances[team]


def simulate_adjusted(data, key, home_opp, away_opp, elo_difference, variant):
    d = SimpleNamespace(**vars(data))
    if variant in ('V2-B', 'V2-B-H', 'V2-C'):
        n = max(1, (model.effective_sample(d.jogos_casa, d.jogos_casa_rec) + model.effective_sample(d.jogos_fora, d.jogos_fora_rec)) / 2)
        d.shrinkage_matches = min(12.0, 6.0 * math.sqrt(10.0 / n))
    else:
        d.shrinkage_matches = 6.0
    if variant == 'V2-B-H':
        # Fixed, research-only partial pooling of league rates toward global
        # baselines; not a fitted hierarchical Bayesian model.
        league_weight = d.league_sample_matches / (d.league_sample_matches + 60)
        for attr, base in (('league_home_goals_avg', model.LEAGUE_HOME_GOALS_AVG), ('league_away_goals_avg', model.LEAGUE_AWAY_GOALS_AVG)):
            setattr(d, attr, league_weight * getattr(d, attr, base) + (1 - league_weight) * base)
    s = model.get_attack_defense_strengths(d); ctx = model.get_league_context(d)
    ha, hd, aa, ad = (s[k] for k in ('home_attack_strength', 'home_defense_weakness', 'away_attack_strength', 'away_defense_weakness'))
    if variant in ('V2-A', 'V2-C'):
        hf, af = opponent_factor(home_opp), opponent_factor(away_opp)
        ha *= hf; hd /= hf; aa *= af; ad /= af
    lh, la = ctx.home_goals_avg * ha * ad, ctx.away_goals_avg * aa * hd
    if variant == 'V2-D':
        factor = math.exp(.2 * math.tanh(elo_difference / 400))
        lh *= factor; la /= factor
    lh, la = model.shrink_towards_average_total(lh, la, ctx.home_goals_avg + ctx.away_goals_avg)
    lh, la = model.clamp(lh, .15, 3.8), model.clamp(la, .15, 3.4)
    sample = (model.effective_sample(d.jogos_casa, d.jogos_casa_rec) + model.effective_sample(d.jogos_fora, d.jogos_fora_rec)) / 2
    rng = np.random.default_rng(audit.stable_seed(key))
    ph = np.clip(rng.normal(lh, model.clamp(.28 / np.sqrt(sample), .03, .16), audit.N), .05, 4.5)
    pa = np.clip(rng.normal(la, model.clamp(.30 / np.sqrt(sample), .03, .16), audit.N), .05, 4.0)
    return audit.calibrate(audit.probs(ph, pa, ctx.rho))


def main(folder, diagnostics, output):
    output.mkdir(parents=True, exist_ok=True)
    games = load_games(folder)
    with diagnostics.open(encoding='utf-8', newline='') as f:
        targets = {(r['date'], r['league'], r['season'], r['home'], r['away']): r for r in csv.DictReader(f)}
    league_elos = defaultdict(LeagueElo)
    past = defaultdict(list); opponents = defaultdict(list)
    seen_days = sorted(set(g['day'] for g in games)); by_day = defaultdict(list)
    for g in games: by_day[g['day']].append(g)
    cursor = 0; records = []
    for day in seen_days:
        while cursor < len(seen_days) and available_before(seen_days[cursor], day):
            oldday = seen_days[cursor]; grouped = defaultdict(list)
            for g in by_day[oldday]:
                grouped[g['league']].append(g)
                past[(g['league'], g['season'])].append(g['row'])
            for league, events in grouped.items(): day_update(league_elos[league], events, opponents)
            cursor += 1
        for g in by_day[day]:
            row, league, season = g['row'], g['league'], g['season']
            home, away = row['HomeTeam'], row['AwayTeam']
            key = (day.isoformat(), league, season, home, away)
            if key not in targets: continue
            prior = past[(league, season)]
            data = audit.build_input(prior, row)
            if data is None: continue
            data.league_sample_matches = len(prior)
            elo = league_elos[league]
            oh = opponents[(league, season, home, 'home')][-10:]
            oa = opponents[(league, season, away, 'away')][-10:]
            hf = float(np.mean([x[1] for x in oh])) if oh else 1500.
            af = float(np.mean([x[1] for x in oa])) if oa else 1500.
            target = targets[key]
            item = {'date': day.isoformat(), 'league': league, 'home': home, 'away': away, 'outcome': int(target['outcome']),
                    'home_games': data.jogos_casa, 'away_games': data.jogos_fora,
                    'home_rating': elo.get(home), 'away_rating': elo.get(away),
                    'home_opponent_rating': hf, 'away_opponent_rating': af,
                    'elo_history_home': elo.games.get(home, 0), 'elo_history_away': elo.games.get(away, 0)}
            item['V1'] = simulate_adjusted(data, '|'.join(key), hf, af, elo.get(home) - elo.get(away), 'V1').tolist()
            for name in ('V2-A', 'V2-B', 'V2-B-H', 'V2-C', 'V2-D'):
                item[name] = simulate_adjusted(data, '|'.join(key), hf, af, elo.get(home) - elo.get(away), name).tolist()
            for window in (7, 10, 15, 20):
                # Last N venue-specific games; league averages still use all prior games.
                hg = [r for r in prior if r['HomeTeam'] == home][-window:]
                ag = [r for r in prior if r['AwayTeam'] == away][-window:]
                # The two lists can contain the same previous head-to-head.
                selected = sorted({id(r): r for r in hg + ag}.values(), key=lambda r: audit.date_of(r['Date']))
                wd = audit.build_input(selected, row)
                for attr in ('league_home_goals_avg', 'league_away_goals_avg', 'league_home_shots_avg', 'league_away_shots_avg'):
                    if hasattr(data, attr): setattr(wd, attr, getattr(data, attr))
                item[f'V2-C-w{window}'] = simulate_adjusted(wd, '|'.join(key), hf, af, elo.get(home) - elo.get(away), 'V2-C').tolist()
            records.append(item)
    evaluate(records, output)


def evaluate(records, output):
    # Freeze all hyperparameters before evaluating either split. No model selection.
    summary = {'metadata': {'records': len(records), 'iterations': audit.N,
        'cutoff': 'exclude fixture and preceding UTC calendar day',
        'warning': 'Retrospective fixed 2026 parameters, unverified data publication dates; final test is only conditionally independent.',
        'variants': 'A: opponent adjustment; B: adaptive shrinkage; B-H: B with heuristic league-to-global partial pooling; C: both; D: relative Elo adjustment; C-wN: last N venue games; baseline C uses full season.',
        'elo': 'league-local, K=20, home advantage 65, new teams 1500, prior-season carry; no inter-division inference',
        'windows': 'C-w7/10/15/20 use rolling venue games; exponential recency comparison remains unimplemented.'}, 'splits': {}, 'bands': {}, 'by_league': {}, 'by_sample': {}}
    for split, select in [('validation', lambda d: '2025-06-30' < d <= '2026-12-04'), ('final_test', lambda d: d > '2026-12-04')]:
        subset = [r for r in records if select(r['date'])]
        if not subset: continue
        y = np.array([r['outcome'] for r in subset]); dates = np.array([r['date'] for r in subset]); metrics = {}
        for v in VARIANTS:
            p = np.array([r[v] for r in subset]); metrics[v] = audit.metrics(p, y)
        summary['splits'][split] = {'n': len(subset), 'models': metrics}
        if split != 'final_test': continue
        for v in VARIANTS:
            p = np.array([r[v] for r in subset]); summary['bands'][v] = {}
            for label, col in [('1X', 2), ('2X', 0)]:
                q = 1 - p[:, col]; actual = y != col; bands = []
                for low, high in ((.7,.8),(.8,.9),(.9,1.00001)):
                    m = (q >= low) & (q < high); n = int(m.sum())
                    bands.append({'range': f'{low:.0%}-{min(high,1):.0%}', 'n': n, 'predicted': float(q[m].mean()) if n else None, 'observed': float(actual[m].mean()) if n else None, 'insufficient': n < 100})
                summary['bands'][v][label] = bands
        for league in sorted(set(r['league'] for r in subset)):
            idx = np.array([i for i,r in enumerate(subset) if r['league'] == league]); summary['by_league'][league] = {v: audit.metrics(np.array([subset[i][v] for i in idx]), y[idx]) for v in VARIANTS}
        for label, pred in [('0-4',lambda n:n<5),('5-9',lambda n:5<=n<10),('10+',lambda n:n>=10)]:
            idx = np.array([i for i,r in enumerate(subset) if pred(min(r['home_games'],r['away_games']))],dtype=int)
            if len(idx): summary['by_sample'][label] = {v:audit.metrics(np.array([subset[i][v] for i in idx]),y[idx]) for v in VARIANTS}
        unique = np.unique(dates); clusters = [np.where(dates == x)[0] for x in unique]; rng = np.random.default_rng(20261214); diffs = {v:[] for v in VARIANTS[1:]}
        reference = np.array([r['V1'] for r in subset]); yy = np.eye(3)[y]
        for _ in range(1000):
            ix = np.concatenate([clusters[k] for k in rng.integers(len(clusters),size=len(clusters))])
            ref = np.mean(np.sum((reference[ix]-yy[ix])**2,axis=1))
            for v in diffs:
                q=np.array([r[v] for r in subset]); diffs[v].append(float(np.mean(np.sum((q[ix]-yy[ix])**2,axis=1))-ref))
        summary['bootstrap_delta_brier_1x2_vs_v1']={v:[float(np.quantile(d,.025)),float(np.quantile(d,.975))] for v,d in diffs.items()}
        fig, axes=plt.subplots(1,2,figsize=(10,4.5))
        for ax,(label,col) in zip(axes,[('1X',2),('2X',0)]):
            for v in ('V1','V2-C'):
                q=1-np.array([r[v] for r in subset])[:,col]; actual=y!=col; xs=[];ys=[]
                for lo in np.arange(.5,1,.1):
                    m=(q>=lo)&(q<lo+.1)
                    if m.sum()>=3: xs.append(q[m].mean());ys.append(actual[m].mean())
                ax.plot(xs,ys,marker='o',label=v)
            ax.plot([.5,1],[.5,1],'--',color='gray'); ax.set(xlabel='Probabilidade',ylabel='Frequência',title=f'{label} — {len(subset)} jogos',xlim=(.5,1),ylim=(0,1));ax.legend();ax.grid(alpha=.2)
        fig.tight_layout();fig.savefig(output/'reliability-v2.png',dpi=150);plt.close(fig)
    def finite(value):
        if isinstance(value, float) and not math.isfinite(value): return None
        if isinstance(value, dict): return {k: finite(v) for k,v in value.items()}
        if isinstance(value, list): return [finite(v) for v in value]
        return value
    (output/'metrics.json').write_text(json.dumps(finite(summary),ensure_ascii=False,indent=2,allow_nan=False),encoding='utf-8')
    (output/'forecasts.json').write_text(json.dumps(records,ensure_ascii=False,allow_nan=False),encoding='utf-8')
    print('Forecasts:',len(records),'Final:',summary['splits'].get('final_test',{}).get('n',0))
    for v,m in summary['splits'].get('final_test',{}).get('models',{}).items(): print(v,'Brier',round(m['brier_1x2'],5),'LogLoss',round(m['log_loss_1x2'],5))


if __name__ == '__main__':
    main(*map(Path,sys.argv[1:4]))
