"""Statistical integrity tests for the analysis engine.

Run with `pytest` or directly: `python test_model.py`.

These lock in properties that are easy to break silently and expensive to
notice in production, because a biased model still returns confident-looking
numbers.
"""

import math

import pytest

from schemas import AnalyzeRequest
import model
from model import (
    CALIBRATION_INTERCEPT,
    CALIBRATION_SLOPE,
    GOALS_ANCHOR_GLOBAL,
    GOALS_ANCHOR_LEAGUE_SHARE,
    GOALS_SHRINK_SLOPE,
    GOALS_TOTAL_MAX,
    GOALS_TOTAL_MIN,
    MARKET_CALIBRATION,
    MIN_HEADLINE_PCT,
    analisar_jogo,
    calibrate_distributions,
    calibrate_pct,
    estimate_lambdas,
    pair_shift,
    pick_headline_market,
    probabilidades_jogo,
    settle_markets,
    shrink_towards_average_total,
    weighted_rate,
)

LEAGUE_HOME = 1.49
LEAGUE_AWAY = 1.21
LEAGUE_TOTAL = LEAGUE_HOME + LEAGUE_AWAY

BASE_ODDS = dict(
    odd_mais_25=1.90,
    odd_menos_25=1.90,
    odd_mais_35=2.80,
    odd_menos_35=1.40,
    odd_ambas_marcam=1.80,
    odd_ambas_nao_marcam=1.95,
    odd_casa=2.00,
    odd_empate=3.40,
    odd_fora=3.80,
)


def average_match(games: int, **overrides) -> AnalyzeRequest:
    """Two teams performing exactly at the league baseline."""
    recent = min(games, 5)
    payload = dict(
        equipa_casa="A",
        equipa_fora="B",
        liga="L",
        jogos_casa=games,
        golos_marcados_casa=round(LEAGUE_HOME * games),
        golos_sofridos_casa=round(LEAGUE_AWAY * games),
        jogos_casa_rec=recent,
        golos_marcados_casa_rec=round(LEAGUE_HOME * recent),
        golos_sofridos_casa_rec=round(LEAGUE_AWAY * recent),
        jogos_fora=games,
        golos_marcados_fora=round(LEAGUE_AWAY * games),
        golos_sofridos_fora=round(LEAGUE_HOME * games),
        jogos_fora_rec=recent,
        golos_marcados_fora_rec=round(LEAGUE_AWAY * recent),
        golos_sofridos_fora_rec=round(LEAGUE_HOME * recent),
        banca=1000,
        fracao_kelly=0.25,
        league_home_goals_avg=LEAGUE_HOME,
        league_away_goals_avg=LEAGUE_AWAY,
        dixon_coles_rho=-0.08,
        shrinkage_matches=6,
        **BASE_ODDS,
    )
    payload.update(overrides)
    return AnalyzeRequest(**payload)


def test_average_teams_predict_an_average_scoreline():
    """The regression that shipped a -27% goals bias: a small sample must not
    drag expected goals towards zero, only towards the league average."""
    for games in (3, 5, 9, 12, 20, 30):
        home, away = estimate_lambdas(average_match(games))
        total = home + away
        deviation = abs(total / LEAGUE_TOTAL - 1)
        assert deviation < 0.06, (
            f"{games} games: expected ~{LEAGUE_TOTAL:.2f} goals, got {total:.2f} "
            f"({deviation * 100:.1f}% off)"
        )


def test_average_match_markets_are_not_skewed_to_unders():
    """O chão volta a 48, porque já não há nada a desculpar.

    Um jogo exactamente médio tem lambda 2,63, e a Poisson desse lambda dá
    49,0% de mais de 2.5. O modelo dá 54,0%.

    Este chão conta a história toda em três números. Esteve em 44. Desceu
    para 42 quando a correcção por mercado era a única que havia e o
    jogo-tipo saía em 43,9%. Ficou em 42 com o encolhimento do total, que o
    levou a 45,3% — ainda baixo, porque a correcção estava a ser feita duas
    vezes e isso ficou escrito em vez de escondido. Fechada a dupla
    correcção, o jogo-tipo dá 54,0% e o chão pode subir para 48.

    Um chão que se baixa para o teste passar é um teste que deixou de
    guardar alguma coisa. Este subiu quando o defeito que o obrigava a
    descer foi resolvido, que é a única razão decente para mexer num.

    O que guarda continua a ser a regressão que arrastava os golos para
    zero. 54% não é zero; 30% seria."""
    result = analisar_jogo(average_match(9))
    probs = {m["mercado"]: m["prob_usada_pct"] for m in result["mercados"]}

    assert 48 <= probs["Mais de 2.5 Golos"] <= 60, probs["Mais de 2.5 Golos"]
    assert 46 <= probs["Ambas Marcam"] <= 62, probs["Ambas Marcam"]


