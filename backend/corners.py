"""Cantos: quantos saem, e com que probabilidade passam a linha.

Medido em 23 641 jogos de oito campeonatos entre 2018/19 e 2026/27, os mesmos
do fd_match que serviram para os golos. O guião está em
supabase/calibracao/cantos.sql.

O QUE OS CANTOS SÃO

    media por jogo        9.900   (5.426 em casa, 4.474 fora)
    desvio padrao         3.406
    Mais de 8.5 cantos    64.00%
    Mais de 9.5 cantos    52.12%
    Mais de 10.5 cantos   40.55%

A variancia (11.60) e maior que a media (9.90), logo NAO e Poisson. Dado o
lambda, o numero de cantos de um jogo segue uma binomial negativa com forma
k = 66.6 — medida no treino (66.77) e confirmada no teste (66.46), o que para
um parametro de dispersao e uma estabilidade boa.

O QUE O MODELO CONSEGUE, E O QUE NAO CONSEGUE

A correlacao entre o total previsto e o total real e 0.1123. Parece nada, e
quase nada e: os cantos tem uma variancia irredutivel enorme. Mas ordenados
por previsao, os jogos separam-se mesmo:

    lambda diz   total real   Mais de 9.5 entra   margem
        7.65        8.90           41.8%          +-4.0
        9.26        9.72           50.2%          +-1.6
       10.24       10.03           54.3%          +-1.6
       11.23       10.44           57.0%          +-2.3
       12.51       10.69           61.1%          +-3.7

Dezanove pontos de amplitude, com as duas pontas fora da propria margem. Ha
sinal. E ha a mesma doenca dos golos, pior: o lambda cru esta demasiado
espalhado — diz 7.65 e acontece 8.90, diz 12.51 e acontece 10.69.

A CORRECCAO

Guarda-se 38% do desvio do jogo em relacao a base da liga e deita-se fora o
resto. Ajustado por verosimilhanca em 17 690 jogos ate Junho de 2024.

Encolhe-se para a BASE DA LIGA e nao para uma constante de propósito. Os
cantos andam entre 9.5 e 10.2 por epoca sem tendencia nenhuma (10.23, 10.21,
9.50, 9.77, 9.88, 10.10, 9.76, 9.79), e uma constante fixa em 10.0 deixava o
modelo a dizer dois pontos percentuais a mais nas epocas baixas. Com a base
da liga a correcao segue a epoca sozinha.

O QUE ISSO VALEU, nos 5 951 jogos seguintes que o ajuste nunca viu:

    mercado        diz     entra    Brier nos   Brier taxa base
    Mais de 8.5   62.85%   62.07%    0.23393       0.23542
    Mais de 9.5   51.00%   50.46%    0.24840       0.24998
    Mais de 10.5  39.53%   39.27%    0.23702       0.23849

Batemos a taxa base nos tres, e a taxa base aqui e a que o periodo de teste
deu mesmo — um adversario que so se conhece depois do facto. O erro de nivel
fica abaixo de um ponto nos tres.

MAS: o ganho e 0.0015 de Brier por aposta. E real, esta validado, e e pequeno.
Nao chega sozinho para passar a margem de uma casa de apostas em cantos, que
anda nos 5 a 7 por cento. Isto diz quanto vale a linha; se o preco paga, quem
o compara e o motor de sugestoes com o preco que lhe derem.
"""

from __future__ import annotations

from math import exp, log
from typing import Dict, Tuple

from model import clamp, shrink_rate, weighted_rate

LEAGUE_HOME_CORNERS_AVG = 5.43
LEAGUE_AWAY_CORNERS_AVG = 4.47

# Quanto do desvio em relacao a base da liga sobrevive. 0.38 vem da
# verosimilhanca; o resto e ruido de uma amostra de cinco a dezanove jogos.
CORNER_SHRINK = 0.38

# A forma da binomial negativa: variancia = m + m^2/k.
CORNER_DISPERSION_K = 66.6

CORNER_SHRINKAGE_MATCHES = 6.0

# As linhas que as casas oferecem quase sempre.
CORNER_LINES = (8.5, 9.5, 10.5)

# O fim do que foi medido. Nos 23 641 jogos o lambda cru do total vai de 6.1 a
# 14.7, o que depois de encolhido da 8.5 a 11.7. Fora disso a recta extrapola:
# duas equipas inventadas com nove cantos por jogo a favor e nove contra
# pediriam 14, e nao ha um unico jogo real nessa zona para dizer se esta certo.
# Estes limites sao o fim dos dados, nao uma afinacao.
CORNER_TOTAL_MIN = 7.5
CORNER_TOTAL_MAX = 12.5

# Um jogo de futebol nao tem trinta cantos. O corte existe para a soma da
# distribuicao fechar sem andar a somar termos que valem zero.
MAX_CORNERS = 30


