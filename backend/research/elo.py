"""League-local Elo used only by the experimental backtest.

No cross-league comparison is asserted: new/promoted teams enter at the league
mean with explicitly unknown history. Home advantage affects Elo updates only;
opponent adjustments consume raw (venue-neutral) ratings.
"""
from __future__ import annotations

from dataclasses import dataclass, field
import math
from datetime import date, timedelta


@dataclass
class LeagueElo:
    k: float = 20.0
    home_advantage: float = 65.0
    ratings: dict[str, float] = field(default_factory=dict)
    games: dict[str, int] = field(default_factory=dict)

    def get(self, team: str) -> float:
        return self.ratings.get(team, 1500.0)

    def update(self, home: str, away: str, home_goals: int, away_goals: int) -> None:
        if home == away or min(home_goals, away_goals) < 0:
            raise ValueError('Invalid fixture')
        rh, ra = self.get(home), self.get(away)
        expected = 1 / (1 + 10 ** (-(rh + self.home_advantage - ra) / 400))
        outcome = 1.0 if home_goals > away_goals else 0.0 if home_goals < away_goals else .5
        delta = self.k * (outcome - expected)
        self.ratings[home], self.ratings[away] = rh + delta, ra - delta
        for team in (home, away):
            self.games[team] = self.games.get(team, 0) + 1


def opponent_factor(mean_rating: float, magnitude: float = .15) -> float:
    """Correction of scoring rate for opponent strength, capped by design."""
    return max(.85, min(1.18, math.exp(magnitude * (mean_rating - 1500) / 400)))


def available_before(result_date: date, fixture_date: date) -> bool:
    """Date-only feeds: neither fixture day nor preceding day is trusted."""
    return result_date < fixture_date - timedelta(days=1)
