"""Build reproducible experimental snapshot payloads without touching global RNG."""
from __future__ import annotations

from dataclasses import asdict, is_dataclass
from typing import Any
import math
import numpy as np
import model


def build_payload(data: Any, *, seed: int, source_timestamps: dict[str, str],
                  odds: dict | None = None, odds_at: str | None = None,
                  iterations: int = 10000) -> dict:
    if not isinstance(seed, int) or isinstance(seed, bool) or iterations < 1:
        raise ValueError('Integer seed and positive iteration count required')
    inputs = data.model_dump(mode='json') if hasattr(data, 'model_dump') else asdict(data) if is_dataclass(data) else dict(vars(data))
    context = model.get_league_context(data)
    strengths = model.get_attack_defense_strengths(data)
    raw_home = context.home_goals_avg * strengths['home_attack_strength'] * strengths['away_defense_weakness']
    raw_away = context.away_goals_avg * strengths['away_attack_strength'] * strengths['home_defense_weakness']
    lh, la = model.estimate_lambdas(data)
    sample = (model.effective_sample(data.jogos_casa, data.jogos_casa_rec) + model.effective_sample(data.jogos_fora, data.jogos_fora_rec)) / 2
    sigma_home = model.clamp(.28 / math.sqrt(sample), .03, .16)
    sigma_away = model.clamp(.30 / math.sqrt(sample), .03, .16)
    rng = np.random.default_rng(seed)
    homes = np.clip(rng.normal(lh, sigma_home, iterations), .05, 4.5)
    aways = np.clip(rng.normal(la, sigma_away, iterations), .05, 4.0)
    matrices = model._score_matrices_vector(homes, aways, context.rho)
    markets = model._apply_goal_pressure_vector(model._market_probs_vector(matrices), homes, aways, data)
    raw = {name: float(np.mean(markets[name])) for name in ('Casa', 'Empate', 'Fora')}
    distributions = {name: (p, p, p) for name, p in raw.items()}
    calibrated = model.calibrate_distributions(distributions)
    before = dict(zip(('1', 'X', '2'), (raw[x] for x in ('Casa', 'Empate', 'Fora'))))
    after = dict(zip(('1', 'X', '2'), (calibrated[x][0] for x in ('Casa', 'Empate', 'Fora'))))
    sample_pct, sample_label = model.sample_confidence(data)
    return {'model_version': model.RESULT_MODEL_VERSION, 'calibration_version': 'global--0.1346-0.6427-market-offsets-v1',
            'inputs': inputs, 'team_stats': inputs, 'strengths': strengths,
            'lambdas': {'before_total_adjustment': [raw_home, raw_away], 'final': [lh, la]},
            'probabilities_before': before, 'probabilities_after': after,
            'seed': seed, 'iterations': iterations,
            'sample_quality': {'percent': sample_pct, 'label': sample_label, 'effective': sample,
                               'home_games': data.jogos_casa, 'away_games': data.jogos_fora},
            'source_timestamps': source_timestamps, 'odds': odds, 'odds_at': odds_at}


def recorded_forecast(ledger: Any, data: Any, *, fixture_id: str, kickoff: str,
                      seed: int, source_timestamps: dict[str, str],
                      odds: dict | None = None, odds_at: str | None = None,
                      iterations: int = 10000) -> tuple[int, dict]:
    """Return this experimental prediction only after its exact payload is stored.

    This is not wired to the production API. Missing provenance or failed
    persistence raises and no prediction is returned by this function.
    """
    from datetime import datetime, timezone
    payload = build_payload(data, seed=seed, source_timestamps=source_timestamps,
                            odds=odds, odds_at=odds_at, iterations=iterations)
    created = datetime.now(timezone.utc).isoformat()
    entry = ledger.append_forecast(kind='live_pre_match', fixture_id=fixture_id,
                                   created_at=created, kickoff=kickoff, payload=payload)
    return entry, payload