def test_shrinking_the_total_keeps_the_ratio_between_the_sides():
    """A razão entre as equipas é a parte que o modelo acerta, e não se mexe.

    Encolher cada lado em separado piora o 1X2 (Brier 0,61883 contra 0,61805
    de não corrigir nada, em 5 952 jogos fora da amostra). Escalar os dois
    pelo mesmo factor melhora-o (0,61777). A diferença entre as duas coisas é
    exactamente esta razão.
    """
    for home, away in [(0.6, 0.4), (1.0, 0.8), (1.45, 1.15), (2.0, 1.5), (3.2, 2.6)]:
        novo_home, novo_away = shrink_towards_average_total(home, away)
        assert novo_home / novo_away == pytest.approx(home / away, rel=1e-9)


def test_shrinking_the_total_pulls_towards_the_rate_that_happens():
    """Sem liga nenhuma, a âncora é a média de todos os campeonatos.

    2,762, e os 24 568 jogos marcaram 2,761 de média. O parâmetro não foi
    escolhido para lá cair: saiu da verosimilhança e caiu.
    """
    ancora = GOALS_ANCHOR_GLOBAL
    assert ancora == pytest.approx(2.761, abs=0.01)

    # Um jogo de muitos golos desce, um de poucos sobe, e a âncora fica.
    alto = sum(shrink_towards_average_total(2.4, 1.8))
    assert 4.2 > alto > ancora

    baixo = sum(shrink_towards_average_total(1.0, 0.8))
    assert 1.8 <= baixo < ancora

    parado = sum(shrink_towards_average_total(ancora / 2, ancora / 2))
    assert parado == pytest.approx(ancora, abs=1e-9)


def test_the_anchor_follows_the_league_most_of_the_way():
    """A Bundesliga marca 3,17 e o Championship 2,55. Não é o mesmo jogo.

    Com a âncora fixa no meio, o modelo saía 5,9 pontos abaixo no Over 2.5 da
    Bundesliga, contra uma margem de 3,6 nesses 711 jogos — passa a própria
    margem. Agora a âncora anda 70% do caminho até à base da liga.
    """
    jogo = (1.6, 1.3)

    alta = sum(shrink_towards_average_total(*jogo, 3.17))
    baixa = sum(shrink_towards_average_total(*jogo, 2.55))
    sem_liga = sum(shrink_towards_average_total(*jogo))

    assert alta > sem_liga > baixa

    # Setenta por cento do caminho, e não cem: a base da liga é ela própria
    # estimada, e no início da época é quase só o prior.
    esperado_alto = GOALS_ANCHOR_GLOBAL + GOALS_ANCHOR_LEAGUE_SHARE * (3.17 - GOALS_ANCHOR_GLOBAL)
    assert sum(shrink_towards_average_total(esperado_alto / 2, esperado_alto / 2, 3.17)) == pytest.approx(
        esperado_alto, abs=1e-9
    )

    # Uma liga que marca exactamente a média global não desvia nada.
    assert sum(shrink_towards_average_total(*jogo, GOALS_ANCHOR_GLOBAL)) == pytest.approx(
        sem_liga, abs=1e-9
    )


def test_shrinking_the_total_does_not_extrapolate_past_what_was_measured():
    """O alvo encolhido vive entre 1,885 e 4,013. Fora disso, travão.

    Os limites deste ficheiro deixam o lambda descer a 0,15 por lado e subir
    a 7,2 no total — faixas onde não há um único jogo real para dizer se a
    recta ainda vale.
    """
    # Em baixo o travão nem chega a pegar: com declive 0,34 o proprio
    # formato ja limita, e 0,30 de total sai em 1,92.
    muito_baixo = sum(shrink_towards_average_total(0.15, 0.15))
    assert GOALS_TOTAL_MIN <= muito_baixo < 2.0

    # Em cima pega: 7,2 de total pediria 4,27 e fica em 4,1.
    muito_alto = sum(shrink_towards_average_total(3.8, 3.4))
    assert muito_alto == pytest.approx(GOALS_TOTAL_MAX, abs=1e-9)

    # E com a liga mais goleadora empurrada para o limite, continua travado.
    assert sum(shrink_towards_average_total(3.8, 3.4, 3.65)) == pytest.approx(
        GOALS_TOTAL_MAX, abs=1e-9
    )

    # E dentro da faixa com jogos nenhum travão pega, com liga ou sem ela.
    for total in (1.6, 2.0, 2.6, 3.5, 4.6):
        for liga in (None, 2.55, 2.76, 3.17):
            alvo = sum(shrink_towards_average_total(total / 2, total / 2, liga))
            assert GOALS_TOTAL_MIN < alvo < GOALS_TOTAL_MAX


