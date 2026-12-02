"""De onde vêm os cantos que o modelo usa.

O fornecedor que enche o resto da aplicação (football-data.org) não tem
cantos. Nenhum. Por isso os cantos vêm dos mesmos CSV do football-data.co.uk
onde o modelo foi medido — o que tem a vantagem de a previsão e a validação
correrem sobre exactamente a mesma definição de "canto".

UM PEDIDO POR LIGA POR DIA

Cada CSV traz a época inteira de uma liga, com os cantos de cada jogo. Os
registos por equipa são contados aqui dentro, logo uma liga custa um pedido
por janela de cache por mais análises que se façam — a mesma estratégia de
football_data.py.

NOMES

Os dois fornecedores escrevem os nomes de maneira diferente: "Man City" num,
"Manchester City FC" noutro. O casamento é por nome normalizado (sem
acentos, sem pontuação, sem as palavras de clube que não distinguem nada) e
depois por sobreposição de palavras, com uma tabela de excepções para os que
nenhuma regra apanha.

Quando não casa com confiança, devolve nada. De propósito: atribuir a uma
equipa os cantos de outra é pior do que não mostrar cantos, porque o erro
não se vê no ecrã — sai um número com ar de previsão. O que não casou fica
contado em `unmatched`, para se ver que falta em vez de se adivinhar.
"""

from __future__ import annotations

import csv
import io
import threading
import time
import unicodedata
import urllib.error
import urllib.request
from datetime import date
from typing import Dict, List, Optional, Tuple

BASE_URL = "https://www.football-data.co.uk/mmz4281"

# As oito ligas domésticas do quadro. As competições de selecções e as
# europeias não têm cantos em lado nenhum que sirva, e ficam de fora.
LEAGUE_FILES: Dict[str, str] = {
    "PPL": "P1",
    "PL": "E0",
    "ELC": "E1",
    "PD": "SP1",
    "SA": "I1",
    "BL1": "D1",
    "FL1": "F1",
    "DED": "N1",
}

# Quantos jogos conta a "forma recente", igual ao resto da aplicação.
RECENT_GAMES = 5

CACHE_SECONDS = 6 * 60 * 60
_cache: Dict[str, Tuple[float, List[dict]]] = {}
_lock = threading.Lock()

# Palavras que aparecem em todo o lado e não distinguem clube nenhum.
_RUIDO = {
    "fc", "cf", "afc", "sc", "ac", "as", "us", "ss", "ssc", "rc", "cd", "ud",
    "sd", "sv", "bv", "vfl", "vfb", "bsc", "tsg", "fsv", "rcd", "club",
    "calcio", "futebol", "football", "clube", "de", "do", "da", "the",
}

# O que nenhuma regra apanha. Chave: nome normalizado do football-data.co.uk.
_EXCECOES: Dict[str, Tuple[str, ...]] = {
    "man united": ("manchester united",),
    "man city": ("manchester city",),
    "nottm forest": ("nottingham forest", "nottingham"),
    "west brom": ("west bromwich albion", "west bromwich"),
    "sheffield united": ("sheffield utd",),
    "wolves": ("wolverhampton wanderers", "wolverhampton"),
    "newcastle": ("newcastle united",),
    "leeds": ("leeds united",),
    "hull": ("hull city",),
    "mgladbach": ("borussia monchengladbach", "monchengladbach"),
    "dortmund": ("borussia dortmund",),
    "ein frankfurt": ("eintracht frankfurt",),
    "fc koln": ("koln", "cologne", "1 koln"),
    "leverkusen": ("bayer leverkusen", "bayer 04 leverkusen"),
    "bayern munich": ("bayern munchen", "bayern"),
    "stuttgart": ("vfb stuttgart",),
    "hamburg": ("hamburger sv", "hamburger"),
    "mainz": ("mainz 05", "1 mainz 05"),
    "hoffenheim": ("tsg 1899 hoffenheim", "tsg hoffenheim"),
    "werder bremen": ("werder",),
    "schalke 04": ("schalke",),
    "rb leipzig": ("leipzig",),
    "paris sg": ("paris saint germain", "psg"),
    "paris fc": ("paris",),
    "marseille": ("olympique marseille", "olympique de marseille"),
    "lyon": ("olympique lyonnais", "olympique lyon"),
    "ath madrid": ("atletico madrid", "atletico de madrid"),
    "ath bilbao": ("athletic club", "athletic bilbao"),
    "sociedad": ("real sociedad",),
    "betis": ("real betis", "real betis balompie"),
    "espanol": ("espanyol", "rcd espanyol"),
    "vallecano": ("rayo vallecano",),
    "la coruna": ("deportivo la coruna", "deportivo"),
    "celta": ("celta vigo", "celta de vigo"),
    "santander": ("racing santander", "racing de santander"),
    "sp lisbon": ("sporting cp", "sporting lisbon", "sporting"),
    "sp braga": ("sporting braga", "braga"),
    "guimaraes": ("vitoria guimaraes", "vitoria sc"),
    "porto": ("fc porto",),
    "benfica": ("sl benfica",),
    "famalicao": ("fc famalicao",),
    "estrela": ("estrela amadora",),
    "psv eindhoven": ("psv",),
    "az alkmaar": ("az",),
    "nijmegen": ("nec nijmegen", "nec"),
    "for sittard": ("fortuna sittard",),
    "den haag": ("ado den haag",),
    "zwolle": ("pec zwolle",),
    "sparta rotterdam": ("sparta",),
    "inter": ("internazionale", "inter milan"),
    "milan": ("ac milan",),
    "roma": ("as roma",),
    "napoli": ("ssc napoli",),
    "juventus": ("juventus turin",),
}


