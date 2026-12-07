"""Onde e que vale a pena apostar hoje, e porque.

A diferenca entre esta pagina e tudo o resto do ScoreLab e uma palavra:
ate aqui o produto dizia o que acha que vai acontecer, e aqui diz onde e
que isso vale dinheiro. Nao e a mesma coisa, e confundi-las e a maneira
mais comum de perder dinheiro com ar cientifico.

Um mercado que entra em tres de cada quatro jogos nao e uma boa aposta: e
um mercado comum, e o preco ja sabe disso. O que faz uma aposta valer e o
preco estar errado — a casa cobrar como se fosse 50% uma coisa que e 56%.
Por isso nada aqui sai da probabilidade sozinha. Tudo sai da distancia
entre a nossa probabilidade e a que o preco implica.

Tres coisas mantem isto honesto, e nenhuma delas e opcional:

  1. O preco vem sem a margem da casa. Uma odd de 2,00 nao e 50%: a soma
     dos tres resultados de um 1X2 da sempre mais de 100, e comparar a
     nossa probabilidade com a leitura directa era dar-nos razao de
     graca. O odds_api ja normaliza onde os precos do conjunto existem.

  2. A vantagem e medida na ponta pessimista da nossa propria simulacao,
     nao no meio. Cada mercado sai com uma banda — o p05 e o p95 de dez
     mil simulacoes — e a pergunta e se a ponta de baixo dessa banda
     ainda bate o preco. Uma vantagem que so existe no valor central e
     uma vantagem que desaparece com o primeiro jogo que corre mal.

  3. So entra o que passa a barra. Uma lista de cinquenta linhas com meio
     ponto de vantagem cada e um convite a apostar em ruido, e e o que
     quase toda a gente faz com uma ferramenta destas. Quando nao ha nada
     que passe, a resposta certa e dizer que hoje nao ha nada.

O que isto NAO sabe, e e preciso dizer em voz alta: nao sabe se este
sistema daria lucro. Para isso era preciso o preco do momento da previsao,
guardado e liquidado depois, e esse historico ainda nao existe. O que esta
aqui e uma leitura do presente — a nossa conta contra a conta da casa —
feita por um modelo que foi medido em 1386 jogos e se mostrou calibrado.
Nao e uma promessa de retorno.
"""

from typing import Any, Dict, List, Optional

import odds_api


# A ponta de baixo da nossa banda tem de bater o preco por esta margem.
#
# Zero nao chega: a zero, metade das linhas que aparecem sao o nosso
# arredondamento a discordar do deles. Um ponto e pouco dinheiro por aposta
# e e o suficiente para a linha nao ser ruido.
EDGE_LB_MIN_PP = 1.0

# Fora disto nao se aposta, venha a vantagem que vier.
#
# Abaixo de 1,30 o retorno nao paga o risco de o modelo estar enganado por
# pouco; acima de 6,00 a nossa propria banda e larga de mais para que a
# diferenca signifique alguma coisa. Sao os mesmos limites que a analise de
# um jogo ja usava.
ODDS_MIN = 1.30
ODDS_MAX = 6.00

# As competicoes onde se defrontam equipas de campeonatos diferentes.
#
# Ficam de fora, e a razao e um limite conhecido do motor e nao uma questao
# de gosto: a forca de uma equipa e calculada DENTRO da sua propria liga —
# registo em casa do visitado, registo fora do visitante, na mesma
# competicao e na mesma epoca. Isso nao da nenhuma maneira de comparar duas
# equipas que nunca jogaram no mesmo campeonato.
#
# Medido no quadro de 7 de Dezembro: das 69 linhas que passavam a barra, 32
# eram da Liga dos Campeoes, com uma vantagem media de 9 pontos e um maximo
# de 33,1 — um Villarreal-Sabah FK em que o mercado paga 5,16 no 2X e o
# modelo dava 51,8%. O modelo nao descobriu valor nenhum ali: leu o dominio
# do Sabah no campeonato azeri como forca absoluta, porque nao tem como
# saber que o campeonato azeri nao e a La Liga.
#
# Voltam no dia em que houver uma medida de forca entre ligas. Ate la, uma
# linha destas nao e uma oportunidade — e um ponto cego com ar de numero.
CROSS_LEAGUE_COMPETITIONS = frozenset(
    {"Liga dos Campeões", "Campeonato da Europa"}
)

# Um preco de duas casas nao e o mercado, e a mediana de dois numeros e um
# deles. Abaixo disto nao se chama preco de mercado a isto.
MIN_BOOKS = 3


