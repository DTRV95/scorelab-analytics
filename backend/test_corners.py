"""O que os cantos tem de continuar a dizer.

Os numeros de referencia sao os 23 641 jogos do fd_match, e estao escritos no
cabecalho de corners.py. Um teste que nao bata com eles quer dizer que o
modelo deixou de reproduzir o que foi medido.
"""

from dataclasses import dataclass

import pytest

from corners import (
    CORNER_DISPERSION_K,
    CORNER_SHRINK,
    CORNER_TOTAL_MAX,
    CORNER_TOTAL_MIN,
    LEAGUE_AWAY_CORNERS_AVG,
    LEAGUE_HOME_CORNERS_AVG,
    corner_forecast,
    corner_total_standard_error,
    corner_probabilities,
    estimate_corner_lambdas,
    has_corner_data,
    negative_binomial_pmf,
    shrink_towards_league_corners,
)

BASE_LIGA = LEAGUE_HOME_CORNERS_AVG + LEAGUE_AWAY_CORNERS_AVG


@dataclass
class Jogo:
    jogos_casa: int = 10
    cantos_casa: int = 54
    cantos_sofridos_casa: int = 45
    jogos_casa_rec: int = 5
    cantos_casa_rec: int = 27
    cantos_sofridos_casa_rec: int = 22
    jogos_fora: int = 10
    cantos_fora: int = 45
    cantos_sofridos_fora: int = 54
    jogos_fora_rec: int = 5
    cantos_fora_rec: int = 22
    cantos_sofridos_fora_rec: int = 27
    shrinkage_matches: float = 6.0


def test_an_average_match_reproduces_the_measured_rates():
    """64.00 / 52.12 / 40.55 em 23 641 jogos. O modelo tem de os devolver."""
    probs = corner_probabilities(LEAGUE_HOME_CORNERS_AVG, LEAGUE_AWAY_CORNERS_AVG)

    assert probs["Mais de 8.5 Cantos"] == pytest.approx(64.00, abs=0.3)
    assert probs["Mais de 9.5 Cantos"] == pytest.approx(52.12, abs=0.3)
    assert probs["Mais de 10.5 Cantos"] == pytest.approx(40.55, abs=0.3)


def test_the_lines_are_complementary_and_ordered():
    probs = corner_probabilities(6.2, 5.1)

    for linha in ("8.5", "9.5", "10.5"):
        soma = probs[f"Mais de {linha} Cantos"] + probs[f"Menos de {linha} Cantos"]
        assert soma == pytest.approx(100.0, abs=0.01)

    assert (
        probs["Mais de 8.5 Cantos"]
        > probs["Mais de 9.5 Cantos"]
        > probs["Mais de 10.5 Cantos"]
    )


def test_corners_are_wider_than_a_poisson():
    """A variancia dos cantos (11.60) e maior que a media (9.90).

    Tratados como Poisson, "Mais de 10.5" num jogo medio sairia uns dois
    pontos ao lado, e e nas pontas que isso cobra caro.
    """
    pmf = negative_binomial_pmf(9.90, CORNER_DISPERSION_K, 30)

    assert sum(pmf) == pytest.approx(1.0, abs=1e-4)

    media = sum(i * p for i, p in enumerate(pmf))
    variancia = sum((i - media) ** 2 * p for i, p in enumerate(pmf))

    assert media == pytest.approx(9.90, abs=0.01)
    assert variancia > media
    assert variancia == pytest.approx(9.90 + 9.90**2 / CORNER_DISPERSION_K, abs=0.05)


def test_shrinking_keeps_the_ratio_between_the_sides():
    for casa, fora in [(4.0, 3.0), (5.43, 4.47), (7.0, 5.5), (8.5, 6.5)]:
        novo_casa, novo_fora = shrink_towards_league_corners(casa, fora, BASE_LIGA)
        assert novo_casa / novo_fora == pytest.approx(casa / fora, rel=1e-9)


def test_shrinking_keeps_only_the_measured_share_of_the_deviation():
    """38% do desvio sobrevive, o resto e ruido de cinco a dezanove jogos."""
    total = 13.0
    novo = sum(shrink_towards_league_corners(total * 0.55, total * 0.45, BASE_LIGA))

    esperado = BASE_LIGA + CORNER_SHRINK * (total - BASE_LIGA)
    assert novo == pytest.approx(esperado, abs=1e-9)

    # Um jogo que ja esta na base da liga nao se mexe.
    parado = sum(shrink_towards_league_corners(BASE_LIGA / 2, BASE_LIGA / 2, BASE_LIGA))
    assert parado == pytest.approx(BASE_LIGA, abs=1e-9)


