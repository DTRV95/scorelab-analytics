"""O acerto do modelo somado, e a margem que o separa de uma opiniao.

A pergunta que a pagina inicial passa a fazer e "no que e que o modelo
acerta?". E facil responder mal a isso de duas maneiras, e estes testes
guardam as duas:

  1. Confundir o mercado que mais ENTRA com aquele em que o modelo mais
     ACERTA. "Mais de 1.5 Golos" entra em tres de cada quatro jogos e isso
     nao diz nada sobre o modelo.
  2. Chamar descoberta a um desvio que cabe na propria margem. Com 110 jogos,
     uma taxa perto dos 50% tem 9,5 pontos de margem: quase nada passa isso.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import football_data as fd


def _relatorio(league, scored, markets):
    """Um relatorio de liga como o model_accuracy o devolve."""
    return {
        "league": league,
        "fixtures_scored": scored,
        "markets": markets,
    }


def _mercado(nome, grupo, samples, predicted, actual, counted=True):
    return {
        "market": nome,
        "grupo": grupo,
        "samples": samples,
        "predicted_pct": predicted,
        "actual_pct": actual,
        "counted": counted,
    }


def _semear(monkeypatch, por_liga):
    """Poe relatorios de liga na cache, como o trabalho nocturno faria."""
    guardado = {}
    for league, relatorio in por_liga.items():
        guardado[f"accuracy:{league}:current"] = relatorio

    monkeypatch.setattr(
        fd, "_cache_get", lambda key, ttl: guardado.get(key)
    )


def test_soma_as_ligas_pelo_que_cada_uma_traz(monkeypatch):
    # Duas ligas de tamanhos diferentes. A media das percentagens daria 60%;
    # a conta certa pesa cada liga pelo numero de jogos que traz, e da 55%.
    _semear(
        monkeypatch,
        {
            "Premier League": _relatorio(
                "Premier League", 100,
                [_mercado("Casa", "Resultado", 100, 50.0, 50.0)],
            ),
            "La Liga": _relatorio(
                "La Liga", 300,
                [_mercado("Casa", "Resultado", 300, 70.0, 56.7)],
            ),
        },
    )

    resumo = fd.accuracy_summary()
    resultado = next(g for g in resumo["groups"] if g["grupo"] == "Resultado")

    assert resultado["samples"] == 400
    assert resultado["actual_pct"] == 55.0
    assert resumo["fixtures_scored"] == 400
    assert sorted(resumo["leagues_counted"]) == ["La Liga", "Premier League"]


def test_nao_conta_um_mercado_e_o_seu_espelho(monkeypatch):
    # 1X e o oposto de 2X sobre o mesmo jogo. Contar os dois e contar o jogo
    # duas vezes, uma de cada lado, e a soma deixa de querer dizer nada.
    _semear(
        monkeypatch,
        {
            "Premier League": _relatorio(
                "Premier League", 100,
                [
                    _mercado("Casa", "Resultado", 100, 45.0, 44.0),
                    _mercado("1X", "Resultado", 100, 70.0, 72.0, counted=False),
                ],
            )
        },
    )

    resultado = next(
        g for g in fd.accuracy_summary()["groups"] if g["grupo"] == "Resultado"
    )

    assert resultado["samples"] == 100
    assert [m["market"] for m in resultado["markets"]] == ["Casa"]


def test_um_desvio_dentro_da_margem_nao_e_uma_descoberta(monkeypatch):
    # Nove pontos de desvio parecem muito. Em 300 jogos a uma taxa de 47%, a
    # margem e 2·√(p(1−p)/n) = 5,8 pontos, logo nove passa-a. Em 100 jogos a
    # margem sobe para 10 e os mesmos nove pontos deixam de dizer alguma
    # coisa — e e o numero de jogos que muda a resposta, nao o desvio.
    _semear(
        monkeypatch,
        {
            "Premier League": _relatorio(
                "Premier League", 100,
                [_mercado("Mais de 2.5 Golos", "Golos", 100, 56.0, 47.0)],
            )
        },
    )
    poucos = next(g for g in fd.accuracy_summary()["groups"] if g["grupo"] == "Golos")
    assert poucos["verdict"] == "cedo"

    _semear(
        monkeypatch,
        {
            "Premier League": _relatorio(
                "Premier League", 300,
                [_mercado("Mais de 2.5 Golos", "Golos", 300, 56.0, 47.0)],
            )
        },
    )
    muitos = next(g for g in fd.accuracy_summary()["groups"] if g["grupo"] == "Golos")
    assert muitos["gap_pp"] == -9.0
    assert muitos["margin_pp"] < 9.0
    assert muitos["verdict"] == "abaixo"


def test_chama_calibrado_ao_que_cai_dentro_da_margem(monkeypatch):
    _semear(
        monkeypatch,
        {
            "Premier League": _relatorio(
                "Premier League", 400,
                [_mercado("Casa", "Resultado", 400, 44.0, 45.0)],
            )
        },
    )

    resultado = next(
        g for g in fd.accuracy_summary()["groups"] if g["grupo"] == "Resultado"
    )

    assert resultado["gap_pp"] == 1.0
    assert resultado["verdict"] == "calibrado"


def test_ordena_pelo_que_esta_mais_perto_da_verdade(monkeypatch):
    # E nao pelo que entra mais vezes. Os Golos entram em 75% dos jogos e o
    # Resultado em 45%, mas o Resultado e o que o modelo acerta: um ponto de
    # desvio contra doze.
    _semear(
        monkeypatch,
        {
            "Premier League": _relatorio(
                "Premier League", 400,
                [
                    _mercado("Mais de 1.5 Golos", "Golos", 400, 63.0, 75.0),
                    _mercado("Casa", "Resultado", 400, 44.0, 45.0),
                ],
            )
        },
    )

    grupos = [g["grupo"] for g in fd.accuracy_summary()["groups"]]

    assert grupos == ["Resultado", "Golos"]


def test_diz_quais_as_competicoes_que_faltam(monkeypatch):
    # Sem isto, uma soma de duas ligas passava por ser uma soma de onze.
    _semear(
        monkeypatch,
        {
            "Premier League": _relatorio(
                "Premier League", 100,
                [_mercado("Casa", "Resultado", 100, 45.0, 44.0)],
            )
        },
    )

    resumo = fd.accuracy_summary()

    assert resumo["leagues_counted"] == ["Premier League"]
    assert "La Liga" in resumo["leagues_missing"]
    assert "Premier League" not in resumo["leagues_missing"]


def test_a_margem_aperta_com_a_amostra():
    # A razao de tudo isto: com 110 jogos quase nada e conclusivo, com mil
    # passa a ser. E a mesma conta que os cantos ja usavam.
    cento = fd._margin_pp(55, 110)
    mil = fd._margin_pp(500, 1000)

    assert cento > 9.0
    assert mil < 3.5
    assert fd._margin_pp(0, 0) == 0.0
