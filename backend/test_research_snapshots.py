from datetime import datetime, timedelta, timezone
import sqlite3

import pytest

from research.snapshots import SnapshotLedger
from research.snapshot_builder import build_payload, recorded_forecast
from test_model import average_match


def payload(now):
    return dict(model_version='v1', calibration_version='c1', inputs={'games': 7},
                team_stats={}, strengths={}, lambdas={},
                probabilities_before={'1': .5, 'X': .3, '2': .2},
                probabilities_after={'1': .4, 'X': .3, '2': .3}, seed=42,
                sample_quality={'games': 7}, source_timestamps={'fixture': now.isoformat()},
                odds=None, odds_at=None)


def test_immutable_and_separated():
    now = datetime.now(timezone.utc)
    ledger = SnapshotLedger(':memory:')
    args = dict(fixture_id='1', created_at=now.isoformat(), kickoff=(now + timedelta(hours=2)).isoformat(), payload=payload(now))
    ledger.append_forecast(kind='live_pre_match', **args)
    ledger.append_forecast(kind='historical_reconstruction', **args)
    assert ledger.db.execute('select kind from forecasts order by id').fetchall() == [('live_pre_match',), ('historical_reconstruction',)]
    for sql in ('DELETE FROM forecasts', "UPDATE forecasts SET payload='{}'"):
        with pytest.raises(sqlite3.IntegrityError, match='immutable'):
            ledger.db.execute(sql)


def test_no_backdating_or_future_data():
    now = datetime.now(timezone.utc)
    ledger = SnapshotLedger(':memory:')
    args = dict(fixture_id='1', created_at=now.isoformat(), kickoff=(now + timedelta(hours=1)).isoformat(), payload=payload(now))
    with pytest.raises(ValueError):
        ledger.append_forecast(kind='live_pre_match', **{**args, 'kickoff': (now - timedelta(seconds=1)).isoformat()})
    with pytest.raises(ValueError):
        ledger.append_forecast(kind='live_pre_match', **{**args, 'created_at': (now - timedelta(hours=1)).isoformat()})
    invalid = payload(now); invalid['source_timestamps']['fixture'] = (now + timedelta(hours=2)).isoformat()
    with pytest.raises(ValueError):
        ledger.append_forecast(kind='live_pre_match', **{**args, 'payload': invalid})
    invalid = payload(now); invalid['odds'] = {'1': 1.2}
    with pytest.raises(ValueError):
        ledger.append_forecast(kind='live_pre_match', **{**args, 'payload': invalid})
    invalid = payload(now); invalid['probabilities_after']['1'] = .9
    with pytest.raises(ValueError):
        ledger.append_forecast(kind='live_pre_match', **{**args, 'payload': invalid})
    reconstructed = payload(now)
    with pytest.raises(ValueError):
        ledger.append_forecast(kind='historical_reconstruction', **{**args, 'kickoff': (now - timedelta(hours=1)).isoformat(), 'payload': reconstructed})
    with pytest.raises(ValueError):
        ledger.append_result('1', now.isoformat(), (now + timedelta(hours=1)).isoformat(), {'home_goals': 1, 'away_goals': 0})
    ledger.append_result('1', now.isoformat(), (now - timedelta(hours=2)).isoformat(), {'home_goals': 1, 'away_goals': 0})
    with pytest.raises(sqlite3.IntegrityError, match='immutable'):
        ledger.db.execute('DELETE FROM observed_results')


def test_snapshot_builder_is_reproducible_without_global_random_state():
    import numpy as np
    timestamp = datetime.now(timezone.utc)
    now = timestamp.isoformat()
    data = average_match(10)
    np.random.seed(123)
    expected = np.random.random()
    np.random.seed(123)
    a = build_payload(data, seed=7, source_timestamps={'data': now}, iterations=128)
    b = build_payload(data, seed=7, source_timestamps={'data': now}, iterations=128)
    assert a == b
    assert np.random.random() == expected
    assert abs(sum(a['probabilities_after'].values()) - 1) < 1e-10
    ledger = SnapshotLedger(':memory:')
    ledger.append_forecast(kind='live_pre_match', fixture_id='10', created_at=now,
                           kickoff=(timestamp + timedelta(hours=1)).isoformat(), payload=a)
    stored = ledger.db.execute('select payload from forecasts').fetchone()[0]
    import json
    assert json.loads(stored)['probabilities_after'] == a['probabilities_after']


def test_experimental_prediction_is_returned_only_after_recording():
    import json
    now = datetime.now(timezone.utc)
    ledger = SnapshotLedger(':memory:')
    entry, result = recorded_forecast(ledger, average_match(10), fixture_id='12',
                                      kickoff=(now + timedelta(hours=1)).isoformat(), seed=2,
                                      source_timestamps={'fixture': now.isoformat()}, iterations=128)
    stored = json.loads(ledger.db.execute('select payload from forecasts where id=?', (entry,)).fetchone()[0])
    assert result == stored
    with pytest.raises(ValueError):
        recorded_forecast(ledger, average_match(10), fixture_id='12',
                          kickoff=(now - timedelta(hours=1)).isoformat(), seed=2,
                          source_timestamps={'fixture': now.isoformat()}, iterations=128)
    assert ledger.db.execute('select count(*) from forecasts').fetchone()[0] == 1