def test_complementary_markets_sum_to_one():
    result = analisar_jogo(average_match(9))
    probs = {m["mercado"]: m["prob_usada_pct"] for m in result["mercados"]}

    for a, b in (
        ("Mais de 2.5 Golos", "Menos de 2.5 Golos"),
        ("Mais de 3.5 Golos", "Menos de 3.5 Golos"),
        ("Ambas Marcam", "BTTS No"),
    ):
        assert abs(probs[a] + probs[b] - 100) < 0.5, (a, b)

    outcomes = probs["Casa"] + probs["Empate"] + probs["Fora"]
    assert abs(outcomes - 100) < 0.5, outcomes


def test_a_fair_book_leaves_no_edge():
    """Priced against its own probabilities, the model must find nothing."""
    result = analisar_jogo(average_match(9))
    probs = {m["mercado"]: m["prob_usada_pct"] / 100 for m in result["mercados"]}

    priced = analisar_jogo(
        average_match(
            9,
            odd_mais_25=1 / probs["Mais de 2.5 Golos"],
            odd_menos_25=1 / probs["Menos de 2.5 Golos"],
            odd_mais_35=1 / probs["Mais de 3.5 Golos"],
            odd_menos_35=1 / probs["Menos de 3.5 Golos"],
            odd_ambas_marcam=1 / probs["Ambas Marcam"],
            odd_ambas_nao_marcam=1 / probs["BTTS No"],
            odd_casa=1 / probs["Casa"],
            odd_empate=1 / probs["Empate"],
            odd_fora=1 / probs["Fora"],
        )
    )

    for market in priced["mercados"]:
        if market["odd"] <= 1:
            continue
        assert abs(market["value_bet_pct"]) < 1.5, market
        assert market["decisao"] != "Apostar", market


def test_an_efficient_book_with_margin_is_never_bet_into():
    result = analisar_jogo(average_match(9))
    probs = {m["mercado"]: m["prob_usada_pct"] / 100 for m in result["mercados"]}

    for margin in (0.03, 0.05, 0.08):
        price = lambda p: round((1 / p) / (1 + margin), 2)  # noqa: E731
        priced = analisar_jogo(
            average_match(
                9,
                odd_mais_25=price(probs["Mais de 2.5 Golos"]),
                odd_menos_25=price(probs["Menos de 2.5 Golos"]),
                odd_mais_35=price(probs["Mais de 3.5 Golos"]),
                odd_menos_35=price(probs["Menos de 3.5 Golos"]),
                odd_ambas_marcam=price(probs["Ambas Marcam"]),
                odd_ambas_nao_marcam=price(probs["BTTS No"]),
                odd_casa=price(probs["Casa"]),
                odd_empate=price(probs["Empate"]),
                odd_fora=price(probs["Fora"]),
            )
        )
        bets = [m for m in priced["mercados"] if m["decisao"] == "Apostar"]
        assert not bets, (margin, bets)


def test_thin_samples_are_not_bet_on():
    for games in (0, 2, 4):
        result = analisar_jogo(average_match(games))
        bets = [m for m in result["mercados"] if m["decisao"] == "Apostar"]
        assert not bets, (games, bets)


def test_heuristic_nudges_fade_at_the_extremes():
    """The nudge must shrink as a market approaches certainty.

    Unchecked, a +10 point nudge once turned a 90% market into 99%, i.e. odds
    of 1.01. Near the extremes the underlying estimate is least reliable, so
    that is exactly where a heuristic should hold back.
    """
    big_nudge = 0.10

    coin_flip = pair_shift(0.50, big_nudge) - 0.50
    near_certain = pair_shift(0.95, big_nudge) - 0.95

    assert coin_flip > 0.08, coin_flip
    assert near_certain < 0.02, near_certain
    assert pair_shift(0.97, big_nudge) <= 0.98
    assert pair_shift(0.03, -big_nudge) >= 0.02


def test_recent_form_moves_the_forecast_without_dominating_it():
    """Five games are mostly noise: they may tilt the forecast, not rewrite it."""
    normal = estimate_lambdas(average_match(12))[0]

    hot = estimate_lambdas(average_match(12, golos_marcados_casa_rec=15))[0]
    cold = estimate_lambdas(average_match(12, golos_marcados_casa_rec=0))[0]

    assert hot > normal > cold, (cold, normal, hot)
    assert hot / normal < 1.30, f"hot streak moved the forecast {hot / normal:.2f}x"
    assert cold / normal > 0.75, f"cold streak moved the forecast {cold / normal:.2f}x"


def test_book_margin_is_measured():
    cheap = analisar_jogo(
        average_match(9, odd_casa=2.10, odd_empate=3.60, odd_fora=4.05)
    )
    expensive = analisar_jogo(
        average_match(
            9,
            odd_casa=1.85,
            odd_empate=3.10,
            odd_fora=3.40,
            odd_mais_25=1.75,
            odd_menos_25=1.80,
            odd_ambas_marcam=1.70,
            odd_ambas_nao_marcam=1.85,
        )
    )
    assert cheap["margem_casa_pct"] < expensive["margem_casa_pct"]
    assert expensive["margem_casa_pct"] > 6


