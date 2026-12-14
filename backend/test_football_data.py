"""Tests for the match-data provider that need no network access.

Run with `pytest` or directly: `python test_football_data.py`.
"""

import json
import pathlib
import time
from datetime import datetime, time as dt_time, timedelta, timezone
import urllib.error
import urllib.request

import football_data
import pytest


def match(
    match_id: int,
    status: str = "FINISHED",
    home: int = 2,
    away: int = 1,
):
    return {
        "id": match_id,
        "status": status,
        "utcDate": "2026-09-13T18:30:00Z",
        "homeTeam": {"id": 1, "name": "Team A", "shortName": "A"},
        "awayTeam": {"id": 2, "name": "Team B", "shortName": "B"},
        "score": {"fullTime": {"home": home, "away": away}},
    }


def _future(days):
    """An ISO-8601 kickoff that many days from now, so tests do not rot."""
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() + days * 86400))


def _earlier_today():
    """Um jogo que já começou, hoje. À meia-noite e cinco é agora mesmo.

    Contado a partir do princípio do dia e não de "agora menos umas horas":
    às 00:30, "menos duas horas" cai em ontem, e o teste passava a medir
    outra coisa uma vez por dia.
    """
    start = time.gmtime(time.time())
    midnight = time.time() - (start.tm_hour * 3600 + start.tm_min * 60 + start.tm_sec)
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(midnight + 60))


def _yesterday():
    """Um jogo de ontem: fora do quadro, feito e arrumado."""
    start = time.gmtime(time.time())
    midnight = time.time() - (start.tm_hour * 3600 + start.tm_min * 60 + start.tm_sec)
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(midnight - 3600))


def with_season(matches):
    """Serve a fixed season instead of calling the provider."""
    football_data._cache.clear()
    football_data._cache_put("matches:PPL:current", matches)


def results(fixture_ids):
    return football_data.results_for_fixtures("Liga Portugal", fixture_ids)


def test_finished_matches_report_the_final_score():
    with_season([match(101, home=3, away=2)])

    (result,) = results([101])

    assert result["finished"] is True
    assert result["home_goals"] == 3
    assert result["away_goals"] == 2
    assert result["home_name"] == "A"


def test_unplayed_matches_never_report_a_score():
    """A scheduled match must not settle anything, even with a score block."""
    with_season([match(102, status="TIMED", home=0, away=0)])

    (result,) = results([102])

    assert result["finished"] is False
    assert result["home_goals"] is None
    assert result["away_goals"] is None


def test_a_match_without_a_full_time_score_is_not_finished():
    postponed = match(103, status="FINISHED")
    postponed["score"]["fullTime"] = {"home": None, "away": None}
    with_season([postponed])

    (result,) = results([103])

    assert result["finished"] is False


def test_unknown_fixtures_are_skipped_instead_of_guessed():
    with_season([match(104)])

    assert results([999]) == []
    assert [item["fixture_id"] for item in results([104, 999])] == [104]


def test_several_fixtures_cost_a_single_season_lookup():
    with_season([match(105), match(106, home=0, away=0)])

    scores = {item["fixture_id"]: item["home_goals"] for item in results([105, 106])}

    assert scores == {105: 2, 106: 0}


def test_unsupported_leagues_fall_back_to_manual_entry():
    try:
        football_data.results_for_fixtures("Primera B", [1])
    except football_data.ProviderUnavailable:
        return
    raise AssertionError("uma liga sem dados gratuitos tem de falhar explicitamente")


def team_match(
    match_id,
    home_id,
    away_id,
    home_name="Home",
    away_name="Away",
    status="FINISHED",
    home=1,
    away=1,
    kickoff="2026-09-13T18:30:00Z",
):
    return {
        "id": match_id,
        "status": status,
        "utcDate": kickoff,
        "matchday": 1,
        "homeTeam": {"id": home_id, "name": home_name, "shortName": home_name},
        "awayTeam": {"id": away_id, "name": away_name, "shortName": away_name},
        "score": {"fullTime": {"home": home, "away": away}},
    }


def build_board_season():
    """A season with a clear favourite, a coin-flip pair, and two brand new
    teams with no history at all."""
    played = []
    for _ in range(10):
        played.append(team_match(len(played) + 1, 1, 2, "Strong FC", "Weak FC", home=3, away=0))
        played.append(team_match(len(played) + 1, 3, 4, "Mid A", "Mid B", home=1, away=1))

    # Relative to now, not fixed dates: the board only offers games that have
    # not kicked off, so a season written with last week's dates would be an
    # empty board and a test that rots.
    upcoming = [
        team_match(9001, 1, 3, "Strong FC", "Mid A", status="SCHEDULED", kickoff=_future(1)),
        team_match(9002, 4, 2, "Mid B", "Weak FC", status="SCHEDULED", kickoff=_future(2)),
        team_match(9003, 90, 91, "New FC", "Newer FC", status="SCHEDULED", kickoff=_future(1)),
    ]
    return played + upcoming


def test_board_is_ordered_by_kickoff_time():
    with_season(build_board_season())

    board = football_data.probability_board(days=14)
    leaders = [(item["home_name"], item["away_name"]) for item in board["matches"]]

    assert leaders[0] == ("Strong FC", "Mid A")
    assert board["matches"] == sorted(
        board["matches"], key=lambda item: item["kickoff"] or ""
    )


def test_board_skips_a_fixture_between_two_unknown_teams():
    with_season(build_board_season())

    board = football_data.probability_board(days=14)

    assert "New FC" not in [item["home_name"] for item in board["matches"]]
    assert board["skipped"] >= 1


def test_board_reports_uncovered_competitions_as_unavailable():
    with_season(build_board_season())

    board = football_data.probability_board(days=14)

    assert "Premier League" in board["unavailable"]


def test_board_carries_the_full_breakdown_per_match():
    with_season(build_board_season())

    board = football_data.probability_board(days=14)
    (leader,) = [
        item for item in board["matches"] if item["home_name"] == "Strong FC"
    ]

    market_names = {m["mercado"] for m in leader["mercados"]}
    assert leader["headline_market"] in market_names
    assert {"Casa", "Empate", "Fora", "Ambas Marcam"} <= market_names
    from schemas import ProbabilityBoardMatch
    matrix = ProbabilityBoardMatch(**leader).matriz_resultados
    assert matrix is not None
    assert sum(map(sum, matrix)) == pytest.approx(1.0)


