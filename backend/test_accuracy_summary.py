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


def test_o_brier_pesa_pelas_previsoes_de_cada_liga(monkeypatch):
    # Uma liga de meia epoca nao vale o mesmo que uma epoca inteira. A media
    # simples dos dois Briers daria 0,20; a conta certa, pesada pelas
    # previsoes, da 0,175.
    meia = _relatorio(
        "Premier League", 50, [_mercado("Casa", "Resultado", 50, 50.0, 50.0)]
    )
    meia.update({"predictions": 500, "brier": 0.25, "baseline_brier": 0.25})

    inteira = _relatorio(
        "La Liga", 150, [_mercado("Casa", "Resultado", 150, 50.0, 50.0)]
    )
    inteira.update({"predictions": 1500, "brier": 0.15, "baseline_brier": 0.20})

    _semear(monkeypatch, {"Premier League": meia, "La Liga": inteira})

    resumo = fd.accuracy_summary()

    assert resumo["predictions"] == 2000
    assert resumo["brier"] == 0.175
    assert resumo["baseline_brier"] == 0.2125
    # E a vantagem sai da soma, nao da media das vantagens de cada liga.
    assert resumo["skill_pct"] == 17.6


def test_sem_vantagem_sobre_a_base_nao_inventa_uma(monkeypatch):
    # Um modelo que iguala a frequencia historica nao acrescentou nada, e a
    # faixa tem de dizer zero em vez de um numero pequeno e positivo.
    relatorio = _relatorio(
        "Premier League", 100, [_mercado("Casa", "Resultado", 100, 50.0, 50.0)]
    )
    relatorio.update(
        {"predictions": 1000, "brier": 0.21, "baseline_brier": 0.21}
    )

    _semear(monkeypatch, {"Premier League": relatorio})

    assert fd.accuracy_summary()["skill_pct"] == 0.0


def test_a_curva_soma_as_faixas_e_leva_margem(monkeypatch):
    # A mesma faixa em duas ligas e uma faixa, nao duas. E a faixa fina leva
    # a margem larga que a desqualifica — e quem desenha o grafico que decide
    # o que fazer com ela, mas a margem tem de ir no numero.
    uma = _relatorio(
        "Premier League", 100, [_mercado("Casa", "Resultado", 100, 50.0, 50.0)]
    )
    uma["calibration"] = [
        {"bucket": "60-70", "samples": 100, "predicted_pct": 65.0, "actual_pct": 70.0},
        {"bucket": "90-100", "samples": 10, "predicted_pct": 95.0, "actual_pct": 90.0},
    ]

    outra = _relatorio(
        "La Liga", 100, [_mercado("Casa", "Resultado", 100, 50.0, 50.0)]
    )
    outra["calibration"] = [
        {"bucket": "60-70", "samples": 300, "predicted_pct": 65.0, "actual_pct": 60.0},
    ]

    _semear(monkeypatch, {"Premier League": uma, "La Liga": outra})

    curva = fd.accuracy_summary()["calibration"]

    # Por ordem de probabilidade, e nao por tamanho da amostra.
    assert [faixa["bucket"] for faixa in curva] == ["60-70", "90-100"]

    sessenta = curva[0]
    assert sessenta["samples"] == 400
    # 70% de 100 mais 60% de 300 em 400 previsoes: 62,5%.
    assert sessenta["actual_pct"] == 62.5
    assert sessenta["predicted_pct"] == 65.0
    assert sessenta["gap_pp"] == -2.5

    # A faixa de dez previsoes tem margem para engolir qualquer coisa.
    assert curva[1]["samples"] == 10
    assert curva[1]["margin_pp"] > 18.0


def test_os_dois_lados_de_uma_linha_ficam_lado_a_lado(monkeypatch):
    # A pergunta e "vale mais o +2.5 ou o -2.5?". O lado "menos" esta fora
    # das somas para nao contar o mesmo jogo duas vezes, mas e medido na
    # mesma — e sem ele a pergunta nao tem resposta.
    _semear(
        monkeypatch,
        {
            "Premier League": _relatorio(
                "Premier League", 300,
                [
                    _mercado("Mais de 2.5 Golos", "Golos", 300, 56.0, 47.0),
                    _mercado("Menos de 2.5 Golos", "Golos", 300, 44.0, 53.0,
                             counted=False),
                ],
            )
        },
    )

    resumo = fd.accuracy_summary()

    # O lado "menos" nao entra na soma do grupo: 300 previsoes, nao 600.
    golos = next(g for g in resumo["groups"] if g["grupo"] == "Golos")
    assert golos["samples"] == 300

    par = next(p for p in resumo["pairs"] if p["linha"] == "2.5 golos")
    assert par["mais"]["actual_pct"] == 47.0
    assert par["menos"]["actual_pct"] == 53.0
    # Um lado sai sempre que o outro nao sai: os desvios sao simetricos.
    assert par["mais"]["gap_pp"] == -par["menos"]["gap_pp"]


