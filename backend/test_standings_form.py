"""Season tables and form are descriptive; they never alter model predictions."""
from datetime import datetime, timedelta, timezone

import football_data


def fixture(home, away, home_goals, away_goals, stamp, status="FINISHED"):
    return {"status": status, "utcDate": stamp.isoformat(),
            "homeTeam": {"id": home, "name": f"Clube {home}", "shortName": f"Equipa {home}", "crest": f"https://example.test/{home}.png"},
            "awayTeam": {"id": away, "name": f"Clube {away}", "shortName": f"Equipa {away}", "crest": f"https://example.test/{away}.png"},
            "score": {"fullTime": {"home": home_goals, "away": away_goals}}}


def full_season():
    start = datetime(2026, 8, 1, tzinfo=timezone.utc)
    matches = []
    for round_number in range(10):
        for home in range(1, 6):
            # Team 6 improves in the last five but is still among the bottom five.
            away_win = home == 1 and round_number == 5
            matches.append(fixture(home, home + 5, 0 if away_win else 2, 1 if away_win else 0,
                                   start + timedelta(days=round_number)))
    return matches


def test_standings_and_form_use_scores_and_allow_both_symbols():
    rows = football_data._season_table(full_season())
    team = next(row for row in rows if row["team_id"] == 6)
    assert len(rows) == 10
    assert team["played"] == 10
    assert (team["won"], team["drawn"], team["lost"], team["points"]) == (1, 0, 9, 3)
    assert team["short_name"] == "Equipa 6"
    assert team["form"]["run"] == "VDDDD"
    assert team["form"]["previous_points"] == 0
    assert team["form"]["improving"] is True
    assert team["form"]["bottom_five"] is True
    assert team["form"]["top_five"] is False
    assert all(rows[i]["points"] >= rows[i + 1]["points"] for i in range(len(rows) - 1))


def test_incomplete_competition_never_assigns_top_or_bottom():
    matches = full_season()
    matches.append(fixture(11, 1, None, None, datetime(2026, 9, 1, tzinfo=timezone.utc), "SCHEDULED"))
    rows = football_data._season_table(matches)
    assert next(row for row in rows if row["team_id"] == 11)["played"] == 0
    assert all(not row["form"]["top_five"] and not row["form"]["bottom_five"] for row in rows)


def test_venue_stats_and_form_filter_before_taking_last_five():
    start = datetime(2026, 8, 1, tzinfo=timezone.utc)
    matches = []
    for i in range(6):
        matches.append(fixture(1, 2, 2, 0, start + timedelta(days=2 * i)))
        matches.append(fixture(2, 1, 1, 0, start + timedelta(days=2 * i + 1)))
    one = next(row for row in football_data._season_table(matches) if row["team_id"] == 1)
    assert (one["played"], one["points"], one["form"]["run"]) == (12, 18, "DVDVD")
    assert (one["venues"]["home"]["played"], one["venues"]["home"]["points"], one["venues"]["home"]["form"]["run"]) == (6, 18, "VVVVV")
    assert (one["venues"]["away"]["played"], one["venues"]["away"]["points"], one["venues"]["away"]["form"]["run"]) == (6, 0, "DDDDD")
    assert one["venues"]["home"]["goal_difference"] == 12
    assert one["venues"]["away"]["goal_difference"] == -6


def test_promotion_playoffs_do_not_change_league_points_or_form():
    matches = full_season()
    playoff = fixture(1, 6, 8, 0, datetime(2026, 9, 1, tzinfo=timezone.utc))
    playoff["stage"] = "PROMOTION_PLAYOFFS"
    before = football_data._season_table(matches)
    assert football_data._season_table(matches + [playoff]) == before


def test_ties_across_top_and_bottom_boundaries_are_not_broken_by_team_name():
    start = datetime(2026, 8, 1, tzinfo=timezone.utc)
    matches = [fixture(home, home + 5, 0, 0, start + timedelta(days=round_number))
               for round_number in range(5) for home in range(1, 6)]
    rows = football_data._season_table(matches)
    assert all(row["form"]["rank"] == 1 for row in rows)
    assert all(not row["form"]["top_five"] and not row["form"]["bottom_five"] for row in rows)


def test_report_extends_contract_and_does_not_make_provider_requests():
    football_data._cache.clear()
    football_data._cache_put("matches:SA:current", full_season())
    report = football_data.league_report("Serie A")
    rates = football_data.league_rates()
    row = next(item for item in rates["leagues"] if item["league"] == "Serie A")
    assert report["played"] == 50
    assert len(report["table"]) == 10
    assert row["teams"] == report["table"]
    assert row["last_result_at"] == report["last_result_at"]
    assert "form" not in row  # Original rates contract is retained.


def test_knockout_competition_is_not_mislabeled_as_one_league_table():
    football_data._cache.clear()
    football_data._cache_put("matches:CL:current", full_season())
    assert football_data.league_report("Liga dos Campeões")["table"] is None