def build_scoreable_season(matchdays=14):
    """A league where the home side always wins 2-0.

    A model given this history should come to expect home wins, so scoring it
    against the same history has an answer known in advance: "Casa" should be
    both predicted often and right often, and "Fora" neither.
    """
    season = []
    for day in range(matchdays):
        date = f"2026-{3 + day // 4:02d}-{1 + (day % 4) * 7:02d}T18:00:00Z"
        season.append(
            team_match(len(season) + 1, 1, 2, "Home FC", "Away FC", home=2, away=0, kickoff=date)
        )
        season.append(
            team_match(len(season) + 1, 3, 4, "Casa SC", "Fora SC", home=2, away=0, kickoff=date)
        )
    return season


def test_accuracy_scores_played_fixtures_against_their_result():
    with_season(build_scoreable_season())

    report = football_data.model_accuracy("Liga Portugal")

    assert report["fixtures_scored"] > 0
    assert report["predictions"] > report["fixtures_scored"]
    # Nothing is scoreable before there is any history to forecast from.
    assert report["fixtures_skipped"] >= 1

    by_market = {row["market"]: row for row in report["markets"]}
    assert by_market["Casa"]["actual_pct"] == 100.0
    assert by_market["Fora"]["actual_pct"] == 0.0
    assert by_market["Casa"]["predicted_pct"] > by_market["Fora"]["predicted_pct"]


def test_accuracy_forecasts_each_fixture_without_seeing_it():
    """The first scoreable fixture must be forecast from one earlier matchday,
    not from the whole season. If the cutoff leaked, the model would arrive at
    every fixture already knowing how the league turns out."""
    season = build_scoreable_season()
    seen = []
    original = football_data._prefill_for_match

    def spy(matches, target, league_key, before=None):
        payload = original(matches, target, league_key, before)
        seen.append((target["utcDate"], before, payload["jogos_casa"]))
        return payload

    football_data._prefill_for_match = spy
    try:
        with_season(season)
        football_data.model_accuracy("Liga Portugal")
    finally:
        football_data._prefill_for_match = original

    assert seen, "no fixture was forecast"
    for kickoff, before, home_games in seen:
        assert before == kickoff
        # 14 matchdays in the season; a fixture can only know the ones before it.
        assert home_games < 14

    # The history grows as the season goes on, instead of being the full season
    # every time.
    assert seen[0][2] < seen[-1][2]


def test_accuracy_counts_each_event_once():
    """Five of the fifteen markets are the mirror of another one. Counting both
    sides weighs those events twice and makes the calibration curve symmetric
    by construction, so the totals cover one side of each pair only."""
    with_season(build_scoreable_season())

    report = football_data.model_accuracy("Liga Portugal")

    assert report["markets_forecast"] == 15
    assert report["markets_counted"] == 10
    assert report["predictions"] == report["fixtures_scored"] * 10

    # The mirrors keep their own row: they are worth reading on their own.
    rows = {row["market"] for row in report["markets"]}
    assert "Menos de 3.5 Golos" in rows
    assert "Mais de 3.5 Golos" in rows

    # Each row says whether it is one of the counted ten, so a page listing
    # them does not have to keep its own copy of which markets mirror which.
    flags = {row["market"]: row["counted"] for row in report["markets"]}
    assert flags["Mais de 3.5 Golos"] is True
    assert flags["Menos de 3.5 Golos"] is False
    assert sum(flags.values()) == report["markets_counted"]

    counted = sum(band["samples"] for band in report["calibration"])
    assert counted == report["predictions"]


def build_varied_season(matchdays=16):
    """A league with mixed results, so no market lands every single time.

    build_scoreable_season is deliberately degenerate — the home side always
    wins 2-0 — which makes every base rate 0 or 1 and the baseline perfect.
    Measuring skill needs a league where the answer is not already known.
    """
    season = []
    results = [(2, 0), (1, 1), (0, 2), (3, 1), (0, 0), (1, 2)]
    for day in range(matchdays):
        date = f"2026-{3 + day // 4:02d}-{1 + (day % 4) * 7:02d}T18:00:00Z"
        for pair, (home_id, away_id) in enumerate([(1, 2), (3, 4)]):
            home, away = results[(day + pair) % len(results)]
            season.append(
                team_match(
                    len(season) + 1, home_id, away_id,
                    f"T{home_id}", f"T{away_id}",
                    home=home, away=away, kickoff=date,
                )
            )
    return season


def test_accuracy_compares_the_forecast_to_knowing_nothing():
    """A Brier score alone says nothing. The comparison that means something is
    against always quoting how often a market lands, ignoring the match."""
    with_season(build_varied_season())

    report = football_data.model_accuracy("Liga Portugal")

    assert report["baseline_brier"] > 0, "a varied league has real base rates"
    assert 0 <= report["brier"] <= 1

    # The forecast is simulated, so the exact score moves a little between
    # runs; what has to hold is that the skill figure says the same thing the
    # two scores do.
    expected = (1 - report["brier"] / report["baseline_brier"]) * 100
    assert abs(report["skill_pct"] - expected) < 0.5
    if report["brier"] < report["baseline_brier"]:
        assert report["skill_pct"] > 0
    else:
        assert report["skill_pct"] <= 0


def test_accuracy_claims_no_skill_when_the_answer_was_never_in_doubt():
    """Where a market lands every time, knowing the base rate is already
    perfect, and the model cannot claim credit for matching it."""
    with_season(build_scoreable_season())

    report = football_data.model_accuracy("Liga Portugal")

    assert report["baseline_brier"] == 0
    assert report["skill_pct"] == 0


def test_accuracy_buckets_predictions_by_confidence():
    with_season(build_scoreable_season())

    report = football_data.model_accuracy("Liga Portugal")

    assert report["calibration"], "no calibration bands"
    for band in report["calibration"]:
        low, high = band["bucket"].rstrip("%").split("-")
        assert int(low) <= band["predicted_pct"] <= int(high)
    assert 0 <= report["brier"] <= 1
    assert report["headline"]["predictions"] > 0


def test_accuracy_is_cached_per_league_and_season():
    with_season(build_scoreable_season())

    first = football_data.model_accuracy("Liga Portugal")

    original = football_data._prefill_for_match

    def refuse(*args, **kwargs):
        raise AssertionError("recomputed a season that was already scored")

    # A second call must be served from the cache, not pay for the whole
    # season again: a league costs one simulation per fixture.
    football_data._prefill_for_match = refuse
    try:
        second = football_data.model_accuracy("Liga Portugal")
    finally:
        football_data._prefill_for_match = original

    assert second is first