def _jogos(data, lado: str, recente: bool = False) -> int:
    """Quantos jogos contam para a taxa de cantos deste lado.

    Prefere a contagem propria dos cantos quando ela existe: um jogo sem as
    colunas de cantos no CSV conta para os golos e nao pode contar aqui.
    """
    sufixo = "_rec" if recente else ""
    proprio = getattr(data, f"jogos_cantos_{lado}{sufixo}", None)
    if proprio is not None:
        return proprio
    return getattr(data, f"jogos_{lado}{sufixo}", 0) or 0


def estimate_corner_lambdas(data) -> Tuple[float, float]:
    """Cantos esperados de cada lado, ja encolhidos para a base da liga.

    Espera os mesmos campos que o motor de golos, com `cantos_` no lugar de
    `golos_`: cantos_casa, cantos_sofridos_casa, e as versoes `_rec` da forma
    recente, mais jogos_casa / jogos_casa_rec que ja existem.
    """
    liga_casa = clamp(
        getattr(data, "league_home_corners_avg", LEAGUE_HOME_CORNERS_AVG), 2.0, 9.0
    )
    liga_fora = clamp(
        getattr(data, "league_away_corners_avg", LEAGUE_AWAY_CORNERS_AVG), 1.5, 8.0
    )
    encolhimento = clamp(
        getattr(data, "shrinkage_matches", CORNER_SHRINKAGE_MATCHES), 0.0, 30.0
    )

    jogos_casa = max(_jogos(data, "casa"), _jogos(data, "casa", True))
    jogos_fora = max(_jogos(data, "fora"), _jogos(data, "fora", True))

    ataque_casa = shrink_rate(
        weighted_rate(
            getattr(data, "cantos_casa", 0),
            _jogos(data, "casa"),
            getattr(data, "cantos_casa_rec", 0),
            _jogos(data, "casa", True),
        ),
        jogos_casa,
        liga_casa,
        encolhimento,
    )
    sofridos_casa = shrink_rate(
        weighted_rate(
            getattr(data, "cantos_sofridos_casa", 0),
            _jogos(data, "casa"),
            getattr(data, "cantos_sofridos_casa_rec", 0),
            _jogos(data, "casa", True),
        ),
        jogos_casa,
        liga_fora,
        encolhimento,
    )
    ataque_fora = shrink_rate(
        weighted_rate(
            getattr(data, "cantos_fora", 0),
            _jogos(data, "fora"),
            getattr(data, "cantos_fora_rec", 0),
            _jogos(data, "fora", True),
        ),
        jogos_fora,
        liga_fora,
        encolhimento,
    )
    sofridos_fora = shrink_rate(
        weighted_rate(
            getattr(data, "cantos_sofridos_fora", 0),
            _jogos(data, "fora"),
            getattr(data, "cantos_sofridos_fora_rec", 0),
            _jogos(data, "fora", True),
        ),
        jogos_fora,
        liga_casa,
        encolhimento,
    )

    forca_ataque_casa = clamp(ataque_casa / liga_casa, 0.45, 2.2)
    forca_sofre_casa = clamp(sofridos_casa / liga_fora, 0.45, 2.2)
    forca_ataque_fora = clamp(ataque_fora / liga_fora, 0.45, 2.2)
    forca_sofre_fora = clamp(sofridos_fora / liga_casa, 0.45, 2.2)

    lambda_casa = clamp(liga_casa * forca_ataque_casa * forca_sofre_fora, 1.0, 14.0)
    lambda_fora = clamp(liga_fora * forca_ataque_fora * forca_sofre_casa, 1.0, 12.0)

    return shrink_towards_league_corners(lambda_casa, lambda_fora, liga_casa + liga_fora)


def shrink_towards_league_corners(
    lambda_casa: float, lambda_fora: float, base_liga: float
) -> Tuple[float, float]:
    """Guarda 38% do desvio do jogo em relacao a base da liga.

    Os dois lados levam o mesmo factor, pela mesma razao que nos golos: e o
    total que esta mal espalhado, e a razao entre as equipas e a parte que o
    modelo acerta.
    """
    total = lambda_casa + lambda_fora
    if total <= 0 or base_liga <= 0:
        return lambda_casa, lambda_fora

    alvo = clamp(
        base_liga + CORNER_SHRINK * (total - base_liga),
        CORNER_TOTAL_MIN,
        CORNER_TOTAL_MAX,
    )
    factor = alvo / total
    return lambda_casa * factor, lambda_fora * factor


def negative_binomial_pmf(media: float, k: float, ate: int) -> list[float]:
    """P(X = 0..ate) por recorrencia, que evita a funcao gama.

    P(0) = (k/(k+m))^k  e  P(x) = P(x-1) * (x-1+k)/x * m/(k+m)
    """
    media = max(media, 1e-6)
    k = max(k, 1e-6)
    razao = media / (k + media)

    probabilidades = [exp(k * log(k / (k + media)))]
    for x in range(1, ate + 1):
        probabilidades.append(probabilidades[-1] * (x - 1 + k) / x * razao)
    return probabilidades


