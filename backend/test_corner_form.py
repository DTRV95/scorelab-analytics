"""Que os cantos cheguem à equipa certa, ou não cheguem de todo."""

from datetime import date

import pytest

import corner_form
from corner_form import (
    corner_record,
    league_corner_averages,
    normalise,
    same_team,
    season_code,
    unmatched,
)


@pytest.fixture(autouse=True)
def cache_limpa():
    corner_form._cache.clear()
    yield
    corner_form._cache.clear()


def semear(league_code: str, linhas, epoca: str = "2627"):
    ficheiro = corner_form.LEAGUE_FILES[league_code]
    corner_form._cache[f"{ficheiro}:{epoca}"] = (float("inf"), linhas)


def jogo(casa, fora, hc, ac):
    return {"HomeTeam": casa, "AwayTeam": fora, "HC": str(hc), "AC": str(ac)}


def test_normalise_strips_what_does_not_distinguish_a_club():
    assert normalise("Atlético Madrid") == "atletico madrid"
    assert normalise("FC Porto") == "porto"
    assert normalise("Nott'm Forest") == "nottm forest"
    assert normalise("1. FC Köln") == "1 koln"


def test_the_same_club_written_two_ways_is_one_club():
    assert same_team("Man City", "Manchester City FC")
    assert same_team("Sp Lisbon", "Sporting CP")
    assert same_team("Ath Madrid", "Atlético de Madrid")
    assert same_team("M'gladbach", "Borussia Mönchengladbach")
    assert same_team("Paris SG", "Paris Saint-Germain FC")
    assert same_team("Inter", "Internazionale")
    assert same_team("Arsenal", "Arsenal FC")


def test_two_clubs_that_share_a_word_are_not_one_club():
    """O falso positivo e o que custa caro: sai o numero de outra equipa.

    Nenhum destes pode casar, e todos partilham uma palavra.
    """
    assert not same_team("Real Madrid", "Real Sociedad")
    assert not same_team("Man City", "Manchester United")
    assert not same_team("Sp Braga", "Sporting CP")
    assert not same_team("Paris FC", "Paris Saint-Germain FC")
    assert not same_team("Ath Madrid", "Athletic Club")
    assert not same_team("Milan", "Inter Milan")
    assert not same_team("", "Arsenal")


def test_a_record_counts_home_games_at_home_and_away_games_away():
    semear("PL", [
        jogo("Man City", "Arsenal", 8, 3),
        jogo("Man City", "Chelsea", 6, 5),
        jogo("Arsenal", "Man City", 4, 7),   # a casa aqui e o Arsenal
        jogo("Chelsea", "Arsenal", 5, 9),
        jogo("Everton", "Arsenal", 2, 6),
    ])

    r = corner_record("PL", "Manchester City FC", "Arsenal FC", epoca="2627")

    # O City so conta os dois em que jogou em casa.
    assert r["jogos_cantos_casa"] == 2
    assert r["cantos_casa"] == 14
    assert r["cantos_sofridos_casa"] == 8

    # O Arsenal so conta os tres em que jogou fora.
    assert r["jogos_cantos_fora"] == 3
    assert r["cantos_fora"] == 3 + 9 + 6
    assert r["cantos_sofridos_fora"] == 8 + 5 + 2


def test_recent_form_is_the_last_five_and_no_more():
    semear("PL", [jogo("Man City", f"Equipa {i}", i, 1) for i in range(1, 9)]
                 + [jogo(f"Equipa {i}", "Arsenal", 1, 2) for i in range(1, 9)])

    r = corner_record("PL", "Manchester City FC", "Arsenal FC", epoca="2627")

    assert r["jogos_cantos_casa"] == 8
    assert r["jogos_cantos_casa_rec"] == 5
    # Os ultimos cinco sao os jogos 4 a 8.
    assert r["cantos_casa_rec"] == 4 + 5 + 6 + 7 + 8


def test_a_name_that_does_not_match_gives_nothing_rather_than_a_guess():
    semear("PL", [jogo("Man City", "Arsenal", 8, 3)] * 3)

    assert corner_record("PL", "Equipa Inventada", "Arsenal FC", epoca="2627") is None
    assert corner_record("PL", "Manchester City FC", "Outra Inventada", epoca="2627") is None


def test_a_league_without_a_csv_gives_nothing():
    assert corner_record("PL", "Manchester City FC", "Arsenal FC", epoca="2627") is None
    # E as competicoes sem cantos nenhuns nem sao tentadas.
    assert corner_record("CL", "Benfica", "Porto", epoca="2627") is None


def test_rows_without_corner_columns_are_skipped_not_counted_as_zero():
    semear("PL", [
        jogo("Man City", "Arsenal", 8, 3),
        {"HomeTeam": "Man City", "AwayTeam": "Chelsea", "HC": "", "AC": ""},
        jogo("Chelsea", "Arsenal", 5, 9),
    ])

    r = corner_record("PL", "Manchester City FC", "Arsenal FC", epoca="2627")

    assert r["jogos_cantos_casa"] == 1
    assert r["cantos_casa"] == 8


def test_the_league_base_waits_until_it_knows_something():
    semear("PL", [jogo("A", "B", 6, 5)] * 20)
    assert league_corner_averages("PL", epoca="2627") is None

    semear("PL", [jogo("A", "B", 6, 5)] * 40)
    base = league_corner_averages("PL", epoca="2627")
    assert base["league_home_corners_avg"] == pytest.approx(6.0)
    assert base["league_away_corners_avg"] == pytest.approx(5.0)


def test_what_did_not_match_is_counted_and_not_swallowed():
    semear("PL", [jogo("Man City", "Arsenal", 8, 3)])

    faltam = unmatched("PL", ["Manchester City FC", "Arsenal FC", "Equipa Inventada"], epoca="2627")

    assert faltam == ["Equipa Inventada"]


def test_the_season_code_turns_over_in_july():
    assert season_code(date(2026, 12, 2)) == "2627"
    assert season_code(date(2027, 5, 20)) == "2627"
    assert season_code(date(2027, 7, 1)) == "2728"
    assert season_code(date(2026, 6, 30)) == "2526"
