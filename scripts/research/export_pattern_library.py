"""Export offline descriptive aggregates for the experimental frontend.

No production endpoint or database is modified. Provenance is deliberately
visible in the output: historical forecasts are retrospective reconstructions,
and the frozen data do not establish any validated prediction or verdict.
"""
import json
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from pattern_backtest import load_records, to_observation
from research.pattern_intelligence import PatternIndex

records = load_records(Path(sys.argv[1]))
cutoff = date.fromisoformat(sys.argv[3])
index = PatternIndex((to_observation(row) for row in records), cutoff)
groups = []
for (league, market, band, total_band), values in sorted(index.groups.items()):
    groups.append({'league': league, 'market': market, 'band': band, 'totalBand': total_band,
                   'n': len(values), 'hits': sum(int(hit) for _, hit in values),
                   'probabilitySum': sum(prob for prob, _ in values)})
latest = max(row['date'] for row in records if date.fromisoformat(row['date']) < cutoff - timedelta(days=1))
library = {'version': 'research-patterns-2026-12', 'generatedAt': datetime.now(timezone.utc).isoformat(),
           'trainingCutoff': cutoff.isoformat(), 'lastMatchDate': latest,
           'historyMatches': index.included_matches, 'engineReference': 'a77e65b',
           'provenance': 'retrospective_reconstruction', 'validated': False,
           'source': 'football-data.co.uk CSV mirror; not reconciled against the production database',
           'groups': groups}
Path(sys.argv[2]).write_text(json.dumps(library, ensure_ascii=False, separators=(',', ':'), allow_nan=False), encoding='utf-8')
print('Exported', len(groups), 'experimental groups,', index.included_matches, 'matches; last match', latest)