def corner_probabilities(lambda_casa: float, lambda_fora: float) -> Dict[str, float]:
    """A probabilidade de cada linha de cantos, em percentagem.

    A soma de duas binomiais negativas com a mesma forma nao e uma binomial
    negativa, mas o que foi medido foi o TOTAL do jogo, e e sobre o total que
    k = 66.6 foi ajustado. Por isso a distribuicao aplica-se ao total e nao a
    cada lado — que e tambem o unico sitio onde ha dados para a confirmar.
    """
    total = max(lambda_casa + lambda_fora, 1e-6)
    pmf = negative_binomial_pmf(total, CORNER_DISPERSION_K, MAX_CORNERS)

    resultado: Dict[str, float] = {}
    for linha in CORNER_LINES:
        abaixo = sum(pmf[: int(linha) + 1])
        acima = max(0.0, min(1.0, 1.0 - abaixo))
        resultado[f"Mais de {linha} Cantos"] = round(acima * 100, 2)
        resultado[f"Menos de {linha} Cantos"] = round((1.0 - acima) * 100, 2)
    return resultado


def corner_total_standard_error(data) -> float:
    """Quanto o total esperado pode estar ao lado, so por falta de jogos.

    Uma taxa de cantos medida em n jogos tem erro padrao sqrt(taxa/n) por
    jogo. Os dois lados somam-se em quadratura, e o resultado encolhe pelo
    mesmo factor que o lambda, porque e o lambda ja encolhido que vai para a
    distribuicao.
    """
    jogos_casa = max(_jogos(data, "casa"), _jogos(data, "casa", True))
    jogos_fora = max(_jogos(data, "fora"), _jogos(data, "fora", True))
    if jogos_casa <= 0 or jogos_fora <= 0:
        return 0.0

    casa, fora = estimate_corner_lambdas(data)
    erro = (casa / jogos_casa + fora / jogos_fora) ** 0.5
    return erro * CORNER_SHRINK


def corner_forecast(data) -> Dict[str, object]:
    """Tudo o que ha a dizer sobre os cantos de um jogo.

    A banda e de 90%, feita a mexer o total esperado 1.64 erros padrao para
    cada lado e a recalcular. Nao e um bootstrap como o dos golos: e o erro
    de ter medido a forma em poucos jogos, que e a parte que se sabe medir.
    """
    lambda_casa, lambda_fora = estimate_corner_lambdas(data)
    total = lambda_casa + lambda_fora
    erro = corner_total_standard_error(data)

    centro = corner_probabilities(lambda_casa, lambda_fora)
    baixo = corner_probabilities(
        *_escalar(lambda_casa, lambda_fora, max(total - 1.64 * erro, 1.0) / total)
    )
    alto = corner_probabilities(
        *_escalar(lambda_casa, lambda_fora, (total + 1.64 * erro) / total)
    )

    mercados = {
        nome: {
            "probabilidade_pct": centro[nome],
            "min_pct": min(baixo[nome], alto[nome]),
            "max_pct": max(baixo[nome], alto[nome]),
        }
        for nome in centro
    }

    return {
        "lambda_cantos_casa": round(lambda_casa, 2),
        "lambda_cantos_fora": round(lambda_fora, 2),
        "total_cantos_esperados": round(total, 2),
        "mercados": mercados,
    }


def _escalar(casa: float, fora: float, factor: float) -> Tuple[float, float]:
    return casa * factor, fora * factor


def has_corner_data(data) -> bool:
    """Sem cantos nas entradas nao se inventa nada.

    Um jogo sem historico de cantos devolveria a base da liga para toda a
    gente, o que e uma previsao que nao sabe nada a fingir que sabe.
    """
    casa = getattr(data, "cantos_casa", None)
    fora = getattr(data, "cantos_fora", None)
    if casa is None or fora is None:
        return False
    return _jogos(data, "casa") > 0 and _jogos(data, "fora") > 0


def settle_corner_markets(home_corners: int, away_corners: int) -> Dict[str, bool]:
    """Que linhas de cantos entraram, dado o que o jogo deu.

    Le as mesmas CORNER_LINES que a previsao usa, para uma linha nao poder
    querer dizer uma coisa quando e prevista e outra quando e conferida.
    """
    total = max(int(home_corners), 0) + max(int(away_corners), 0)

    settled: Dict[str, bool] = {}
    for linha in CORNER_LINES:
        acima = total > linha
        settled[f"Mais de {linha} Cantos"] = acima
        settled[f"Menos de {linha} Cantos"] = not acima
    return settled