def test_probability_view_needs_no_odds_and_manufactures_no_decision():
    """The odds-free view must never carry a value, a stake or a decision —
    only what the model expects to happen."""
    result = probabilidades_jogo(average_match(9))

    assert result["mercados"], "expected at least one market"
    for market in result["mercados"]:
        assert set(market.keys()) == {"mercado", "grupo", "probabilidade_pct", "min_pct", "max_pct"}
        assert market["min_pct"] <= market["probabilidade_pct"] <= market["max_pct"]


def test_probability_view_markets_sum_to_one():
    probs = {
        m["mercado"]: m["probabilidade_pct"] for m in probabilidades_jogo(average_match(9))["mercados"]
    }

    for a, b in (
        ("Mais de 2.5 Golos", "Menos de 2.5 Golos"),
        ("Mais de 3.5 Golos", "Menos de 3.5 Golos"),
        ("Ambas Marcam", "BTTS No"),
    ):
        assert abs(probs[a] + probs[b] - 100) < 0.5, (a, b)

    assert abs(probs["Casa"] + probs["Empate"] + probs["Fora"] - 100) < 0.5


def test_probability_view_agrees_with_the_priced_analysis():
    """Both views are built on the same forecast, so a shared market must read
    the same whether or not odds were ever supplied."""
    priced = {m["mercado"]: m["prob_usada_pct"] for m in analisar_jogo(average_match(9))["mercados"]}
    pure = {m["mercado"]: m["probabilidade_pct"] for m in probabilidades_jogo(average_match(9))["mercados"]}

    for market in pure:
        assert abs(pure[market] - priced[market]) < 3.0, (market, pure[market], priced[market])


def test_probability_view_sample_confidence_reflects_the_evidence():
    thin = probabilidades_jogo(average_match(2))
    solid = probabilidades_jogo(average_match(20))

    assert thin["amostra_pct"] < solid["amostra_pct"]
    assert thin["amostra_label"] == "Baixa"
    assert solid["amostra_label"] == "Alta"


def test_probability_view_includes_the_double_chance_and_goals_combos():
    """Same combos analisar_jogo prices for a bookmaker's combo market —
    the odds-free view should read them too, not just the base markets."""
    mercados = {m["mercado"]: m for m in probabilidades_jogo(average_match(9))["mercados"]}
    combos = (
        "1X e Menos de 3.5 Golos",
        "2X e Menos de 3.5 Golos",
        "1X e Mais de 1.5 Golos",
        "2X e Mais de 1.5 Golos",
    )

    for market in combos:
        assert market in mercados, market
        assert mercados[market]["grupo"] == "Combinados"
        assert 0 <= mercados[market]["probabilidade_pct"] <= 100


def test_headline_market_is_the_single_highest_probability():
    """The headline is simply whichever market is most likely to happen —
    1X/2X and the double-chance-plus-goals combos are eligible too, since
    they're real markets a bettor can back like any other."""
    mercados = probabilidades_jogo(average_match(9))["mercados"]
    headline = pick_headline_market(mercados)

    assert headline["probabilidade_pct"] == max(
        m["probabilidade_pct"] for m in mercados
    )


def test_headline_market_is_the_strongest_real_signal():
    lopsided = average_match(
        12,
        golos_marcados_casa=40,
        golos_sofridos_casa=2,
        golos_marcados_casa_rec=18,
        golos_sofridos_casa_rec=0,
    )
    mercados = probabilidades_jogo(lopsided)["mercados"]
    headline = pick_headline_market(mercados)

    assert headline["probabilidade_pct"] == max(
        m["probabilidade_pct"] for m in mercados
    )


def test_settlement_reads_a_home_win():
    settled = settle_markets(2, 0)

    assert settled["Casa"] is True
    assert settled["Empate"] is False
    assert settled["Fora"] is False
    assert settled["1X"] is True
    assert settled["2X"] is False
    assert settled["Ambas Marcam"] is False
    assert settled["BTTS No"] is True
    assert settled["Menos de 2.5 Golos"] is True
    assert settled["Mais de 2.5 Golos"] is False


def test_settlement_needs_both_halves_of_a_combo():
    # 0-1: under 3.5 landed, but the 1X half did not.
    assert settle_markets(0, 1)["1X e Menos de 3.5 Golos"] is False
    assert settle_markets(0, 1)["2X e Menos de 3.5 Golos"] is True
    # 3-2: the 1X half landed, but five goals is over the line.
    assert settle_markets(3, 2)["1X e Menos de 3.5 Golos"] is False
    assert settle_markets(3, 2)["1X e Mais de 1.5 Golos"] is True