def test_shrinking_follows_the_league_and_not_a_fixed_number():
    """Os cantos andam entre 9.5 e 10.2 por epoca, sem tendencia.

    Uma constante fixa deixava o modelo dois pontos percentuais alto nas
    epocas baixas. Encolher para a base da liga segue a epoca sozinho.
    """
    liga_baixa, liga_alta = 9.0, 11.0
    jogo = (6.5, 5.5)

    baixa = sum(shrink_towards_league_corners(*jogo, liga_baixa))
    alta = sum(shrink_towards_league_corners(*jogo, liga_alta))

    assert baixa < alta
    assert baixa == pytest.approx(liga_baixa + CORNER_SHRINK * (12.0 - liga_baixa), abs=1e-9)
    assert alta == pytest.approx(liga_alta + CORNER_SHRINK * (12.0 - liga_alta), abs=1e-9)


def test_a_balanced_match_lands_on_the_league_average():
    casa, fora = estimate_corner_lambdas(Jogo())

    assert casa + fora == pytest.approx(BASE_LIGA, abs=0.6)
    assert casa > fora


def test_a_corner_heavy_match_is_pulled_back_but_still_leads():
    """Duas equipas de muitos cantos continuam acima da media, so que menos."""
    pesado = Jogo(
        cantos_casa=90, cantos_sofridos_casa=80, cantos_casa_rec=45,
        cantos_sofridos_casa_rec=40, cantos_fora=80, cantos_sofridos_fora=90,
        cantos_fora_rec=40, cantos_sofridos_fora_rec=45,
    )
    total = sum(estimate_corner_lambdas(pesado))

    assert total > BASE_LIGA
    # E nao vai perto do que a forma crua diria, que passa de 20.
    assert total <= CORNER_TOTAL_MAX + 1e-9


def test_the_forecast_does_not_leave_the_range_that_was_measured():
    """Nos 23 641 jogos o total encolhido vive entre 8.5 e 11.7.

    Fora disso a recta extrapola, e um jogo inventado com nove cantos por
    jogo dos dois lados pedia 14 sem haver um unico jogo real para o
    confirmar.
    """
    absurdo_alto = Jogo(
        cantos_casa=140, cantos_sofridos_casa=140, cantos_casa_rec=70,
        cantos_sofridos_casa_rec=70, cantos_fora=140, cantos_sofridos_fora=140,
        cantos_fora_rec=70, cantos_sofridos_fora_rec=70,
    )
    assert sum(estimate_corner_lambdas(absurdo_alto)) == pytest.approx(
        CORNER_TOTAL_MAX, abs=1e-9
    )

    absurdo_baixo = Jogo(
        cantos_casa=5, cantos_sofridos_casa=5, cantos_casa_rec=2,
        cantos_sofridos_casa_rec=2, cantos_fora=5, cantos_sofridos_fora=5,
        cantos_fora_rec=2, cantos_sofridos_fora_rec=2,
    )
    assert sum(estimate_corner_lambdas(absurdo_baixo)) >= CORNER_TOTAL_MIN - 1e-9

    # E dentro da faixa com jogos nenhum limite pega.
    assert CORNER_TOTAL_MIN < sum(estimate_corner_lambdas(Jogo())) < CORNER_TOTAL_MAX


def test_without_corner_history_nothing_is_claimed():
    """Devolver a base da liga para toda a gente e fingir que se sabe."""
    assert has_corner_data(Jogo()) is True

    @dataclass
    class SemCantos:
        jogos_casa: int = 10
        jogos_fora: int = 10

    assert has_corner_data(SemCantos()) is False


def test_the_forecast_carries_the_lambdas_it_used():
    previsao = corner_forecast(Jogo())

    assert previsao["total_cantos_esperados"] == pytest.approx(
        previsao["lambda_cantos_casa"] + previsao["lambda_cantos_fora"], abs=0.02
    )
    assert "Mais de 9.5 Cantos" in previsao["mercados"]