def _past(days, hour=18):
    """An ISO-8601 kickoff that many days ago, at a fixed hour UTC."""
    day = (datetime.now(timezone.utc) - timedelta(days=days)).date()
    return f"{day.isoformat()}T{hour:02d}:00:00Z"


def build_recent_season():
    """A league where the home side always wins 2-0, played over the last
    fortnight, plus one game still to come."""
    season = []
    for day in range(14, 0, -1):
        season.append(
            team_match(
                len(season) + 1, 1, 2, "Home FC", "Away FC",
                home=2, away=0, kickoff=_past(day),
            )
        )
        season.append(
            team_match(
                len(season) + 1, 3, 4, "Casa SC", "Fora SC",
                home=2, away=0, kickoff=_past(day),
            )
        )
    season.append(
        team_match(9100, 1, 3, "Home FC", "Casa SC", status="SCHEDULED", kickoff=_future(1))
    )
    return season


def test_recent_board_scores_only_what_was_already_played():
    with_season(build_recent_season())

    report = football_data.board_results(days=7)

    assert report["played"] > 0
    assert all(row["landed"] in (True, False) for row in report["matches"])
    # A game still to come has no result to be marked against.
    assert 9100 not in [row["fixture_id"] for row in report["matches"]]
    for row in report["matches"]:
        assert row["home_goals"] == 2 and row["away_goals"] == 0


def test_the_scored_board_marks_every_market_it_forecast():
    """Catorze das quinze linhas ficavam por verificar.

    A tabela que se abre num jogo tem quinze mercados, e só o que ficou à
    frente era marcado contra o resultado. O marcador decide-os todos ao
    mesmo tempo, e a simulação de onde saíram já tinha sido feita: guardar
    um era deitar fora catorze medições por jogo que mais ninguém ia poder
    repetir, porque refazer a previsão exige a época como estava antes
    daquele jogo.
    """
    with_season(build_recent_season())
    football_data._cache.pop("board-results:7", None)

    report = football_data.board_results(days=7)
    (linha,) = report["matches"][:1]

    # 2-0 em casa: a casa ganhou, houve menos de 2.5 golos, e não marcaram
    # as duas. Três contas que o resultado faz sem ambiguidade nenhuma.
    marcados = {
        market["mercado"]: market["landed"] for market in linha["mercados"]
    }
    assert marcados["Casa"] is True
    assert marcados["Fora"] is False
    assert marcados["Empate"] is False
    assert marcados["1X"] is True
    assert marcados["Menos de 2.5 Golos"] is True
    assert marcados["Mais de 2.5 Golos"] is False
    assert marcados["Ambas Marcam"] is False
    assert marcados["BTTS No"] is True

    # A conta por jogo, e a mesma conta somada sobre o quadro inteiro.
    assert linha["markets_scored"] == len(linha["mercados"]) > 1
    assert linha["markets_hit"] == sum(marcados.values())
    assert report["markets_played"] == sum(
        row["markets_scored"] for row in report["matches"]
    )
    assert report["markets_hits"] == sum(
        row["markets_hit"] for row in report["matches"]
    )
    assert 0 < report["markets_hit_pct"] < 100


def test_the_market_the_board_led_with_keeps_its_own_name():
    """Misturar a linha da frente na média apagava a pergunta que interessa.

    "Como correu o que foi sugerido" e "como correu tudo o que foi dito"
    são duas perguntas, e a primeira é a que o quadro faz na página
    inicial. Passar a marcar tudo não pode apagá-la.
    """
    with_season(build_recent_season())
    football_data._cache.pop("board-results:7", None)

    report = football_data.board_results(days=7)
    (linha,) = report["matches"][:1]

    marcados = {
        market["mercado"]: market["landed"] for market in linha["mercados"]
    }
    assert linha["landed"] == marcados[linha["headline_market"]]
    assert report["hits"] == sum(1 for row in report["matches"] if row["landed"])
    # E são contas diferentes: quinze mercados por jogo, não um.
    assert report["markets_played"] > report["played"]


def test_recent_board_stops_at_the_edge_of_the_window():
    with_season(build_recent_season())

    week = football_data.board_results(days=7)
    football_data._cache.pop("board-results:14", None)
    fortnight = football_data.board_results(days=14)

    assert fortnight["played"] > week["played"]
    oldest = min(row["kickoff"] for row in week["matches"])
    assert oldest >= _past(6, 0)


def test_recent_board_never_sees_the_game_it_is_scoring():
    """A forecast built from a season that already holds the result is the
    model marking its own homework."""
    seen = []
    original = football_data._prefill_for_match

    def spy(matches, target, league_key, before=None):
        seen.append((target["utcDate"], before))
        return original(matches, target, league_key, before)

    football_data._prefill_for_match = spy
    try:
        with_season(build_recent_season())
        football_data.board_results(days=7)
    finally:
        football_data._prefill_for_match = original

    assert seen
    for kickoff, before in seen:
        assert before == kickoff


def test_recent_board_counts_the_hits_against_what_it_said():
    """Every home side wins 2-0 all season, so whatever the model leads with
    lands — and it should say it was fairly sure, not that it guessed."""
    with_season(build_recent_season())

    report = football_data.board_results(days=14)

    assert report["hits"] == report["played"]
    assert report["hit_pct"] == 100.0
    assert report["predicted_pct"] > 50


def test_recent_board_is_cached_per_window():
    with_season(build_recent_season())

    first = football_data.board_results(days=7)

    original = football_data._prefill_for_match

    def refuse(*args, **kwargs):
        raise AssertionError("re-scored games that were already scored")

    football_data._prefill_for_match = refuse
    try:
        second = football_data.board_results(days=7)
    finally:
        football_data._prefill_for_match = original

    assert second is first


def test_the_board_leads_with_what_the_league_does_not_already_give():
    """A market that lands in three of four games of a competition is not a
    finding when the model gives it 80%; it is that competition."""
    with_season(build_board_season())

    board = football_data.probability_board(days=14)
    (leader,) = [i for i in board["matches"] if i["home_name"] == "Strong FC"]

    # The league's own rate for the market it was led with, and the gap.
    assert leader["league_pct"] is not None
    assert leader["edge_pp"] == round(
        leader["headline_pct"] - leader["league_pct"], 1
    )
    by_market = {m["mercado"]: m["probabilidade_pct"] for m in leader["mercados"]}
    assert by_market[leader["headline_market"]] == leader["headline_pct"]