def test_settlement_covers_every_market_the_model_forecasts():
    settled = settle_markets(1, 1)

    for market_name, _group in model.PROBABILITY_MARKETS:
        assert market_name in settled, market_name


def test_settlement_survives_a_score_off_the_grid():
    """A freak result must not be folded back onto the simulation grid: 12-11
    clamped to 10-10 would turn a home win into a draw."""
    settled = settle_markets(model.MAX_GOALS + 2, model.MAX_GOALS + 1)

    assert settled["Casa"] is True
    assert settled["Empate"] is False
    assert settled["Mais de 3.5 Golos"] is True


def test_a_cheaper_simulation_lands_on_the_same_forecast():
    """Scoring a season runs fewer iterations per match. The means it reports
    have to be the same forecast, only rougher, or the measurement would be of
    a different model than the one the board shows."""
    data = average_match(9)

    full = probabilidades_jogo(data)
    cheap = probabilidades_jogo(data, iterations=2_000)

    full_by_market = {m["mercado"]: m["probabilidade_pct"] for m in full["mercados"]}
    for market in cheap["mercados"]:
        assert abs(market["probabilidade_pct"] - full_by_market[market["mercado"]]) < 3.0


def test_calibration_pulls_a_forecast_back_to_what_it_delivered():
    """Measured over 1 109 forecasts: what the model called at 84% landed 63%
    of the time, and what it called at 26% landed 30%."""
    assert calibrate_pct(84) < 84
    assert calibrate_pct(90) < calibrate_pct(95) < 90
    # Under a half it was the other way round: too shy, not too bold.
    assert calibrate_pct(25) > 25
    assert calibrate_pct(17) > 17
    # Order is never touched: a surer market stays the surer market.
    assert calibrate_pct(60) < calibrate_pct(70) < calibrate_pct(80)


def test_calibration_never_manufactures_certainty():
    assert 0 < calibrate_pct(0) < 5
    assert 95 < calibrate_pct(100) < 100


def test_calibrated_markets_still_agree_with_each_other():
    """Fifteen markets put through the curve one by one come out incoherent:
    the three results stop adding to one and the halves of a two-way market
    stop being each other's remainder."""
    probs = {
        m["mercado"]: m["probabilidade_pct"]
        for m in probabilidades_jogo(average_match(12))["mercados"]
    }

    assert abs(probs["Casa"] + probs["Empate"] + probs["Fora"] - 100) < 0.5
    assert abs(probs["1X"] - (probs["Casa"] + probs["Empate"])) < 0.5
    assert abs(probs["2X"] - (probs["Fora"] + probs["Empate"])) < 0.5
    assert abs(probs["Mais de 2.5 Golos"] + probs["Menos de 2.5 Golos"] - 100) < 0.5
    assert abs(probs["Ambas Marcam"] + probs["BTTS No"] - 100) < 0.5

    # A combination can never be likelier than the halves it is made of.
    assert probs["1X e Menos de 3.5 Golos"] <= probs["1X"] + 0.5
    assert probs["1X e Menos de 3.5 Golos"] <= probs["Menos de 3.5 Golos"] + 0.5
    assert probs["2X e Mais de 1.5 Golos"] <= probs["2X"] + 0.5


def test_calibration_moves_the_interval_with_the_middle():
    for market in probabilidades_jogo(average_match(12))["mercados"]:
        assert market["min_pct"] <= market["probabilidade_pct"] <= market["max_pct"]


def test_calibration_leaves_a_forecast_it_has_nothing_to_say_about():
    """The curve crosses the diagonal where the model was right: around there
    a forecast comes out as it went in."""
    distributions = {"X": (0.46, 0.40, 0.52)}
    moved = calibrate_distributions(distributions)["X"]

    assert abs(moved[0] - 0.46) < 0.02