def test_the_band_widens_when_there_are_fewer_games():
    """Dez jogos sabem mais que tres, e a banda tem de o dizer."""
    def largura(jogos: int) -> float:
        por_jogo_casa, por_jogo_fora = 5.4, 4.5
        jogo = Jogo(
            jogos_casa=jogos, jogos_casa_rec=jogos,
            cantos_casa=round(por_jogo_casa * jogos),
            cantos_sofridos_casa=round(por_jogo_fora * jogos),
            cantos_casa_rec=round(por_jogo_casa * jogos),
            cantos_sofridos_casa_rec=round(por_jogo_fora * jogos),
            jogos_fora=jogos, jogos_fora_rec=jogos,
            cantos_fora=round(por_jogo_fora * jogos),
            cantos_sofridos_fora=round(por_jogo_casa * jogos),
            cantos_fora_rec=round(por_jogo_fora * jogos),
            cantos_sofridos_fora_rec=round(por_jogo_casa * jogos),
        )
        m = corner_forecast(jogo)["mercados"]["Mais de 9.5 Cantos"]
        return m["max_pct"] - m["min_pct"]

    assert largura(3) > largura(10) > largura(25) > 0


def test_the_band_brackets_the_forecast():
    for mercado in corner_forecast(Jogo())["mercados"].values():
        assert mercado["min_pct"] <= mercado["probabilidade_pct"] <= mercado["max_pct"]


def test_the_board_schema_does_not_drop_the_corner_fields():
    """Um campo que o esquema nao conhece sai do motor e nao chega a pagina.

    Ja tinha acontecido com league_pct e edge_pp, esta escrito no proprio
    schemas.py, e voltou a acontecer com os cantos: os mercados apareciam no
    quadro e o total esperado nao, porque ProbabilityBoardMatch nao o
    declarava. O FastAPI deita fora o que o modelo de resposta nao tem, sem
    erro nenhum.

    Este teste passa uma linha do quadro pelo esquema e exige que os campos
    de cantos sobrevivam a ida e volta.
    """
    from schemas import ProbabilityBoardMatch

    linha = {
        "fixture_id": 1,
        "league": "Premier League",
        "home_name": "Arsenal",
        "away_name": "Tottenham",
        "kickoff": None,
        "headline_market": "Casa",
        "headline_pct": 55.0,
        "amostra_pct": 60.0,
        "amostra_label": "Média",
        "lambda_casa": 1.6,
        "lambda_fora": 1.1,
        "total_golos_esperados": 2.7,
        "total_cantos_esperados": 9.47,
        "lambda_cantos_casa": 5.13,
        "lambda_cantos_fora": 4.34,
        "mercados": [
            {
                "mercado": "Mais de 9.5 Cantos",
                "grupo": "Cantos",
                "probabilidade_pct": 47.1,
                "min_pct": 40.0,
                "max_pct": 54.0,
            }
        ],
    }

    saida = ProbabilityBoardMatch(**linha).model_dump()

    assert saida["total_cantos_esperados"] == pytest.approx(9.47)
    assert saida["lambda_cantos_casa"] == pytest.approx(5.13)
    assert saida["lambda_cantos_fora"] == pytest.approx(4.34)
    assert saida["mercados"][0]["grupo"] == "Cantos"

    # E um jogo sem cantos passa na mesma, com os campos a nulo.
    sem = dict(linha)
    for campo in ("total_cantos_esperados", "lambda_cantos_casa", "lambda_cantos_fora"):
        sem.pop(campo)
    assert ProbabilityBoardMatch(**sem).model_dump()["total_cantos_esperados"] is None


def test_settling_a_corner_line_reads_the_same_lines_it_predicts():
    """Uma linha nao pode querer dizer uma coisa prevista e outra conferida."""
    from corners import CORNER_LINES, corner_probabilities, settle_corner_markets

    previstos = set(corner_probabilities(5.4, 4.5))
    conferidos = set(settle_corner_markets(6, 4))
    assert previstos == conferidos

    # 10 cantos: passa o 8.5 e o 9.5, nao passa o 10.5.
    r = settle_corner_markets(6, 4)
    assert r["Mais de 8.5 Cantos"] is True
    assert r["Mais de 9.5 Cantos"] is True
    assert r["Mais de 10.5 Cantos"] is False

    # E o avesso de cada uma e sempre o avesso.
    for linha in CORNER_LINES:
        assert r[f"Mais de {linha} Cantos"] is not r[f"Menos de {linha} Cantos"]


def test_a_line_exactly_on_the_number_cannot_happen_but_is_handled():
    """As linhas sao .5 de propósito: nunca ha empate com a linha."""
    from corners import settle_corner_markets

    assert settle_corner_markets(5, 4)["Mais de 8.5 Cantos"] is True   # 9
    assert settle_corner_markets(4, 4)["Mais de 8.5 Cantos"] is False  # 8
    assert settle_corner_markets(0, 0)["Menos de 8.5 Cantos"] is True