def test_the_board_still_has_a_headline_without_the_league_rates():
    """A competition nobody has read this session has no scale to compare
    against, and the board must not go quiet over it."""
    rates = football_data.league_base_rates
    football_data.league_base_rates = lambda league_key: {}
    try:
        with_season(build_board_season())
        board = football_data.probability_board(days=14)
    finally:
        football_data.league_base_rates = rates

    (leader,) = [i for i in board["matches"] if i["home_name"] == "Strong FC"]
    assert leader["headline_market"]
    assert leader["league_pct"] is None
    assert leader["edge_pp"] is None


def test_league_rates_count_what_the_season_actually_did():
    season = build_recent_season()
    played = [m for m in season if m["status"] == "FINISHED"]

    rates = football_data.market_base_rates(played)

    # Every home side won 2-0 all season.
    assert rates["Casa"] == 100.0
    assert rates["Fora"] == 0.0
    assert rates["Menos de 3.5 Golos"] == 100.0


def test_scoring_a_game_never_sees_the_rates_it_helped_make():
    """The market a game is led with is chosen against its league's rates. If
    those were counted over the finished season, the choice would be made
    with results that had not happened yet."""
    # Goalless all season until the last two days, which are 5-0.
    season = [
        team_match(n, 1, 2, "A", "B", home=0, away=0, kickoff=_past(day))
        for n, day in enumerate(range(40, 2, -1), start=1)
    ]
    season += [
        team_match(500, 1, 2, "A", "B", home=5, away=0, kickoff=_past(2)),
        team_match(501, 1, 2, "A", "B", home=5, away=0, kickoff=_past(1)),
    ]

    rates = football_data._rates_before(
        [("Liga Portugal", season, season[-1]), ("Liga Portugal", season, season[-2])]
    )

    # A previous-day kickoff does not prove that its final result was known.
    # Both forecasts exclude the fixture date and the preceding UTC date.
    assert rates[500]["Mais de 2.5 Golos"] == 0.0
    assert rates[501]["Mais de 2.5 Golos"] == 0.0
    assert rates[500]["Casa"] == 0.0


def test_the_board_cannot_be_asked_to_outlast_the_window_in_one_request():
    """Eleven competitions and ten requests a minute: a board built from a
    cold cache is one request over the line, every time. Waiting the whole
    minute out is not the answer — the host cuts the connection long before
    that and answers 502 — so the board waits a little, takes the ones it
    can, and says which it could not; the second pass of the night, with the
    rest cached, fetches only what was missing."""
    leagues = football_data.supported_leagues()

    assert len(leagues) > football_data.RATE_LIMIT, (
        "this guard only means something while there are more competitions "
        "than the allowance"
    )
    assert football_data.BOARD_SLOT_WAIT > football_data.MAX_SLOT_WAIT
    assert football_data.BOARD_SLOT_WAIT < football_data.RATE_WINDOW


def test_the_board_waits_longer_than_a_page_does():
    """A person watching a spinner and a job running at four in the morning
    cannot have the same patience."""
    asked = []
    original = football_data._request

    def spy(path, params=None, patience=football_data.MAX_SLOT_WAIT):
        asked.append(patience)
        raise football_data.ProviderUnavailable("sem rede nos testes")

    football_data._request = spy
    try:
        football_data._cache.clear()
        football_data.matches_for_days(7, patience=football_data.BOARD_SLOT_WAIT)
        board_patience = list(asked)

        asked.clear()
        football_data._cache.clear()
        football_data.matches_for_days(7)
        page_patience = list(asked)
    finally:
        football_data._request = original
        football_data._cache.clear()

    assert board_patience and page_patience
    assert all(wait == football_data.BOARD_SLOT_WAIT for wait in board_patience)
    assert all(wait == football_data.MAX_SLOT_WAIT for wait in page_patience)


def test_the_competitions_take_turns_at_being_last():
    """Whoever the allowance cannot take should at least be a different
    competition each time."""
    leagues = football_data.supported_leagues()

    orders = set()
    original = time.time
    try:
        for hour in range(len(leagues)):
            time.time = lambda hour=hour: hour * 3600.0
            orders.add(tuple(football_data._rotated(leagues)))
    finally:
        time.time = original

    assert len(orders) == len(leagues)
    # Same competitions every time, only the starting point moves.
    assert all(sorted(order) == sorted(leagues) for order in orders)


def test_the_board_endpoint_does_not_drop_the_league_comparison():
    """The response model is a filter: a field the schema does not declare
    leaves the engine and never arrives, with nothing said anywhere. That is
    how the league's own rate and the gap went missing from the board while
    being computed correctly."""
    from schemas import ProbabilityBoardMatch

    declared = set(ProbabilityBoardMatch.model_fields)

    with_season(build_board_season())
    board = football_data.probability_board(days=14)
    built = set(board["matches"][0])

    missing = built - declared
    assert not missing, f"the endpoint would drop: {sorted(missing)}"


def test_a_second_day_of_a_competition_is_not_spent_on_the_first():
    """A Championship com oito jogos num dia e quatro no seguinte via o
    quadro mostrar os oito e um dos quatro: o turno da competição gastava-se
    todo no primeiro dia. O corte passa a ser por competição e por dia."""
    board = []
    for index in range(8):
        board.append({"league": "Championship", "kickoff": f"2026-10-13T{12 + index}:00:00Z"})
    for index in range(4):
        board.append({"league": "Championship", "kickoff": f"2026-10-14T{19 + index % 3}:00:00Z"})
    for index in range(8):
        board.append({"league": "Premier League", "kickoff": f"2026-10-13T{12 + index}:30:00Z"})
    board.sort(key=lambda item: item["kickoff"])

    fair = football_data._fair_share(board, 12)

    dia_seguinte = [i for i in fair if i["kickoff"].startswith("2026-10-14")]
    assert len(dia_seguinte) >= 3, "o segundo dia não pode ficar reduzido a um jogo"
    assert len(fair) == 12


def test_the_board_fits_a_whole_ordinary_week():
    """Cem jogos analisáveis numa semana das onze competições; o tecto tem de
    os levar todos, ou volta a haver dias cortados a meio."""
    from main import MAX_BOARD_MATCHES

    assert MAX_BOARD_MATCHES >= 140


def _stub_provider(per_league):
    """Serve a fixed season per competition, and errors for the rest."""
    original = football_data.get_season_matches

    def fake(league_key, season=None, patience=None):
        value = per_league.get(league_key)
        if isinstance(value, Exception):
            raise value
        if value is None:
            return []
        return value

    football_data.get_season_matches = fake
    return original