def test_each_market_carries_its_own_measured_bias():
    """O desvio de cada mercado leva ao alvo que esse mercado tem mesmo.

    O que entra é o valor que a cadeia produz ANTES do desvio; o que sai é a
    taxa observada.

    Os três de golos mudaram de sentido quando a dupla correcção foi
    fechada. Antes do encolhimento do λ eram negativos, porque corrigiam um
    modelo que dizia golos a mais; depois dele passaram a positivos, porque
    o encolhimento passou a dizer golos a menos. Os alvos aqui vêm da cadeia
    inteira medida em 6 877 jogos fora da amostra, e não de uma média solta.

    O trio do resultado não mudou: renormalizado está dentro da própria
    margem (+0,83 contra 1,19; -0,44 contra 1,05; -0,39 contra 1,12).
    """
    # O valor cru que a curva global transforma em cada média medida.
    def raw(target: float) -> float:
        z = math.log(target / (1 - target))
        return 100 / (1 + math.exp(-((z - CALIBRATION_INTERCEPT) / CALIBRATION_SLOPE)))

    # O resultado estava certo a um ponto e meio: mexe-se pouco.
    assert calibrate_pct(raw(0.390), "Casa") == pytest.approx(43.4, abs=0.5)
    assert calibrate_pct(raw(0.279), "Empate") == pytest.approx(25.3, abs=0.5)
    assert calibrate_pct(raw(0.325), "Fora") == pytest.approx(31.3, abs=0.5)

    # Os golos liam seis a nove pontos ABAIXO depois do encolhimento, e os
    # desvios levam-nos ao que acontece.
    assert calibrate_pct(raw(0.4792), "Mais de 2.5 Golos") == pytest.approx(53.5, abs=0.5)
    assert calibrate_pct(raw(0.3362), "Mais de 3.5 Golos") == pytest.approx(30.9, abs=0.5)
    assert calibrate_pct(raw(0.4860), "Ambas Marcam") == pytest.approx(54.7, abs=0.5)

    # E o sentido do desvio é o oposto do que era: o encolhimento do λ
    # passou a ser quem tira golos, logo estes passaram a repô-los.
    assert MARKET_CALIBRATION["Mais de 2.5 Golos"] > 0
    assert MARKET_CALIBRATION["Ambas Marcam"] > 0

    # E os combinados, que são simulados e não derivados.
    assert calibrate_pct(raw(0.490), "1X e Mais de 1.5 Golos") == pytest.approx(52.8, abs=0.5)
    assert calibrate_pct(raw(0.418), "1X e Menos de 3.5 Golos") == pytest.approx(47.9, abs=0.5)
    assert calibrate_pct(raw(0.432), "2X e Mais de 1.5 Golos") == pytest.approx(42.5, abs=0.5)
    assert calibrate_pct(raw(0.384), "2X e Menos de 3.5 Golos") == pytest.approx(40.7, abs=0.5)

    # (Aqui esteve uma verificação de que as duas linhas de golos pediam o
    # mesmo ajuste, que era a assinatura do λ mal espalhado. Saiu porque
    # deixou de ser verdade e deixou de dever ser: esse deslocamento é agora
    # corrigido na origem, e o que sobra aqui é o resíduo de cada linha.)
    #
    # Um mercado sem viés medido continua só com a curva de todos.
    assert calibrate_pct(60, "Mercado que não existe") == calibrate_pct(60)


def test_the_mirror_of_an_understated_market_stops_being_a_tip():
    """A correção não é cosmética: "Menos de 2.5" e "BTTS No" são o espelho
    dos dois mercados mais subestimados, e eram precisamente os que o quadro
    escolhia e perdia. Corrigidos, deixam quase sempre de passar os 55%."""
    probs = {
        m["mercado"]: m["probabilidade_pct"]
        for m in probabilidades_jogo(average_match(12))["mercados"]
    }

    assert probs["Menos de 2.5 Golos"] == pytest.approx(
        100 - probs["Mais de 2.5 Golos"], abs=0.5
    )
    assert probs["BTTS No"] == pytest.approx(100 - probs["Ambas Marcam"], abs=0.5)
    # Num jogo médio nenhum dos dois chega ao mínimo para liderar um jogo.
    assert probs["Menos de 2.5 Golos"] < MIN_HEADLINE_PCT
    assert probs["BTTS No"] < MIN_HEADLINE_PCT


def test_a_side_not_losing_at_seventy_beats_any_advertised_edge():
    """Medido no registo do próprio quadro, duas vezes: a dupla hipótese a
    70%+ entrou 87.5% das vezes (24 jogos), os golos e combinados 53.8% (65
    jogos). A folga sobre a liga, que é por onde o resto desta função
    ordena, não tem valor medido nenhum — com dez pontos ou mais de folga o
    quadro acertou 64%, com menos de cinco acertou 74%."""
    mercados = [
        {"mercado": "Menos de 3.5 Golos", "grupo": "Golos", "probabilidade_pct": 84.0},
        {"mercado": "1X", "grupo": "Resultado", "probabilidade_pct": 71.0},
    ]
    # A liga dá 60% de "menos de 3.5" e 50% de 1X: a folga é toda do mercado
    # de golos, e mesmo assim não é ele que lidera.
    rates = {"Menos de 3.5 Golos": 60.0, "1X": 50.0}

    assert pick_headline_market(mercados, rates)["mercado"] == "1X"
    # Sem as taxas da liga é igual: a regra não depende de as ter.
    assert pick_headline_market(mercados)["mercado"] == "1X"