def _edge_rows(
    match: Dict[str, Any], preco: Dict[str, Any]
) -> List[Dict[str, Any]]:
    """As linhas de um jogo que passam a barra."""
    implicito = preco.get("implied_pct") or {}
    odds = preco.get("odds") or {}
    derivados = set(preco.get("derived") or [])

    linhas: List[Dict[str, Any]] = []

    for mercado in match.get("mercados") or []:
        nome = mercado.get("mercado")
        if nome not in implicito or nome not in odds:
            continue

        odd = odds[nome]
        if not isinstance(odd, (int, float)) or not (ODDS_MIN <= odd <= ODDS_MAX):
            continue

        nosso = float(mercado.get("probabilidade_pct") or 0)
        # A ponta pessimista da nossa banda. Quando o mercado vem sem
        # banda — nao devia acontecer, mas vir — usa-se o valor central,
        # que nos favorece, por isso exige-se mais dele abaixo.
        baixo = mercado.get("min_pct")
        baixo = float(baixo) if baixo is not None else nosso
        deles = float(implicito[nome])

        vantagem = round(nosso - deles, 1)
        vantagem_baixa = round(baixo - deles, 1)

        if vantagem_baixa < EDGE_LB_MIN_PP:
            continue

        linhas.append(
            {
                "fixture_id": match.get("fixture_id"),
                "league": match.get("league"),
                "home_name": match.get("home_name"),
                "home_crest": match.get("home_crest"),
                "home_tla": match.get("home_tla"),
                "away_name": match.get("away_name"),
                "away_crest": match.get("away_crest"),
                "away_tla": match.get("away_tla"),
                "kickoff": match.get("kickoff"),
                "market": nome,
                "grupo": mercado.get("grupo"),
                "odds": odd,
                # O que a casa esta a dizer, ja sem a margem dela.
                "implied_pct": round(deles, 1),
                # O que nos dizemos, e a ponta de baixo da nossa banda.
                "model_pct": round(nosso, 1),
                "model_low_pct": round(baixo, 1),
                "edge_pp": vantagem,
                "edge_lb_pp": vantagem_baixa,
                # Este preco foi cotado por alguem, ou deduzido por nos a
                # partir dos outros? Quem le tem direito a saber.
                "derived_price": nome in derivados,
                "books": preco.get("books"),
            }
        )

    return linhas


def value_board(
    board: Dict[str, Any], precos_por_jogo: Optional[Dict[str, Dict[str, Any]]] = None
) -> Dict[str, Any]:
    """O quadro de valor, a partir de um quadro de probabilidades ja feito.

    Recebe o quadro em vez de o ir buscar, e recebe os precos ja colhidos
    quando quem chama os tem. Assim esta funcao nao faz pedidos nenhuns e
    pode ser testada com numeros em vez de com a internet — que e a unica
    maneira de uma regra de aposta poder ser verificada.
    """
    jogos = board.get("matches") or []
    precos = precos_por_jogo or {}

    linhas: List[Dict[str, Any]] = []
    com_preco = 0

    for match in jogos:
        if str(match.get("league")) in CROSS_LEAGUE_COMPETITIONS:
            continue
        preco = precos.get(str(match.get("fixture_id")))
        if not preco or not preco.get("implied_pct"):
            continue
        if (preco.get("books") or 0) < MIN_BOOKS:
            continue
        com_preco += 1
        linhas.extend(_edge_rows(match, preco))

    # Pela ponta de baixo, que e a que se defende. Ordenar pela vantagem
    # central poria a frente as linhas de banda larga, que sao precisamente
    # as que menos se sabe.
    linhas.sort(key=lambda linha: linha["edge_lb_pp"], reverse=True)

    return {
        "rows": linhas,
        # De quantos jogos se falou e sobre quantos se pode falar. Sem isto,
        # uma lista de duas linhas tanto pode querer dizer "o mercado esta
        # eficiente hoje" como "so conseguimos ver dois jogos".
        "fixtures_total": sum(
            1
            for match in jogos
            if str(match.get("league")) not in CROSS_LEAGUE_COMPETITIONS
        ),
        "fixtures_priced": com_preco,
        "edge_lb_min_pp": EDGE_LB_MIN_PP,
        "odds_min": ODDS_MIN,
        "odds_max": ODDS_MAX,
    }


def prices_for_board(board: Dict[str, Any]) -> Dict[str, Dict[str, Any]]:
    """O preco de cada jogo do quadro, uma listagem por liga.

    A fonte cobra por listagem de liga, nao por jogo: trinta jogos de uma
    liga custam o mesmo que um, se forem pedidos na mesma visita. O
    odds_api guarda a listagem durante o pedido, por isso basta percorrer
    os jogos pela ordem que vierem — mas as ligas sao poucas e os jogos
    sao muitos, e e dai que vem o preco deste quadro caber no plano.
    """
    saida: Dict[str, Dict[str, Any]] = {}

    for match in board.get("matches") or []:
        encontrado = odds_api.priced(
            str(match.get("league")),
            str(match.get("home_name")),
            str(match.get("away_name")),
            str(match.get("kickoff")),
        )
        if not encontrado.get("odds"):
            continue
        saida[str(match.get("fixture_id"))] = {
            "odds": encontrado["odds"],
            "implied_pct": encontrado["implied_pct"],
            "derived": encontrado.get("derived") or [],
            "books": encontrado.get("books"),
        }

    return saida