def test_an_empty_season_is_a_failure_and_is_not_remembered():
    """Uma época vazia era guardada, e a competição desaparecia em silêncio.

    O Championship tem 552 jogos. Quando a fonte responde 200 com a lista
    vazia, isso ficava seis horas na cache e a aplicação inteira concluía
    que a competição não tinha jogos: saía do quadro sem entrar em
    `unavailable`, porque ninguém tinha falhado, e sem entrar em `skipped`,
    porque não havia fixturas para saltar.

    Aconteceu a 20 de Outubro às 15:26, e o quadro ficou sem os treze jogos
    do Championship com um deles a começar às 18:45.
    """
    original = football_data._request
    pedidos = []

    def vazio(path, params=None, patience=None):
        pedidos.append(path)
        return {"matches": []}

    football_data._cache.clear()
    football_data._request = vazio
    try:
        for _ in range(2):
            try:
                football_data.get_season_matches("Championship")
            except football_data.ProviderUnavailable as exc:
                assert "sem jogos" in str(exc)
            else:
                raise AssertionError("uma época vazia tem de ser um erro")
    finally:
        football_data._request = original
        football_data._cache.clear()

    # E não fica guardada: a segunda tentativa volta mesmo a pedir, em vez
    # de ler a lista vazia da cache durante as seis horas seguintes.
    assert len(pedidos) == 2


def test_the_board_names_a_competition_that_came_back_empty():
    """E deixa de desaparecer sem deixar rasto no ecrã."""
    original = _stub_provider(
        {
            "Eredivisie": [
                team_match(1, 1, 2, "Ajax", "PSV", status="TIMED",
                           kickoff=_future(2)),
            ],
            "Championship": football_data.ProviderUnavailable(
                "A fonte devolveu uma época sem jogos nenhuns."
            ),
        }
    )
    try:
        board = football_data.matches_for_days(7)
    finally:
        football_data.get_season_matches = original

    assert [match["fixture_id"] for match in board["matches"]] == [1]
    assert "Championship" in board["unavailable"]


def test_diagnostics_name_the_competition_the_provider_refused():
    """A competition missing from the board has a reason, and it is knowable.

    The board drops a failing competition on purpose so one outage cannot take
    the other seven with it. That silence is what makes "there are Dutch games
    on and I see none" impossible to answer, so the reason lives here.
    """
    refused = football_data.ProviderUnavailable("não está incluída no plano gratuito.")
    original = _stub_provider(
        {
            "Eredivisie": [
                team_match(1, 1, 2, "Ajax", "PSV", home=2, away=1, kickoff="2026-09-01T18:00:00Z"),
                team_match(2, 2, 1, "PSV", "Ajax", status="SCHEDULED", kickoff=_future(2)),
                team_match(3, 1, 2, "Ajax", "PSV", status="SCHEDULED", kickoff=_future(30)),
            ],
            "Serie A": refused,
        }
    )
    try:
        report = football_data.league_diagnostics(days=7)
    finally:
        football_data.get_season_matches = original

    rows = {row["league"]: row for row in report["leagues"]}

    assert rows["Serie A"]["ok"] is False
    assert "plano gratuito" in rows["Serie A"]["error"]
    assert report["failing"] == ["Serie A"]

    # A competition that answers is reported by what it actually holds, so
    # "answered fine, nothing this week" is told apart from "refused".
    assert rows["Eredivisie"]["ok"] is True
    assert rows["Eredivisie"]["matches"] == 3
    assert rows["Eredivisie"]["finished"] == 1
    assert rows["Eredivisie"]["upcoming"] == 2
    assert rows["Eredivisie"]["within_days"] == 1
    assert "Eredivisie" not in report["empty"]
    assert "Premier League" in report["empty"]


def test_diagnostics_say_which_state_a_missing_competition_is_in():
    """Uma competição vazia tem de dizer em que estado estão os jogos.

    A Liga dos Campeões tinha dezoito jogos marcados para os dois dias
    seguintes e apareceu a zero no quadro, sem erro e sem constar das
    indisponíveis. A página sabia dizer "vazia" e mais nada: as contas que
    mostrava não fechavam com nada, e não havia maneira de saber se o
    problema era da fonte, do corte por hora ou do filtro de estados.

    O estado é a resposta, e passa a estar lá.
    """
    original = _stub_provider(
        {
            "Liga dos Campeões": [
                team_match(1, 1, 2, "Arsenal", "Benfica",
                           status="POSTPONED", kickoff=_future(2)),
                team_match(2, 2, 1, "Benfica", "Arsenal",
                           status="POSTPONED", kickoff=_future(2)),
                team_match(3, 1, 2, "Arsenal", "Benfica",
                           status="TIMED", kickoff=_future(40)),
            ],
        }
    )
    try:
        report = football_data.league_diagnostics(days=7)
    finally:
        football_data.get_season_matches = original

    linha = {row["league"]: row for row in report["leagues"]}["Liga dos Campeões"]

    # Vazia, sim — mas agora diz-se porquê, e o número bate certo com os
    # jogos que a pessoa está a ver marcados no calendário.
    assert "Liga dos Campeões" in report["empty"]
    assert linha["within_days"] == 0
    assert linha["window_statuses"] == {"POSTPONED": 2}


def test_the_board_keeps_todays_games_after_the_whistle():
    """O quadro corta no princípio do dia de hoje, não em "agora".

    Cortava em "agora", com uma razão boa: um jogo a decorrer não é um jogo
    para apostar. Só que o quadro não serve só para apostar — é de lá que a
    aposta se regista, e quem apostou às 14:30 regista às 20:00. Com o corte
    em "agora", o jogo tinha desaparecido da aplicação inteira a meio da
    tarde, e a linha do quadro nunca chegava a poder dizer se acertou.

    Que esteja a decorrer é dito onde a pergunta se faz: a lista de inserir
    jogos marca-o, e a linha do quadro troca a hora por "A decorrer".
    """
    original = football_data.upcoming_fixtures

    def fixtures(league_key, limit=100, patience=None, statuses=None, since=None):
        if league_key != "Eredivisie":
            return []
        return [
            {"fixture_id": 1, "kickoff": _earlier_today(), "home_id": 1,
             "home_name": "Ajax", "away_id": 2, "away_name": "PSV"},
            {"fixture_id": 2, "kickoff": _future(2), "home_id": 2,
             "home_name": "PSV", "away_id": 1, "away_name": "Ajax"},
            {"fixture_id": 3, "kickoff": _future(30), "home_id": 1,
             "home_name": "Ajax", "away_id": 2, "away_name": "PSV"},
            {"fixture_id": 4, "kickoff": _yesterday(), "home_id": 2,
             "home_name": "PSV", "away_id": 1, "away_name": "Ajax"},
        ]

    football_data.upcoming_fixtures = fixtures
    try:
        board = football_data.matches_for_days(7)
    finally:
        football_data.upcoming_fixtures = original

    # Hoje de manhã fica; daqui a dois dias fica. Ontem sai, e daqui a trinta
    # dias sai — um está feito e o outro está para lá do que o quadro cobre.
    assert sorted(match["fixture_id"] for match in board["matches"]) == [1, 2]