def test_below_seventy_the_double_chance_has_no_claim():
    """Abaixo de setenta não é uma lista curta, é o quadro todo: o 2X abaixo
    de 70% entrou 46% das vezes, pior do que os golos."""
    mercados = [
        {"mercado": "Mais de 2.5 Golos", "grupo": "Golos", "probabilidade_pct": 72.0},
        {"mercado": "2X", "grupo": "Resultado", "probabilidade_pct": 69.0},
    ]
    rates = {"Mais de 2.5 Golos": 55.0, "2X": 60.0}

    assert pick_headline_market(mercados, rates)["mercado"] == "Mais de 2.5 Golos"


def test_headline_is_the_market_the_league_does_not_already_give_you():
    """"Menos de 3.5 a 78%" in a league where it lands 77% of the time is
    one point of opinion dressed as a near certainty."""
    mercados = [
        {"mercado": "Menos de 3.5 Golos", "grupo": "Golos", "probabilidade_pct": 78.0},
        {"mercado": "1X", "grupo": "Resultado", "probabilidade_pct": 66.0},
    ]
    rates = {"Menos de 3.5 Golos": 77.0, "1X": 48.0}

    assert pick_headline_market(mercados, rates)["mercado"] == "1X"
    # Without the league's own rates there is no scale, and the strongest
    # number is all there is to go on.
    assert pick_headline_market(mercados)["mercado"] == "Menos de 3.5 Golos"


def test_headline_never_leads_with_a_market_nobody_would_back():
    """A draw eight points above its league rate is still a bet on the least
    likely outcome of the three."""
    mercados = [
        {"mercado": "Empate", "grupo": "Resultado", "probabilidade_pct": 34.0},
        {"mercado": "1X", "grupo": "Resultado", "probabilidade_pct": 62.0},
    ]
    rates = {"Empate": 24.0, "1X": 58.0}

    assert pick_headline_market(mercados, rates)["mercado"] == "1X"


def test_headline_falls_back_when_the_league_has_no_rate_for_a_market():
    mercados = [
        {"mercado": "Casa", "grupo": "Resultado", "probabilidade_pct": 71.0},
        {"mercado": "1X", "grupo": "Resultado", "probabilidade_pct": 80.0},
    ]

    assert pick_headline_market(mercados, {"Fora": 30.0})["mercado"] == "1X"


if __name__ == "__main__":
    checks = [value for name, value in sorted(globals().items()) if name.startswith("test_")]
    for check in checks:
        check()
        print(f"ok  {check.__name__}")
    print(f"\n{len(checks)} verificações passaram")


def test_without_shots_the_engine_is_exactly_what_it_was():
    """Nem todas as competicoes tem remates. As que nao tem nao regridem.

    O recuo tem de ser exacto e nao aproximado: um jogo sem remates tem de
    dar o MESMO lambda que dava antes dos remates existirem, ao bit.
    """
    from model import blended_rate

    so_golos = blended_rate(
        goals_total=18, goals_recent=10,
        shots_total=None, shots_recent=None,
        games=9, games_recent=5,
        shot_games=None, shot_games_recent=None,
        conversion=0.32,
    )
    assert so_golos == weighted_rate(18, 9, 10, 5)

    # E sem jogos de remates, mesmo com os totais la, tambem recua.
    assert blended_rate(18, 10, 40, 22, 9, 5, 0, 0, 0.32) == weighted_rate(18, 9, 10, 5)
    # Conversao zero ou negativa seria uma divisao por uma liga sem golos.
    assert blended_rate(18, 10, 40, 22, 9, 5, 9, 5, 0.0) == weighted_rate(18, 9, 10, 5)


def test_the_blend_leans_on_the_shots():
    """Setenta por cento remates, trinta por cento golos. Medido, nao achado."""
    from model import GOALS_FROM_SHOTS, blended_rate

    # Uma equipa que remata muito e marca pouco: 9 jogos, 9 golos, 45 remates
    # a baliza. A 0,32 de conversao, os remates dizem 1,60 por jogo e os
    # golos dizem 1,00.
    misto = blended_rate(9, 5, 45, 25, 9, 5, 9, 5, 0.32)

    assert misto == pytest.approx(0.3 * 1.0 + 0.7 * (5.0 * 0.32), abs=1e-9)
    assert GOALS_FROM_SHOTS == 0.70
    # Fica muito mais perto do que os remates dizem do que do que os golos
    # dizem, que e o ponto todo.
    assert abs(misto - 1.60) < abs(misto - 1.00)


def test_a_team_that_shoots_well_and_finishes_badly_is_not_written_off():
    """O caso que justifica isto existir.

    Duas equipas marcaram o mesmo. Uma rematou o dobro. O modelo tem de as
    separar, e antes nao as separava de todo.
    """
    from model import blended_rate

    azarada = blended_rate(9, 5, 54, 30, 9, 5, 9, 5, 0.32)
    eficaz = blended_rate(9, 5, 27, 15, 9, 5, 9, 5, 0.32)

    assert azarada > eficaz
    # E a diferenca nao e cosmetica: mais de meio golo por jogo.
    assert azarada - eficaz > 0.5