def normalise(nome: str) -> str:
    """Tira acentos, pontuação e as palavras que não distinguem nada."""
    sem_acentos = "".join(
        c for c in unicodedata.normalize("NFKD", nome) if not unicodedata.combining(c)
    )
    # O apostrofo desaparece em vez de virar espaco: "M'gladbach" e uma
    # palavra, e parti-la em duas fazia-a deixar de casar com ela propria.
    sem_apostrofos = sem_acentos.lower().replace("'", "").replace("’", "")
    limpo = "".join(c if c.isalnum() or c.isspace() else " " for c in sem_apostrofos)
    palavras = [p for p in limpo.split() if p and p not in _RUIDO]
    return " ".join(palavras)


def same_team(csv_name: str, api_name: str) -> bool:
    """Se os dois nomes são a mesma equipa, com confiança bastante.

    Em caso de dúvida diz que não. Um falso negativo esconde os cantos de um
    jogo; um falso positivo mostra os cantos de outra equipa como se fossem
    desta.
    """
    a, b = normalise(csv_name), normalise(api_name)
    if not a or not b:
        return False
    if a == b:
        return True

    for alias in _EXCECOES.get(a, ()):
        if normalise(alias) == b:
            return True

    pa, pb = a.split(), b.split()
    # Um nome inteiro contido no outro só conta com duas palavras ou mais:
    # "real" dentro de "real madrid" e "real sociedad" casava com os dois.
    if len(pa) >= 2 and all(p in pb for p in pa):
        return True
    if len(pb) >= 2 and all(p in pa for p in pb):
        return True
    return False


def season_code(hoje: Optional[date] = None) -> str:
    """A época no formato do football-data.co.uk: 2627 para 2026/27."""
    hoje = hoje or date.today()
    inicio = hoje.year if hoje.month >= 7 else hoje.year - 1
    return f"{inicio % 100:02d}{(inicio + 1) % 100:02d}"


def _fetch_csv(ficheiro: str, epoca: str) -> List[dict]:
    url = f"{BASE_URL}/{epoca}/{ficheiro}.csv"
    pedido = urllib.request.Request(url, headers={"User-Agent": "scorelab-corners/1.0"})
    with urllib.request.urlopen(pedido, timeout=25) as resposta:
        bruto = resposta.read().decode("latin-1", errors="replace")
    return list(csv.DictReader(io.StringIO(bruto)))


def league_rows(league_code: str, epoca: Optional[str] = None) -> List[dict]:
    """As linhas da época de uma liga, em cache por seis horas."""
    ficheiro = LEAGUE_FILES.get(league_code)
    if not ficheiro:
        return []

    epoca = epoca or season_code()
    chave = f"{ficheiro}:{epoca}"
    agora = time.time()

    with _lock:
        guardado = _cache.get(chave)
        if guardado and agora - guardado[0] < CACHE_SECONDS:
            return guardado[1]

    try:
        linhas = _fetch_csv(ficheiro, epoca)
    except (urllib.error.URLError, urllib.error.HTTPError, OSError, ValueError):
        # Sem CSV não há cantos, e não há cantos é um estado legítimo.
        with _lock:
            anterior = _cache.get(chave)
        return anterior[1] if anterior else []

    with _lock:
        _cache[chave] = (agora, linhas)
    return linhas


