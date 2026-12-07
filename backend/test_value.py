"""As regras do quadro de valor, verificadas com numeros em vez de internet.

Isto decide onde alguem poe dinheiro. Ha quatro maneiras conhecidas de
uma ferramenta destas mentir, e cada uma tem aqui um teste:

  1. comparar a nossa probabilidade com a odd em bruto, esquecendo a
     margem da casa, e achar que ha vantagem onde nao ha;
  2. medir a vantagem no valor central e ignorar a largura da propria
     banda — uma vantagem que so existe no meio desaparece sozinha;
  3. ordenar pela vantagem central, pondo a frente as linhas de que menos
     se sabe;
  4. mostrar uma lista curta sem dizer que so se conseguiu ver meia duzia
     de jogos, deixando parecer eficiencia do mercado o que e cegueira
     nossa.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import value


def _jogo(fixture_id, mercados, league="Premier League"):
    return {
        "fixture_id": fixture_id,
        "league": league,
        "home_name": "Casa FC",
        "away_name": "Fora FC",
        "kickoff": "2026-12-10T20:00:00Z",
        "mercados": mercados,
    }


def _mercado(nome, pct, baixo, grupo="Resultado"):
    return {
        "mercado": nome,
        "grupo": grupo,
        "probabilidade_pct": pct,
        "min_pct": baixo,
        "max_pct": pct + (pct - baixo),
    }


def _preco(implicito, odds, books=8, derived=None):
    return {
        "implied_pct": implicito,
        "odds": odds,
        "derived": derived or [],
        "books": books,
    }


def test_a_vantagem_mede_se_contra_o_preco_sem_margem():
    # O modelo da 56% a uma coisa que a casa cobra a 2,00. Em bruto, 2,00
    # le-se como 50% e a vantagem parece de seis pontos. Sem a margem, o
    # preco implica 53% e a vantagem e de tres. A conta certa e a segunda,
    # e e a que esta funcao tem de usar — o implied_pct ja vem
    # normalizado de quem o calcula.
    board = {"matches": [_jogo(1, [_mercado("Casa", 56.0, 54.0)])]}
    precos = {"1": _preco({"Casa": 53.0}, {"Casa": 2.00})}

    linha = value.value_board(board, precos)["rows"][0]

    assert linha["implied_pct"] == 53.0
    assert linha["edge_pp"] == 3.0
    assert linha["edge_lb_pp"] == 1.0


def test_vantagem_que_so_existe_no_meio_nao_entra():
    # Dois mercados com a mesma vantagem central de tres pontos. Um tem
    # banda apertada e sobrevive; o outro tem banda larga e, na ponta de
    # baixo, ja esta do lado errado do preco. So o primeiro e uma aposta.
    board = {
        "matches": [
            _jogo(
                1,
                [
                    _mercado("Casa", 56.0, 54.5),
                    _mercado("Fora", 56.0, 48.0),
                ],
            )
        ]
    }
    precos = {
        "1": _preco({"Casa": 53.0, "Fora": 53.0}, {"Casa": 2.00, "Fora": 2.00})
    }

    linhas = value.value_board(board, precos)["rows"]

    assert [linha["market"] for linha in linhas] == ["Casa"]


def test_ordena_pela_ponta_de_baixo_e_nao_pela_central():
    # A linha B tem mais vantagem central; a linha A tem mais vantagem
    # garantida. Ordenar pela central poria a frente aquela de que menos
    # se sabe, que e exactamente ao contrario do que interessa.
    board = {
        "matches": [
            _jogo(
                1,
                [
                    _mercado("Casa", 58.0, 56.0),   # central 5, baixa 3
                    _mercado("Fora", 62.0, 55.0),   # central 9, baixa 2
                ],
            )
        ]
    }
    precos = {
        "1": _preco({"Casa": 53.0, "Fora": 53.0}, {"Casa": 1.95, "Fora": 1.95})
    }

    linhas = value.value_board(board, precos)["rows"]

    assert [linha["market"] for linha in linhas] == ["Casa", "Fora"]
    assert linhas[0]["edge_lb_pp"] == 3.0
    assert linhas[1]["edge_lb_pp"] == 2.0


def test_odds_fora_dos_limites_nao_entram():
    # Uma vantagem enorme a 15,00 nao e uma aposta: e a nossa banda a ser
    # larga de mais para que a diferenca signifique alguma coisa. E a
    # 1,05 o retorno nao paga o risco de estarmos enganados por pouco.
    board = {
        "matches": [
            _jogo(
                1,
                [
                    _mercado("Casa", 95.0, 94.0),
                    _mercado("Fora", 20.0, 15.0),
                ],
            )
        ]
    }
    precos = {
        "1": _preco({"Casa": 90.0, "Fora": 8.0}, {"Casa": 1.05, "Fora": 15.0})
    }

    assert value.value_board(board, precos)["rows"] == []


def test_um_preco_de_duas_casas_nao_e_o_mercado():
    board = {"matches": [_jogo(1, [_mercado("Casa", 60.0, 58.0)])]}
    precos = {"1": _preco({"Casa": 50.0}, {"Casa": 2.00}, books=2)}

    resumo = value.value_board(board, precos)

    assert resumo["rows"] == []
    assert resumo["fixtures_priced"] == 0


def test_diz_de_quantos_jogos_se_pode_falar():
    # Uma lista vazia tanto pode querer dizer "hoje o mercado esta
    # eficiente" como "so conseguimos ver um jogo em dez". Quem le tem de
    # poder distinguir as duas.
    board = {
        "matches": [
            _jogo(1, [_mercado("Casa", 52.0, 51.0)]),
            _jogo(2, [_mercado("Casa", 52.0, 51.0)]),
            _jogo(3, [_mercado("Casa", 52.0, 51.0)]),
        ]
    }
    precos = {"1": _preco({"Casa": 53.0}, {"Casa": 1.90})}

    resumo = value.value_board(board, precos)

    assert resumo["rows"] == []
    assert resumo["fixtures_total"] == 3
    assert resumo["fixtures_priced"] == 1


def test_um_preco_deduzido_vai_marcado():
    # O 1X nao e cotado por ninguem: sai da soma do Casa com o Empate. E
    # uma conta exacta, mas quem le tem direito a saber que ninguem poe
    # dinheiro atras daquele numero em particular.
    board = {
        "matches": [_jogo(1, [_mercado("1X", 74.0, 72.0)])]
    }
    precos = {
        "1": _preco({"1X": 70.0}, {"1X": 1.40}, derived=["1X", "2X"])
    }

    linha = value.value_board(board, precos)["rows"][0]

    assert linha["derived_price"] is True


def test_sem_banda_exige_se_o_mesmo_do_valor_central():
    # Um mercado que venha sem min_pct nao pode passar de graca. Usa-se o
    # valor central, que nos favorece, e por isso tem de passar a mesma
    # barra — nao uma mais baixa.
    board = {
        "matches": [
            _jogo(
                1,
                [
                    {"mercado": "Casa", "grupo": "Resultado",
                     "probabilidade_pct": 53.5, "min_pct": None},
                ],
            )
        ]
    }
    precos = {"1": _preco({"Casa": 53.0}, {"Casa": 1.95})}

    # 0,5 pontos de vantagem nao chega para a barra de um ponto.
    assert value.value_board(board, precos)["rows"] == []


def test_competicoes_entre_paises_ficam_de_fora():
    # O motor calcula a forca de uma equipa DENTRO da sua liga. Numa
    # competicao entre paises isso nao compara nada: o dominio do Sabah no
    # campeonato azeri le-se como forca absoluta, e sai um 2X a 5,16 com 33
    # pontos de vantagem que nao existe. Um ponto cego com ar de numero e
    # pior do que uma lista mais curta.
    board = {
        "matches": [
            _jogo(1, [_mercado("2X", 51.8, 49.0)], league="Liga dos Campeões"),
            _jogo(2, [_mercado("Casa", 56.0, 54.0)], league="Premier League"),
        ]
    }
    precos = {
        "1": _preco({"2X": 18.5}, {"2X": 5.16}),
        "2": _preco({"Casa": 53.0}, {"Casa": 2.00}),
    }

    resumo = value.value_board(board, precos)

    assert [linha["league"] for linha in resumo["rows"]] == ["Premier League"]
    # E o jogo excluido tambem nao conta para o "de quantos jogos se falou":
    # dizer "1 de 2" quando um deles nunca foi considerado e inventar
    # cobertura que nao ha.
    assert resumo["fixtures_total"] == 1