def test_the_conversion_puts_shots_on_the_scale_of_goals():
    """Uma liga que converte mais tira mais golos dos mesmos remates."""
    from model import blended_rate

    conversora = blended_rate(9, 5, 45, 25, 9, 5, 9, 5, 0.40)
    travada = blended_rate(9, 5, 45, 25, 9, 5, 9, 5, 0.25)

    assert conversora > travada


def test_shots_change_the_forecast_end_to_end():
    """O caminho todo: entradas com remates mudam o que sai no ecra."""
    base = average_match(9)

    com_remates = average_match(9)
    com_remates.remates_casa = 54          # 6,0 por jogo, bem acima dos 4,78
    com_remates.remates_sofridos_casa = 27
    com_remates.remates_casa_rec = 30
    com_remates.remates_sofridos_casa_rec = 15
    com_remates.remates_fora = 27
    com_remates.remates_sofridos_fora = 54
    com_remates.remates_fora_rec = 15
    com_remates.remates_sofridos_fora_rec = 30
    com_remates.jogos_remates_casa = 9
    com_remates.jogos_remates_casa_rec = 5
    com_remates.jogos_remates_fora = 9
    com_remates.jogos_remates_fora_rec = 5

    sem = estimate_lambdas(base)
    com = estimate_lambdas(com_remates)

    # A casa remata o dobro do visitante: tem de ficar mais favorita.
    assert com[0] / com[1] > sem[0] / sem[1]

def test_score_matrix_is_exported_without_changing_market_forecasts():
    import numpy as np
    from schemas import ProbabilityResponse

    data = average_match(9)
    np.random.seed(128)
    expected = model.forecast(data, iterations=400)
    np.random.seed(128)
    captured = []
    actual = model.forecast(data, iterations=400, score_matrix_out=captured)
    assert actual == expected
    assert len(captured) == model.MAX_GOALS + 1
    assert sum(map(sum, captured)) == pytest.approx(1.0)
    assert all(value >= 0 for row in captured for value in row)
    np.random.seed(128)
    response = ProbabilityResponse(**probabilidades_jogo(data, iterations=400))
    assert response.matriz_resultados == captured


def test_1x2_intervals_are_joint_draw_quantiles_without_changing_means():
    import numpy as np
    from model import calibrate_distributions, calibrate

    samples = np.array([[.70, .20, .10], [.55, .28, .17], [.40, .30, .30], [.20, .35, .45]])
    averages = samples.mean(axis=0)
    raw = {name: (p, max(0., p - .1), min(1., p + .1)) for name, p in zip(("Casa", "Empate", "Fora"), averages)}
    raw.update({"1X": (.7, .6, .8), "2X": (.5, .4, .6), "Mais de 2.5 Golos": (.5, .4, .6), "Menos de 2.5 Golos": (.5, .4, .6)})
    old = calibrate_distributions(raw)
    new = calibrate_distributions(raw, samples)
    transformed = np.array([[calibrate(value, name) for value, name in zip(row, ("Casa", "Empate", "Fora"))] for row in samples])
    transformed /= transformed.sum(axis=1, keepdims=True)
    for key, values in (("Casa", transformed[:, 0]), ("Empate", transformed[:, 1]), ("Fora", transformed[:, 2]), ("1X", transformed[:, 0] + transformed[:, 1]), ("2X", transformed[:, 1] + transformed[:, 2])):
        assert new[key][0] == pytest.approx(old[key][0])
        assert new[key][1:] == pytest.approx(np.quantile(values, [.05, .95]))
        assert new[key][1] <= new[key][2]
    assert new["Menos de 2.5 Golos"] == old["Menos de 2.5 Golos"]
    assert sum(new[k][0] for k in ("Casa", "Empate", "Fora")) == pytest.approx(1)
    assert new["1X"][0] == pytest.approx(new["Casa"][0] + new["Empate"][0])
    assert new["2X"][0] == pytest.approx(new["Fora"][0] + new["Empate"][0])


def test_forecast_uses_joint_intervals_with_original_market_means():
    import numpy as np
    from model import forecast, estimate_market_distributions, estimate_lambdas, calibrate_distributions

    data = average_match(12)
    np.random.seed(123)
    lh, la = estimate_lambdas(data)
    raw = estimate_market_distributions(lh, la, data, iterations=400)
    old = calibrate_distributions(raw)
    np.random.seed(123)
    _, _, new = forecast(data, iterations=400)
    for name in old:
        assert new[name][0] == pytest.approx(old[name][0])
    for name in ("Casa", "Empate", "Fora", "1X", "2X"):
        assert new[name][1] <= new[name][2]
    assert new["Mais de 2.5 Golos"] == old["Mais de 2.5 Golos"]
