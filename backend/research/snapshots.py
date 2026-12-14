"""Append-only research ledger. Explicitly opt-in, separate from production.

Timestamps must describe when information actually became available; callers
must not relabel an offline reconstruction as a live pre-match prediction.
"""
from __future__ import annotations

import json
import math
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


def utc(value: str) -> datetime:
    try:
        value = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except (ValueError, AttributeError) as exc:
        raise ValueError("An ISO timestamp with UTC offset is required") from exc
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("Timezone required")
    return value.astimezone(timezone.utc)


class SnapshotLedger:
    def __init__(self, path: str | Path):
        self.db = sqlite3.connect(str(path))
        self.db.executescript("""
        CREATE TABLE IF NOT EXISTS forecasts (
          id INTEGER PRIMARY KEY, fixture_id TEXT NOT NULL, kind TEXT NOT NULL,
          created_at TEXT NOT NULL, kickoff TEXT NOT NULL, payload TEXT NOT NULL,
          CHECK(kind IN ('live_pre_match','historical_reconstruction'))
        );
        CREATE TABLE IF NOT EXISTS observed_results (
          id INTEGER PRIMARY KEY, fixture_id TEXT NOT NULL, observed_at TEXT NOT NULL,
          kickoff TEXT NOT NULL, payload TEXT NOT NULL
        );
        CREATE TRIGGER IF NOT EXISTS forecasts_no_update BEFORE UPDATE ON forecasts
          BEGIN SELECT RAISE(ABORT, 'immutable'); END;
        CREATE TRIGGER IF NOT EXISTS forecasts_no_delete BEFORE DELETE ON forecasts
          BEGIN SELECT RAISE(ABORT, 'immutable'); END;
        CREATE TRIGGER IF NOT EXISTS results_no_update BEFORE UPDATE ON observed_results
          BEGIN SELECT RAISE(ABORT, 'immutable'); END;
        CREATE TRIGGER IF NOT EXISTS results_no_delete BEFORE DELETE ON observed_results
          BEGIN SELECT RAISE(ABORT, 'immutable'); END;
        """)

    def append_forecast(self, *, kind: str, fixture_id: str, created_at: str,
                        kickoff: str, payload: dict[str, Any]) -> int:
        now = datetime.now(timezone.utc)
        at, start = utc(created_at), utc(kickoff)
        if kind not in {"live_pre_match", "historical_reconstruction"} or not fixture_id:
            raise ValueError("Invalid provenance or fixture")
        if at > now:
            raise ValueError("Future creation time")
        if kind == "live_pre_match" and (now - at).total_seconds() > 60:
            raise ValueError("Live predictions must be recorded at creation time")
        if kind == "live_pre_match" and (at >= start or now >= start):
            raise ValueError("Live predictions must be recorded before kickoff")
        if kind == "live_pre_match":
            at = now  # Persist the clock at insertion, never a caller's backdated time.
        required = {"model_version", "calibration_version", "inputs", "team_stats", "strengths",
                    "lambdas", "probabilities_before", "probabilities_after", "seed", "sample_quality",
                    "source_timestamps", "odds", "odds_at"}
        if not required.issubset(payload):
            raise ValueError("Missing snapshot fields")
        if not isinstance(payload['seed'], int) or isinstance(payload['seed'], bool):
            raise ValueError("A reproducible integer seed is required")
        availability_cutoff = min(at, start)
        if payload['odds'] is not None and (payload['odds_at'] is None or utc(payload['odds_at']) >= availability_cutoff):
            raise ValueError("Odds require a timestamp no later than prediction")
        if not isinstance(payload['source_timestamps'], dict) or not payload['source_timestamps']:
            raise ValueError("Source availability timestamps required")
        for ts in payload['source_timestamps'].values():
            if ts is None or utc(ts) > at or utc(ts) >= start:
                raise ValueError("Missing or future data availability timestamp")
        for key in ('probabilities_before', 'probabilities_after'):
            p = payload[key]
            if not isinstance(p, dict) or set(p) != {'1', 'X', '2'}:
                raise ValueError("1X2 probabilities required")
            if any(not isinstance(x, (int, float)) or not math.isfinite(x) or not 0 <= x <= 1 for x in p.values()) or abs(sum(p.values()) - 1) > 1e-8:
                raise ValueError("Invalid probability distribution")
        encoded = json.dumps(payload, sort_keys=True, allow_nan=False, separators=(',', ':'))
        with self.db:
            cur = self.db.execute('INSERT INTO forecasts(fixture_id,kind,created_at,kickoff,payload) VALUES(?,?,?,?,?)',
                                  (str(fixture_id), kind, at.isoformat(), start.isoformat(), encoded))
        return int(cur.lastrowid)

    def append_result(self, fixture_id: str, observed_at: str, kickoff: str, payload: dict[str, Any]) -> int:
        at, start = utc(observed_at), utc(kickoff)
        if not fixture_id or at > datetime.now(timezone.utc) or at <= start:
            raise ValueError("Invalid result timestamp or fixture")
        if any(not isinstance(payload.get(key), int) or isinstance(payload.get(key), bool) or payload[key] < 0 for key in ('home_goals', 'away_goals')):
            raise ValueError("Non-negative observed goals required")
        with self.db:
            cur = self.db.execute('INSERT INTO observed_results(fixture_id,observed_at,kickoff,payload) VALUES(?,?,?,?)',
                                  (str(fixture_id), at.isoformat(), start.isoformat(), json.dumps(payload, allow_nan=False)))
        return int(cur.lastrowid)
