"""Offline descriptive patterns for reconstructed football forecasts.

This module never changes production probabilities or produces betting advice.
It accepts only records with an outcome strictly available before the query's
conservative cutoff; historical prediction provenance must be supplied by the
caller. Confidence intervals describe observed frequencies, not profit or an
individual match's outcome.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
import math
from typing import Iterable


MARKETS = ('1X', '2X', 'Ambas Marcam', 'Mais de 2.5 Golos')


@dataclass(frozen=True)
class Observation:
    match_day: date
    league: str
    probabilities: dict[str, float]
    outcomes: dict[str, bool]
    total_lambda: float


def probability_band(p: float) -> int:
    if not math.isfinite(p) or not 0 <= p <= 1:
        raise ValueError('probability must be finite and between 0 and 1')
    return min(9, int(p * 10))


def lambda_band(value: float) -> str:
    if not math.isfinite(value) or value < 0:
        raise ValueError('lambda must be finite and non-negative')
    return '<2' if value < 2 else '2-3' if value < 3 else '>=3'


def wilson(successes: int, n: int, z: float = 1.959963984540054) -> tuple[float, float]:
    if n <= 0 or successes < 0 or successes > n:
        raise ValueError('invalid binomial count')
    p = successes / n
    den = 1 + z*z/n
    center = (p + z*z/(2*n))/den
    radius = z * math.sqrt(p*(1-p)/n + z*z/(4*n*n))/den
    return max(0., center-radius), min(1., center+radius)


class PatternIndex:
    """A frozen descriptive index built before an evaluation period.

    The probability/lambda bins are predefined research groupings, not learned
    rules or evidence of predictive significance. Group counts are matches,
    not independent model simulations.
    """
    def __init__(self, observations: Iterable[Observation], cutoff: date):
        self.cutoff = cutoff
        self.groups: dict[tuple[str, str, int, str], list[tuple[float, bool]]] = {}
        self.included_matches = 0
        for obs in observations:
            # Conservative day-level delay: exclude both cutoff date and its
            # preceding day, since result publication times are unavailable.
            if obs.match_day >= cutoff - timedelta(days=1):
                continue
            self.included_matches += 1
            lb = lambda_band(obs.total_lambda)
            for market in MARKETS:
                if market not in obs.probabilities or market not in obs.outcomes:
                    continue
                p = obs.probabilities[market]
                key = (obs.league, market, probability_band(p), lb)
                self.groups.setdefault(key, []).append((p, obs.outcomes[market]))

    def match(self, *, match_day: date, league: str, market: str,
              probability: float, total_lambda: float) -> dict | None:
        if match_day < self.cutoff:
            raise ValueError('index cannot be used before its cutoff')
        if market not in MARKETS:
            raise ValueError('unsupported market')
        band = probability_band(probability)
        group = lambda_band(total_lambda)
        entries = self.groups.get((league, market, band, group), [])
        if not entries:
            return None
        n = len(entries)
        successes = sum(int(hit) for _, hit in entries)
        lower, upper = wilson(successes, n)
        return {'status': 'experimental', 'league': league, 'market': market,
                'probability_band': [band/10, (band+1)/10], 'lambda_band': group,
                'n': n, 'average_probability': sum(p for p, _ in entries)/n,
                'observed_frequency': successes/n, 'frequency_wilson_95': [lower, upper],
                'training_cutoff': self.cutoff.isoformat(),
                'warning': 'Historical frequency, not an individual forecast or validated betting signal. '
                           'Wilson interval assumes independent matches; dependence is not modelled.'}


def describe_board(snapshot: dict, observations: Iterable[Observation], now: datetime) -> dict:
    """Describe upcoming board games using only history before board creation.

    `computed_at` is the board's timestamp, not proof of each input's source
    availability. No live forecast or historical observation is persisted.
    """
    def aware(value: str) -> datetime:
        if not isinstance(value, str):
            raise ValueError('timestamp must be a string')
        t = datetime.fromisoformat(value.replace('Z', '+00:00'))
        if t.utcoffset() is None:
            raise ValueError('timestamp must include timezone')
        return t.astimezone(timezone.utc)
    if now.utcoffset() is None:
        raise ValueError('now must include timezone')
    board_time = aware(snapshot['computed_at'])
    now = now.astimezone(timezone.utc)
    if board_time > now:
        raise ValueError('board timestamp is in the future')
    index = PatternIndex(observations, board_time.date())
    output = []
    for game in snapshot['payload']['matches']:
        try:
            kickoff = aware(game['kickoff'])
            if kickoff <= now or kickoff <= board_time:
                continue
            total = float(game['lambda_casa']) + float(game['lambda_fora'])
            lambda_band(total)  # Reject invalid or unavailable goal estimates.
            market_values = {m['mercado']: float(m['probabilidade_pct']) / 100
                             for m in game['mercados'] if m.get('probabilidade_pct') is not None}
            items = []
            for market in MARKETS:
                if market not in market_values:
                    continue
                p = market_values[market]
                match = index.match(match_day=kickoff.date(), league=game['league'], market=market,
                                    probability=p, total_lambda=total)
                items.append({'market': market, 'model_probability': p,
                              'pattern': match, 'status': 'experimental' if match else 'unavailable'})
            output.append({'fixture_id': game['fixture_id'], 'league': game['league'],
                           'home': game['home_name'], 'away': game['away_name'],
                           'kickoff': game['kickoff'], 'markets': items})
        except (KeyError, TypeError, ValueError, OverflowError):
            # Missing/invalid data never yields a fabricated match or indicator.
            continue
    return {'board_computed_at': snapshot['computed_at'], 'assessed_at': now.isoformat(),
            'history_cutoff': board_time.date().isoformat(), 'history_matches': index.included_matches,
            'status': 'experimental', 'games': output,
            'warning': 'Retrospective reconstructed history, source availability unverified, fixed 2026 coefficients. '
                       'Historical frequencies are not validated individual forecasts or betting advice.'}
