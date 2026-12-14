"""Opt-in standalone research capture, not connected to the production API.

Usage: python scripts/research/capture_snapshot.py INPUT.json LEDGER.sqlite
INPUT contains fixture_id, kickoff, source_timestamps, request (ProbabilityRequest
fields), seed, and optionally odds/odds_at. The resulting forecast is computed
by the experimental builder; it is not evidence that the production UI served
that forecast. Never use this script to backfill a live record.
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'backend'))
from research.snapshot_builder import recorded_forecast
from research.snapshots import SnapshotLedger
from schemas import ProbabilityRequest


def main(source: Path, target: Path) -> None:
    raw = json.loads(source.read_text(encoding='utf-8'))
    request = ProbabilityRequest(**raw['request'])
    ledger = SnapshotLedger(target)
    snapshot_id, _ = recorded_forecast(ledger, request, fixture_id=str(raw['fixture_id']), kickoff=raw['kickoff'],
                                       seed=raw['seed'], source_timestamps=raw['source_timestamps'],
                                       odds=raw.get('odds'), odds_at=raw.get('odds_at'))
    print('Snapshot experimental:', snapshot_id, 'fixture:', raw['fixture_id'])


if __name__ == '__main__':
    if len(sys.argv) != 3:
        raise SystemExit('INPUT.json and LEDGER.sqlite are required')
    main(Path(sys.argv[1]), Path(sys.argv[2]))