def test_the_board_keeps_a_game_the_provider_marks_as_playing():
    """Um jogo a decorrer continua no quadro, e um adiado não.

    Este é o filtro que escapou à primeira: o carregador das fixturas só
    aceitava SCHEDULED e TIMED, e a fonte muda o estado mal o jogo arranca —
    IN_PLAY, depois PAUSED, depois FINISHED. O corte por hora podia ser o
    que fosse: o jogo já tinha sido deitado fora antes de lá chegar.

    O teste anterior não o apanhou porque substituía o carregador inteiro e
    por isso nunca passava pelo filtro de estados. Este serve a época em
    cru, como a fonte a serve, e deixa o código verdadeiro correr.
    """
    original = _stub_provider(
        {
            "Eredivisie": [
                team_match(1, 1, 2, "Ajax", "PSV", status="IN_PLAY",
                           kickoff=_earlier_today()),
                team_match(2, 2, 1, "PSV", "Ajax", status="FINISHED",
                           kickoff=_earlier_today()),
                team_match(3, 1, 2, "Ajax", "PSV", status="SCHEDULED",
                           kickoff=_future(2)),
                team_match(4, 2, 1, "PSV", "Ajax", status="POSTPONED",
                           kickoff=_future(1)),
            ],
        }
    )
    try:
        board = football_data.matches_for_days(7)
    finally:
        football_data.get_season_matches = original

    levados = sorted(match["fixture_id"] for match in board["matches"])

    # A decorrer, acabado e por jogar: os três ficam. O adiado sai — tem uma
    # hora marcada que já não quer dizer nada.
    assert levados == [1, 2, 3]


def test_a_long_season_already_played_does_not_eat_the_whole_competition():
    """Um campeonato a meio da época continua a entrar inteiro no quadro.

    O carregador corta às cem fixturas por competição, e a época vem
    ordenada pela hora: as jornadas já jogadas estão à frente. Enquanto o
    quadro só aceitava jogos por jogar isso não tinha custo nenhum, porque
    os acabados saíam antes de o corte chegar. Ao passar a aceitá-los — para
    os jogos de hoje ficarem depois do apito — as cem primeiras fixturas do
    Brasileirão passaram a ser cem jogos de Maio, e a competição desapareceu
    do quadro sem sequer aparecer como indisponível.

    A fonte dizia que havia onze jogos nos próximos sete dias, o quadro não
    trazia nenhum, e nada na aplicação explicava a diferença.
    """
    epoca = [
        team_match(1000 + n, 1, 2, "Flamengo", "Palmeiras",
                   status="FINISHED", kickoff=_past(300 - n))
        for n in range(260)
    ]
    epoca.append(
        team_match(1, 1, 2, "Flamengo", "Palmeiras",
                   status="TIMED", kickoff=_future(2))
    )

    original = _stub_provider({"Brasileirão": epoca})
    try:
        board = football_data.matches_for_days(7)
    finally:
        football_data.get_season_matches = original

    assert [match["fixture_id"] for match in board["matches"]] == [1]


def test_a_busy_week_never_costs_a_competition_all_its_games():
    """Cutting the board at a fixed length removes the latest kickoffs, which
    on a busy week is one competition entirely — the one playing at the
    weekend. That is how a league goes missing while its games are on."""
    board = []
    for league, (games, day) in {
        "Championship": (12, 1.0),
        "Premier League": (10, 2.0),
        "La Liga": (10, 2.2),
        "Serie A": (10, 2.4),
        "Bundesliga": (9, 2.6),
        "Ligue 1": (9, 2.8),
        "Liga Portugal": (9, 3.0),
        "Eredivisie": (9, 6.0),
    }.items():
        for index in range(games):
            board.append(
                {"league": league, "kickoff": f"2026-10-{int(day):02d}T{12 + index % 8:02d}:00:00Z"}
            )
    board.sort(key=lambda item: item["kickoff"])

    # The old behaviour, for the record: a straight cut wipes the Dutch round.
    straight = board[:40]
    assert not any(item["league"] == "Eredivisie" for item in straight)

    fair = football_data._fair_share(board, 40)

    assert len(fair) == 40
    leagues = {item["league"] for item in fair}
    assert len(leagues) == 8
    assert "Eredivisie" in leagues
    # And it stays in kickoff order for the page that reads it.
    assert fair == sorted(fair, key=lambda item: item["kickoff"])


def test_a_rate_limited_competition_is_asked_again_before_being_dropped():
    """The free plan allows ten requests a minute and the board asks for eight
    competitions at once, so a 429 is the ordinary outcome of two people
    opening the app together — not a broken competition."""
    calls = []

    class Response:
        headers = {"Retry-After": "0"}
        code = 429

    def fake_urlopen(request, timeout=None):
        calls.append(request.full_url)
        if len(calls) == 1:
            raise urllib.error.HTTPError(
                request.full_url, 429, "Too Many Requests", {"Retry-After": "0"}, None
            )
        return _FakeBody(json.dumps({"matches": []}).encode())

    original_open, original_key = urllib.request.urlopen, football_data.get_api_key
    urllib.request.urlopen = fake_urlopen
    football_data.get_api_key = lambda: "key"
    try:
        payload = football_data._request("/competitions/DED/matches")
    finally:
        urllib.request.urlopen = original_open
        football_data.get_api_key = original_key

    assert payload == {"matches": []}
    assert len(calls) == 2, "a rate limit must be retried once, not swallowed"


def test_frontend_league_list_matches_the_backend():
    """The picker counts games per competition from its own copy of this list.

    A league missing from that copy is never counted, so it reads as "the
    provider is not sending it" while the board has it — the exact confusion
    the counts were added to end. Keep the two lists identical.
    """
    import re

    source = (
        pathlib.Path(__file__).resolve().parents[1] / "src" / "lib" / "boardLeagues.ts"
    ).read_text(encoding="utf-8")

    block = re.search(r"COVERED_LEAGUES = \[(.*?)\]", source, re.S)
    assert block, "COVERED_LEAGUES não encontrado em src/lib/boardLeagues.ts"

    frontend = set(re.findall(r'"([^"]+)"', block.group(1)))
    assert frontend == set(football_data.SUPPORTED_LEAGUES)


