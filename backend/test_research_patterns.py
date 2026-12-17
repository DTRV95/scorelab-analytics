from datetime import date, datetime, timezone

import pytest

from research.pattern_intelligence import Observation, PatternIndex, describe_board, probability_band, wilson


def item(day, league='A', probability=.72, outcome=True, total=2.5):
    return Observation(date.fromisoformat(day), league, {'1X': probability}, {'1X': outcome}, total)


def lookup(index, day='2025-01-10', league='A', probability=.75, total=2.6):
    return index.match(match_day=date.fromisoformat(day), league=league, market='1X',
                       probability=probability, total_lambda=total)


def test_cutoff_excludes_target_previous_day_and_future_results():
    cutoff = date(2025, 1, 10)
    index = PatternIndex([item('2025-01-08'), item('2025-01-09', outcome=False),
                          item('2025-01-10', outcome=False), item('2025-02-01', outcome=False)], cutoff)
    result = lookup(index)
    assert result['n'] == 1
    assert result['observed_frequency'] == 1
    assert index.included_matches == 1
    with pytest.raises(ValueError):
        lookup(index, day='2025-01-09')


def test_matches_require_same_league_probability_and_goal_context():
    index = PatternIndex([item('2024-12-01'), item('2024-12-02', league='B'),
                          item('2024-12-03', probability=.81), item('2024-12-04', total=3.1)],
                         date(2025,1,10))
    assert lookup(index)['n'] == 1
    assert lookup(index, league='C') is None
    assert lookup(index, probability=.95) is None
    assert lookup(index, total=1.5) is None


def test_frequency_interval_exposes_uncertainty_without_claiming_validation():
    index = PatternIndex([item('2024-12-01'), item('2024-12-02', outcome=False)], date(2025,1,10))
    result = lookup(index)
    assert result['observed_frequency'] == .5
    assert result['frequency_wilson_95'][0] < .5 < result['frequency_wilson_95'][1]
    assert result['status'] == 'experimental'
    assert 'not an individual forecast' in result['warning']


def test_invalid_inputs_and_boundary_values():
    assert probability_band(1) == 9
    assert probability_band(.7) == 7
    with pytest.raises(ValueError): probability_band(float('nan'))
    with pytest.raises(ValueError): probability_band(1.1)
    with pytest.raises(ValueError): wilson(2, 1)
    with pytest.raises(ValueError):
        PatternIndex([item('2024-12-01', total=-1)], date(2025,1,10))


def test_current_board_uses_only_upcoming_games_and_history_before_board():
    game = {'fixture_id':1, 'league':'A', 'home_name':'A', 'away_name':'B',
            'kickoff':'2025-01-11T12:00:00Z', 'lambda_casa':1.5, 'lambda_fora':1,
            'mercados':[{'mercado':'1X', 'probabilidade_pct':75}]}
    snapshot = {'computed_at':'2025-01-10T09:00:00Z', 'payload':{'matches':[game, {
        **game, 'fixture_id':2, 'kickoff':'2025-01-09T12:00:00Z'}]}}
    observations = [item('2025-01-08'), item('2025-01-09', outcome=False), item('2025-01-11', outcome=False)]
    result = describe_board(snapshot, observations, datetime(2025,1,10,10,tzinfo=timezone.utc))
    assert len(result['games']) == 1
    assert result['games'][0]['markets'][0]['pattern']['n'] == 1
    assert result['games'][0]['markets'][0]['model_probability'] == .75
    assert result['status'] == 'experimental'


def test_board_rejects_future_timestamp_and_drops_invalid_games():
    snapshot = {'computed_at':'2025-01-10T11:00:00Z', 'payload':{'matches':[{'kickoff':None}]}}
    with pytest.raises(ValueError):
        describe_board(snapshot, [], datetime(2025,1,10,10,tzinfo=timezone.utc))
    snapshot['computed_at'] = '2025-01-10T09:00:00Z'
    assert describe_board(snapshot, [], datetime(2025,1,10,10,tzinfo=timezone.utc))['games'] == []