def test_uma_linha_so_com_um_lado_medido_nao_vira_par(monkeypatch):
    # Sem os dois lados nao ha comparacao, e meia comparacao desenhada como
    # se fosse uma inteira e pior do que nenhuma.
    _semear(
        monkeypatch,
        {
            "Premier League": _relatorio(
                "Premier League", 300,
                [_mercado("Mais de 9.5 Cantos", "Cantos", 95, 67.6, 70.5)],
            )
        },
    )

    assert fd.accuracy_summary()["pairs"] == []


def test_os_cantos_de_uma_epoca_passada_vao_ao_csv_dessa_epoca():
    # A armadilha que somar epocas quase abriu. As duas fontes contam as
    # epocas de maneiras diferentes, e o match_corners sem epoca vai ao CSV
    # da ACTUAL. Como as mesmas duas equipas voltam a jogar todos os anos,
    # conferir um jogo de 2024/25 encontrava la um Arsenal-Chelsea de
    # 2026/27 e liquidava a previsao com os cantos do jogo errado — sem
    # erro nenhum, so com numeros falsos.
    assert fd._corner_season(2024) == "2425"
    assert fd._corner_season(2025) == "2526"
    # A epoca actual nao se traduz: e assim que o fd_form sabe que e para
    # usar a dele.
    assert fd._corner_season(None) is None


def test_soma_as_epocas_da_mesma_liga_sem_a_contar_tres_vezes(monkeypatch):
    # Tres epocas da mesma liga sao uma competicao, nao tres. O rodape da
    # pagina diz "em N competicoes", e com o nome repetido por epoca onze
    # ligas passavam a trinta e tres.
    guardado = {
        "accuracy:Premier League:current": _relatorio(
            "Premier League", 110,
            [_mercado("Casa", "Resultado", 110, 45.0, 45.0)],
        ),
        "accuracy:Premier League:2025": _relatorio(
            "Premier League", 380,
            [_mercado("Casa", "Resultado", 380, 45.0, 45.0)],
        ),
        "accuracy:Premier League:2024": _relatorio(
            "Premier League", 380,
            [_mercado("Casa", "Resultado", 380, 45.0, 45.0)],
        ),
    }
    monkeypatch.setattr(fd, "_cache_get", lambda key, ttl: guardado.get(key))

    resumo = fd.accuracy_summary(leagues=["Premier League"])

    assert resumo["leagues_counted"] == ["Premier League"]
    assert resumo["fixtures_scored"] == 870
    assert len(resumo["seasons_counted"]) == 3
    # E a amostra do mercado soma as tres, que e o ponto de tudo isto.
    casa = next(g for g in resumo["groups"] if g["grupo"] == "Resultado")
    assert casa["samples"] == 870


def test_uma_epoca_em_falta_nao_apaga_a_liga(monkeypatch):
    # Uma liga com duas das tres epocas calculadas ja diz alguma coisa. Po-la
    # em "ainda sem" seria dizer que nao se sabe nada dela.
    guardado = {
        "accuracy:Premier League:current": _relatorio(
            "Premier League", 110,
            [_mercado("Casa", "Resultado", 110, 45.0, 45.0)],
        ),
    }
    monkeypatch.setattr(fd, "_cache_get", lambda key, ttl: guardado.get(key))

    resumo = fd.accuracy_summary(leagues=["Premier League", "La Liga"])

    assert resumo["leagues_missing"] == ["La Liga"]
    assert resumo["seasons_missing"] == 5


def test_os_espelhos_dos_cantos_acompanham_as_linhas():
    # As linhas de cantos vivem no corners.py e os espelhos estao escritos a
    # mao no football_data. Se alguem acrescentar uma linha de 11.5 e nao se
    # lembrar daqui, o grupo volta a contar um lado e o seu oposto — e volta
    # a dar 50,0% certinhos, que e o aspecto de estar tudo bem.
    from corners import CORNER_LINES

    for linha in CORNER_LINES:
        assert f"Menos de {linha:g} Cantos" in fd.MIRRORED_MARKETS
        assert f"Mais de {linha:g} Cantos" not in fd.MIRRORED_MARKETS


def test_um_grupo_de_lados_opostos_deixa_de_dar_cinquenta_certinhos(monkeypatch):
    # O defeito, reproduzido. Com o "mais" e o "menos" da mesma linha os dois
    # a contar, a media e exactamente 50/50 qualquer que seja a qualidade do
    # modelo: um sai sempre que o outro nao sai. Agora so o "mais" conta, e o
    # numero volta a dizer alguma coisa.
    _semear(
        monkeypatch,
        {
            "Premier League": _relatorio(
                "Premier League", 891,
                [
                    _mercado("Mais de 9.5 Cantos", "Cantos", 891, 52.2, 51.4),
                    _mercado("Menos de 9.5 Cantos", "Cantos", 891, 47.8, 48.6,
                             counted=False),
                ],
            )
        },
    )

    cantos = next(
        g for g in fd.accuracy_summary()["groups"] if g["grupo"] == "Cantos"
    )

    assert cantos["samples"] == 891
    assert (cantos["predicted_pct"], cantos["actual_pct"]) == (52.2, 51.4)