def test_the_allowance_holds_a_twelfth_call_back():
    """Twelve competitions no longer fit in the ten calls a minute allowed.

    Without a shared allowance the eleventh and twelfth calls of a cold load
    come back 429, which drops two whole competitions from the board — the
    exact failure the board was already losing leagues to.
    """
    football_data._recent_calls.clear()
    try:
        now = time.time()
        # Ten calls already spent inside this minute.
        football_data._recent_calls.extend([now] * football_data.RATE_LIMIT)

        started = time.time()
        got = football_data._wait_for_slot(max_wait=0.3)
        waited = time.time() - started

        # Refused, not queued: the caller turns this into "esta competição
        # ficou de fora", which the board already knows how to show.
        assert got is False
        assert waited >= 0.25, f"desistiu cedo de mais: {waited:.2f}s"
    finally:
        football_data._recent_calls.clear()


def test_the_allowance_lets_a_quiet_minute_straight_through():
    football_data._recent_calls.clear()
    try:
        started = time.time()
        for _ in range(football_data.RATE_LIMIT):
            football_data._wait_for_slot(max_wait=5.0)
        assert time.time() - started < 0.2
        assert len(football_data._recent_calls) == football_data.RATE_LIMIT
        assert football_data._wait_for_slot(max_wait=0.2) is False
    finally:
        football_data._recent_calls.clear()


def test_competitions_report_says_which_ones_the_board_already_uses():
    calls = []

    def fake_request(path, params=None):
        calls.append(path)
        return {
            "competitions": [
                {"code": "DED", "name": "Eredivisie",
                 "area": {"name": "Netherlands"}, "type": "LEAGUE",
                 "currentSeason": {"endDate": "2027-05-30"}},
                {"code": "NL", "name": "Nations League",
                 "area": {"name": "Europe"}, "type": "CUP",
                 "currentSeason": {"endDate": "2027-06-10"}},
            ]
        }

    original = football_data._request
    football_data._request = fake_request
    try:
        report = football_data.available_competitions()
    finally:
        football_data._request = original

    assert calls == ["/competitions"]
    rows = {row["code"]: row for row in report["competitions"]}
    assert rows["DED"]["wired"] is True
    # Offered by the key, never wired into the board: invisible until now.
    assert rows["NL"]["wired"] is False
    assert rows["NL"]["area"] == "Europe"


def _season(scores):
    """A season of finished matches, five teams playing in a ring."""
    teams = ["A", "B", "C", "D", "E"]
    return [
        {
            "id": index,
            "status": "FINISHED",
            "utcDate": f"2026-09-{10 + index:02d}T18:00:00Z",
            "homeTeam": {"id": index % 5, "name": teams[index % 5]},
            "awayTeam": {"id": (index + 1) % 5, "name": teams[(index + 1) % 5]},
            "score": {"fullTime": {"home": home, "away": away}},
        }
        for index, (home, away) in enumerate(scores)
    ]


SEASON = [(2, 0), (1, 1), (0, 3), (3, 2), (1, 0), (2, 2), (0, 0), (4, 1), (1, 2), (2, 1)]


def test_league_report_counts_every_market_off_the_scores():
    football_data._cache.clear()
    matches = _season(SEASON)
    football_data._cache_put("matches:SA:current", matches)

    report = football_data.league_report("Serie A")
    pct = {row["mercado"]: row["pct"] for row in report["markets"]}

    assert report["played"] == 10
    # Counted by hand off the ten scores above.
    assert pct["Casa"] == 50.0
    assert pct["Empate"] == 30.0
    assert pct["Fora"] == 20.0
    # The double chances are the halves added, and cannot drift from them.
    assert pct["1X"] == pct["Casa"] + pct["Empate"]
    assert pct["2X"] == pct["Fora"] + pct["Empate"]
    assert pct["Mais de 2.5 Golos"] == 60.0
    # A line and its opposite are the whole of it.
    assert pct["Mais de 2.5 Golos"] + pct["Menos de 2.5 Golos"] == 100.0
    assert pct["Ambas Marcam"] == 60.0
    assert pct["Ambas Marcam"] + pct["BTTS No"] == 100.0


def test_league_report_carries_the_goal_averages():
    football_data._cache.clear()
    football_data._cache_put("matches:SA:current", _season(SEASON))

    goals = football_data.league_report("Serie A")["goals"]

    # 16 at home and 12 away over ten games.
    assert goals["home_avg"] == 1.6
    assert goals["away_avg"] == 1.2
    assert goals["total_avg"] == 2.8


def test_form_ranks_on_points_then_goal_difference():
    rows = football_data._form_table(_season(SEASON))
    best = rows[0]

    assert best["points"] >= rows[1]["points"]
    assert len(best["run"]) == best["played"]
    assert best["points"] == best["won"] * 3 + best["drawn"]
    # Points first, then goal difference, in the order a table is read.
    for first, second in zip(rows, rows[1:]):
        assert (first["points"], first["scored"] - first["conceded"]) >= (
            second["points"],
            second["scored"] - second["conceded"],
        )


def test_form_uses_the_last_five_a_team_played_not_the_last_five_rounds():
    # Twelve games in a ring: every team has played more than five.
    rows = football_data._form_table(_season(SEASON + [(1, 1), (3, 0)]))

    for row in rows:
        assert row["played"] <= football_data.FORM_WINDOW
        assert len(row["run"]) == row["played"]


def test_league_report_survives_a_competition_with_nothing_played():
    football_data._cache.clear()
    football_data._cache_put("matches:SA:current", [])

    report = football_data.league_report("Serie A")

    assert report["played"] == 0
    assert report["form"] == []
    # No percentage is invented out of no games.
    assert all(row["pct"] is None for row in report["markets"])