def _inteiro(valor: Optional[str]) -> Optional[int]:
    try:
        return int(float(valor))
    except (TypeError, ValueError):
        return None


def corner_record(
    league_code: str,
    home_name: str,
    away_name: str,
    epoca: Optional[str] = None,
) -> Optional[Dict[str, int]]:
    """Os cantos do visitado em casa e do visitante fora, nesta época.

    Devolve None quando não há CSV, quando um dos nomes não casa, ou quando
    um dos lados não tem jogos — que são os três casos em que a previsão
    seria a média da liga a fingir que é uma previsão.
    """
    linhas = league_rows(league_code, epoca)
    if not linhas:
        return None

    casa = {"games": 0, "for": 0, "against": 0, "recent": []}
    fora = {"games": 0, "for": 0, "against": 0, "recent": []}

    nomes_csv = set()
    for linha in linhas:
        anfitriao = (linha.get("HomeTeam") or "").strip()
        visitante = (linha.get("AwayTeam") or "").strip()
        if not anfitriao or not visitante:
            continue
        nomes_csv.add(anfitriao)
        nomes_csv.add(visitante)

        hc, ac = _inteiro(linha.get("HC")), _inteiro(linha.get("AC"))
        if hc is None or ac is None:
            continue

        if same_team(anfitriao, home_name):
            casa["games"] += 1
            casa["for"] += hc
            casa["against"] += ac
            casa["recent"].append((hc, ac))
        if same_team(visitante, away_name):
            fora["games"] += 1
            fora["for"] += ac
            fora["against"] += hc
            fora["recent"].append((ac, hc))

    if casa["games"] == 0 or fora["games"] == 0:
        return None

    casa_rec = casa["recent"][-RECENT_GAMES:]
    fora_rec = fora["recent"][-RECENT_GAMES:]

    # As contagens de jogos vao com nome proprio e nao reaproveitam as dos
    # golos: um jogo cujo CSV nao traz as colunas de cantos conta para o
    # registo de golos e nao pode contar para o de cantos, senao a taxa sai
    # dividida por um numero de jogos que nao aconteceram.
    return {
        "jogos_cantos_casa": casa["games"],
        "cantos_casa": casa["for"],
        "cantos_sofridos_casa": casa["against"],
        "jogos_cantos_casa_rec": len(casa_rec),
        "cantos_casa_rec": sum(c for c, _ in casa_rec),
        "cantos_sofridos_casa_rec": sum(s for _, s in casa_rec),
        "jogos_cantos_fora": fora["games"],
        "cantos_fora": fora["for"],
        "cantos_sofridos_fora": fora["against"],
        "jogos_cantos_fora_rec": len(fora_rec),
        "cantos_fora_rec": sum(c for c, _ in fora_rec),
        "cantos_sofridos_fora_rec": sum(s for _, s in fora_rec),
    }


def league_corner_averages(
    league_code: str, epoca: Optional[str] = None
) -> Optional[Dict[str, float]]:
    """A base de cantos da própria liga, que é para onde o modelo encolhe."""
    linhas = league_rows(league_code, epoca)
    casa = fora = jogos = 0
    for linha in linhas:
        hc, ac = _inteiro(linha.get("HC")), _inteiro(linha.get("AC"))
        if hc is None or ac is None:
            continue
        casa += hc
        fora += ac
        jogos += 1

    # Abaixo de trinta jogos a média da época ainda é a média de um punhado
    # de jornadas, e trocá-la pela base do ficheiro é pior do que esperar.
    if jogos < 30:
        return None

    return {
        "league_home_corners_avg": round(casa / jogos, 3),
        "league_away_corners_avg": round(fora / jogos, 3),
    }


def unmatched(league_code: str, nomes: List[str], epoca: Optional[str] = None) -> List[str]:
    """Os nomes que o CSV desta liga não reconhece.

    Existe para a falta se ver. Sem isto, uma liga inteira podia ficar sem
    cantos por causa de dois nomes e ninguém dava por nada.
    """
    linhas = league_rows(league_code, epoca)
    if not linhas:
        return list(nomes)

    do_csv = {(l.get("HomeTeam") or "").strip() for l in linhas}
    do_csv |= {(l.get("AwayTeam") or "").strip() for l in linhas}
    do_csv.discard("")

    return [n for n in nomes if not any(same_team(c, n) for c in do_csv)]
