from datetime import date
from research.elo import LeagueElo, opponent_factor, available_before


def test_elo_is_zero_sum_and_responds_to_result():
    e = LeagueElo()
    e.update('A', 'B', 2, 0)
    assert e.get('A') > 1500 > e.get('B')
    assert abs(e.get('A') + e.get('B') - 3000) < 1e-10
    assert e.games == {'A': 1, 'B': 1}


def test_unseen_and_opponent_factors():
    e = LeagueElo()
    assert e.get('promoted') == 1500
    assert opponent_factor(1500) == 1
    assert opponent_factor(1800) > 1 > opponent_factor(1200)
    assert .85 <= opponent_factor(-100000) <= 1.18


def test_date_only_inputs_exclude_future_and_previous_day():
    fixture = date(2026, 12, 14)
    assert available_before(date(2026, 12, 12), fixture)
    assert not available_before(date(2026, 12, 13), fixture)
    assert not available_before(date(2026, 12, 14), fixture)
    assert not available_before(date(2026, 12, 15), fixture)


def test_future_results_do_not_change_pre_match_rating():
    fixture = date(2026, 12, 14)
    def rating(future_score):
        e = LeagueElo()
        events = [(date(2026, 12, 12), 1, 0), (date(2026, 12, 14), *future_score)]
        for day, h, a in events:
            if available_before(day, fixture):
                e.update('A', 'B', h, a)
        return e.get('A')
    assert rating((0, 9)) == rating((9, 0))