def test_the_board_carries_the_whole_of_its_last_day():
    """Seven times twenty-four hours from the moment of the request cut the
    seventh day in half: asked at lunchtime, it kept that day's early kickoffs
    and dropped the evening ones. A day is either on the board or it is not."""
    original = football_data.upcoming_fixtures
    late = datetime.combine(
        datetime.now(timezone.utc).date() + timedelta(days=7),
        dt_time(20, 45),
        tzinfo=timezone.utc,
    ).strftime("%Y-%m-%dT%H:%M:%SZ")
    beyond = datetime.combine(
        datetime.now(timezone.utc).date() + timedelta(days=8),
        dt_time(12, 0),
        tzinfo=timezone.utc,
    ).strftime("%Y-%m-%dT%H:%M:%SZ")

    def fixtures(league_key, limit=100, patience=None, statuses=None, since=None):
        if league_key != "Brasileirão":
            return []
        return [
            {"fixture_id": 1, "kickoff": late, "home_id": 1,
             "home_name": "Mineiro", "away_id": 2, "away_name": "Bragantino"},
            {"fixture_id": 2, "kickoff": beyond, "home_id": 2,
             "home_name": "Santos", "away_id": 1, "away_name": "São Paulo"},
        ]

    football_data.upcoming_fixtures = fixtures
    try:
        board = football_data.matches_for_days(7)
    finally:
        football_data.upcoming_fixtures = original

    # The late kickoff of the seventh day is in; the eighth day is not.
    assert [match["fixture_id"] for match in board["matches"]] == [1]


def test_league_rates_answers_for_every_competition_at_once():
    """A board holds a dozen competitions; asking one by one would spend a
    dozen requests to say what is already computed."""
    football_data._cache.clear()
    football_data._cache_put("matches:PPL:current", _season(SEASON))
    for code in football_data.SUPPORTED_LEAGUES.values():
        if code != "PPL":
            football_data._cache_put(f"matches:{code}:current", [])

    rates = football_data.league_rates()

    # Only the competition with games played says anything.
    assert [row["league"] for row in rates["leagues"]] == ["Liga Portugal"]
    row = rates["leagues"][0]
    assert row["played"] == 10
    casa = next(m for m in row["markets"] if m["mercado"] == "Casa")
    assert (casa["jogos"], casa["pct"]) == (5, 50.0)
    # The form is left out: it is not read against a single game.
    assert "form" not in row


def test_league_rates_never_spends_a_request_at_the_provider():
    """Ten calls a minute, and the board wants one per competition: an endpoint
    that fetched would take slots from the board it is annotating. A missing
    note under a game is cheap; a missing game is not."""
    football_data._cache.clear()
    football_data._cache_put("matches:PPL:current", _season(SEASON))

    def refuse(path, params=None, patience=None):
        raise AssertionError(f"asked the provider for {path}")

    original = football_data._request
    football_data._request = refuse
    try:
        rates = football_data.league_rates()
    finally:
        football_data._request = original

    # Only what was already in hand; the rest stay quiet until the board
    # warms them.
    assert [row["league"] for row in rates["leagues"]] == ["Liga Portugal"]


def test_leagues_health_reports_every_wired_competition_without_asking():
    """Checking the connection cannot itself spend the allowance it is
    checking: a competition already read is proof enough that it works."""
    football_data._cache.clear()
    football_data._cache_put(
        "matches:PPL:current",
        _season(SEASON) + [
            {"id": 99, "status": "SCHEDULED", "utcDate": "2026-10-18T18:00:00Z",
             "homeTeam": {"id": 1, "name": "A"}, "awayTeam": {"id": 2, "name": "B"},
             "score": {"fullTime": {"home": None, "away": None}}},
        ],
    )

    def refuse(path, params=None, patience=None):
        raise AssertionError(f"asked the provider for {path}")

    original = football_data._request
    football_data._request = refuse
    try:
        health = football_data.leagues_health()
    finally:
        football_data._request = original

    rows = {row["league"]: row for row in health["leagues"]}
    # Every wired competition has a row, read or not.
    assert set(rows) == set(football_data.SUPPORTED_LEAGUES)
    assert rows["Liga Portugal"]["state"] == "lida"
    assert rows["Liga Portugal"]["played"] == 10
    assert rows["Liga Portugal"]["upcoming"] == 1
    assert rows["Liga Portugal"]["next_kickoff"] == "2026-10-18T18:00:00Z"
    # Never needed yet is not the same as broken, and does not claim to be.
    assert rows["Serie A"]["state"] == "por-ler"


def test_leagues_health_names_the_competition_the_provider_refuses():
    """The one answer a cache cannot give: a competition that fails."""
    football_data._cache.clear()

    def refuse(path, params=None, patience=None):
        raise football_data.ProviderUnavailable("A chave foi recusada.")

    original = football_data._request
    football_data._request = refuse
    try:
        health = football_data.leagues_health(probe=True)
    finally:
        football_data._request = original

    assert all(row["state"] == "falhou" for row in health["leagues"])
    assert health["leagues"][0]["detail"] == "A chave foi recusada."


class _FakeBody:
    def __init__(self, data):
        self._data = data

    def read(self):
        return self._data

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


if __name__ == "__main__":
    checks = [value for name, value in sorted(globals().items()) if name.startswith("test_")]
    for check in checks:
        check()
        print(f"ok  {check.__name__}")
    print(f"\n{len(checks)} verificações passaram")


def test_prefill_historico_pede_forma_csv_com_corte_temporal(monkeypatch):
    import fd_form

    calls = []
    monkeypatch.setattr(fd_form, "historical_form", lambda league, home, away, before: calls.append((league, home, away, before)) or {"remates_casa": 7})
    monkeypatch.setattr(fd_form, "shots_record", lambda *args, **kwargs: pytest.fail("historic forecast read current shots"))
    monkeypatch.setattr(fd_form, "corner_record", lambda *args, **kwargs: pytest.fail("historic forecast read current corners"))
    old = match(1)
    old["utcDate"] = "2026-09-10T18:30:00Z"
    target = match(2)
    target["utcDate"] = "2026-09-13T18:30:00Z"
    payload = football_data._prefill_for_match([old, target], target, "PL", before=target["utcDate"])
    assert payload["forma_csv"] == {"remates_casa": 7}
    assert calls == [("PL", "A", "B", target["utcDate"])]


def test_corte_historico_rejeita_datas_sem_garantia_de_resultado():
    before = "2026-09-13T12:00:00Z"
    same_day = match(1); same_day["utcDate"] = "2026-09-13T10:00:00Z"
    previous_day = match(2); previous_day["utcDate"] = "2026-09-12T23:30:00Z"
    older = match(3); older["utcDate"] = "2026-09-11T20:00:00Z"
    invalid = match(4); invalid["utcDate"] = "not-a-date"
    assert not football_data._played_before(same_day, before)
    assert not football_data._played_before(previous_day, before)
    assert not football_data._played_before(invalid, before)
    assert football_data._played_before(older, before)
    assert football_data._played_before(same_day, None)
