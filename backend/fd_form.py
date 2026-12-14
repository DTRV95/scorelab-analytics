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
import functools
import io
import threading
import time
import unicodedata
import urllib.error
import urllib.request
from datetime import date, datetime, timedelta
from typing import Dict, List, Optional, Tuple

BASE_URL = "https://www.football-data.co.uk/mmz4281"

# As oito ligas domésticas do quadro. As competições de selecções e as
# europeias não têm cantos em lado nenhum que sirva, e ficam de fora.
#
# Aceita os dois nomes por que uma liga é chamada nesta aplicação: o código
# do football-data.org ("PL") e o nome que o quadro usa como chave ("Premier
# League"). Isto já se estragou uma vez — a tabela só tinha os códigos, o
# preenchimento passava o nome, e o resultado era nenhuma liga ter cantos,
# em silêncio, porque um .get() que falha devolve None e segue em frente.
LEAGUE_FILES: Dict[str, str] = {
    "PPL": "P1",
    "Liga Portugal": "P1",
    "PL": "E0",
    "Premier League": "E0",
    "ELC": "E1",
    "Championship": "E1",
    "PD": "SP1",
    "La Liga": "SP1",
    "SA": "I1",
    "Serie A": "I1",
    "BL1": "D1",
    "Bundesliga": "D1",
    "FL1": "F1",
    "Ligue 1": "F1",
    "DED": "N1",
    "Eredivisie": "N1",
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
    "man city": ("manchester city",),
    "nottm forest": ("nottingham forest", "nottingham", "forest"),
    "west brom": ("west bromwich albion", "west bromwich"),
    "newcastle": ("newcastle united",),
    "leeds": ("leeds united",),
    "hull": ("hull city",),
    "mgladbach": ("borussia monchengladbach", "monchengladbach", "gladbach"),
    "ein frankfurt": ("eintracht frankfurt",),
    "fc koln": ("koln", "cologne", "1 koln"),
    "leverkusen": ("bayer leverkusen", "bayer 04 leverkusen"),
    "bayern munich": ("bayern munchen", "bayern"),
    "stuttgart": ("vfb stuttgart",),
    "mainz": ("mainz 05", "1 mainz 05"),
    "hoffenheim": ("tsg 1899 hoffenheim", "tsg hoffenheim"),
    "werder bremen": ("werder",),
    "schalke 04": ("schalke",),
    "rb leipzig": ("leipzig",),
    "paris sg": ("paris saint germain", "psg"),
    "paris fc": ("paris",),
    "marseille": ("olympique marseille", "olympique de marseille"),
    "lyon": ("olympique lyonnais", "olympique lyon"),
    "ath madrid": ("atletico madrid", "atletico de madrid", "atleti"),
    "ath bilbao": ("athletic club", "athletic bilbao"),
    "sociedad": ("real sociedad",),
    "betis": ("real betis", "real betis balompie"),
    # Sem o "espanyol barcelona", a regra solta dava o Espanyol ao Barcelona:
    # "barcelona" cabe dentro de "espanyol barcelona" e era o unico candidato,
    # logo a unicidade nao salvava. E o pior falso positivo que apanhei.
    "espanol": ("espanyol", "rcd espanyol", "espanyol barcelona", "rcd espanyol barcelona"),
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
    "inter": ("internazionale", "inter milan", "internazionale milano", "inter milano"),
    "milan": ("ac milan",),
    "roma": ("as roma",),
    "napoli": ("ssc napoli",),
    "juventus": ("juventus turin",),
    # Alcunhas. O football-data.org usa shortName, e o shortName de varios
    # clubes e a alcunha e nao o nome: "Barça", "Atleti", "HSV". Estas tres
    # apanhei-as no quadro a serio; as outras estao aqui porque sao a mesma
    # especie de nome e aparecem noutros dias.
    "barcelona": ("barca", "fc barcelona"),
    "hamburg": ("hsv", "hamburger sv", "hamburger"),
    "dortmund": ("borussia dortmund", "bvb"),
    "tottenham": ("tottenham hotspur", "spurs"),
    "man united": ("manchester united", "man utd"),
    "sheffield united": ("sheffield utd",),
    "wolves": ("wolverhampton wanderers", "wolverhampton"),
    "brest": ("stade brestois 29", "stade brestois", "brestois"),
    "rennes": ("stade rennais 1901", "stade rennais", "rennais"),
    "le havre": ("le havre ac", "havre"),
    "monaco": ("as monaco",),
    "nice": ("ogc nice",),
    "lille": ("losc lille", "losc"),
    "strasbourg": ("rc strasbourg alsace", "strasbourg alsace"),
    "troyes": ("estac troyes", "estac"),
}


@functools.lru_cache(maxsize=4096)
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


def exact_or_alias(csv_name: str, api_name: str) -> bool:
    """Igual depois de normalizar, ou um alias escrito à mão."""
    a, b = normalise(csv_name), normalise(api_name)
    if not a or not b:
        return False
    if a == b:
        return True
    return any(normalise(alias) == b for alias in _EXCECOES.get(a, ()))


def loose_match(csv_name: str, api_name: str) -> bool:
    """Um nome inteiro contido no outro, palavra a palavra.

    Sozinha esta regra é perigosa — "Paris" cabe dentro de "Paris FC" e de
    "Paris Saint-Germain" — e por isso nunca é usada sozinha: quem decide é
    resolve_team(), que só aceita quando há um único candidato na liga.
    """
    a, b = normalise(csv_name), normalise(api_name)
    if not a or not b:
        return False
    pa, pb = a.split(), b.split()
    if not pa or not pb:
        return False
    return all(p in pb for p in pa) or all(p in pa for p in pb)


def resolve_team(csv_names, api_name: str) -> Optional[str]:
    """Qual das equipas do CSV é esta, ou nenhuma.

    Duas passagens, e a ordem importa. Primeiro o nome exacto e os aliases,
    que são deliberados; só se isso não resolver é que entra a regra solta,
    e aí exige-se que haja UM candidato e não mais.

    A unicidade é o que torna a regra solta segura. "Tottenham" encontra um
    só "Tottenham Hotspur" e passa; "Paris" encontraria o Paris FC e o Paris
    SG, fica ambíguo, e devolve nada. Melhor um jogo sem cantos do que os
    cantos do vizinho.
    """
    nomes = [n for n in csv_names if n]

    certos = [n for n in nomes if exact_or_alias(n, api_name)]
    if len(certos) == 1:
        return certos[0]
    if len(certos) > 1:
        return None

    soltos = [n for n in nomes if loose_match(n, api_name)]
    return soltos[0] if len(soltos) == 1 else None


def same_team(csv_name: str, api_name: str) -> bool:
    """Se dois nomes sozinhos são a mesma equipa, sem a liga por perto.

    Só o exacto e os aliases. A regra solta precisa de saber quem mais há na
    liga para ser segura, e isso é trabalho de resolve_team().
    """
    return exact_or_alias(csv_name, api_name)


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


_a_descarregar: set = set()


def _refresh(chave: str, ficheiro: str, epoca: str) -> None:
    try:
        linhas = _fetch_csv(ficheiro, epoca)
    except (urllib.error.URLError, urllib.error.HTTPError, OSError, ValueError):
        # Sem CSV não há cantos, e não há cantos é um estado legítimo. Fica
        # o que estava em cache, nem que seja nada.
        return
    finally:
        with _lock:
            _a_descarregar.discard(chave)

    with _lock:
        _cache[chave] = (time.time(), linhas)


def league_rows(
    league_code: str, epoca: Optional[str] = None, blocking: bool = True
) -> List[dict]:
    """As linhas da época de uma liga, em cache por seis horas.

    Com `blocking=False` nunca espera pela rede: devolve o que estiver em
    cache, mesmo velho, e manda buscar o resto numa linha à parte.

    O quadro usa essa forma, e tem uma razão. Oito CSV descarregados dentro
    do pedido chegaram para o empurrar de trinta e cinco segundos para lá
    dos cinquenta e cinco, e no plano gratuito do Render a instância
    adormece — ou seja, isso acontecia à primeira abertura, que é
    precisamente a que alguém está a ver. Os cantos valem 0,0015 de Brier
    por aposta; não valem um quadro que não abre.
    """
    ficheiro = LEAGUE_FILES.get(league_code)
    if not ficheiro:
        return []

    epoca = epoca or season_code()
    chave = f"{ficheiro}:{epoca}"
    agora = time.time()

    with _lock:
        guardado = _cache.get(chave)
        fresco = guardado and agora - guardado[0] < CACHE_SECONDS

    if fresco:
        return guardado[1]

    if not blocking:
        with _lock:
            ja_vai = chave in _a_descarregar
            if not ja_vai:
                _a_descarregar.add(chave)
        if not ja_vai:
            threading.Thread(
                target=_refresh, args=(chave, ficheiro, epoca), daemon=True
            ).start()
        # Velho serve: uma jornada atrasada nos cantos de uma equipa muda a
        # previsão em décimas, e esperar muda-a em não aparecer de todo.
        return guardado[1] if guardado else []

    try:
        linhas = _fetch_csv(ficheiro, epoca)
    except (urllib.error.URLError, urllib.error.HTTPError, OSError, ValueError):
        return guardado[1] if guardado else []

    with _lock:
        _cache[chave] = (agora, linhas)
    return linhas


def _team_names(linhas: List[dict]) -> List[str]:
    nomes = {(l.get("HomeTeam") or "").strip() for l in linhas}
    nomes |= {(l.get("AwayTeam") or "").strip() for l in linhas}
    nomes.discard("")
    return sorted(nomes)


def _inteiro(valor: Optional[str]) -> Optional[int]:
    try:
        return int(float(valor))
    except (TypeError, ValueError):
        return None


def _side_record(
    linhas: List[dict],
    home_name: str,
    away_name: str,
    col_casa: str,
    col_fora: str,
) -> Optional[Tuple[dict, dict]]:
    """O registo do visitado em casa e do visitante fora, numa coluna qualquer.

    Serve os cantos (HC/AC) e os remates à baliza (HST/AST), que são a mesma
    contagem sobre colunas diferentes.

    Decide PRIMEIRO quem são as duas equipas, uma vez só e com toda a liga à
    vista. Só depois conta jogos: assim a mesma decisão vale para todas as
    linhas, e não há o risco de uma casar e outra não.
    """
    nomes_csv = _team_names(linhas)
    nome_casa = resolve_team(nomes_csv, home_name)
    nome_fora = resolve_team(nomes_csv, away_name)
    if not nome_casa or not nome_fora:
        return None

    casa = {"games": 0, "for": 0, "against": 0, "recent": []}
    fora = {"games": 0, "for": 0, "against": 0, "recent": []}

    for linha in linhas:
        h, a = _inteiro(linha.get(col_casa)), _inteiro(linha.get(col_fora))
        if h is None or a is None:
            continue

        if (linha.get("HomeTeam") or "").strip() == nome_casa:
            casa["games"] += 1
            casa["for"] += h
            casa["against"] += a
            casa["recent"].append((h, a))
        if (linha.get("AwayTeam") or "").strip() == nome_fora:
            fora["games"] += 1
            fora["for"] += a
            fora["against"] += h
            fora["recent"].append((a, h))

    if casa["games"] == 0 or fora["games"] == 0:
        return None
    return casa, fora


def _as_payload(casa: dict, fora: dict, prefixo: str) -> Dict[str, int]:
    """O registo com nomes que o motor conhece.

    As contagens de jogos vão com nome próprio e não reaproveitam as dos
    golos: um jogo cujo CSV não traz esta coluna conta para o registo de
    golos e não pode contar para este, senão a taxa sai dividida por jogos
    que, para este efeito, não aconteceram.
    """
    casa_rec = casa["recent"][-RECENT_GAMES:]
    fora_rec = fora["recent"][-RECENT_GAMES:]
    return {
        f"jogos_{prefixo}_casa": casa["games"],
        f"{prefixo}_casa": casa["for"],
        f"{prefixo}_sofridos_casa": casa["against"],
        f"jogos_{prefixo}_casa_rec": len(casa_rec),
        f"{prefixo}_casa_rec": sum(c for c, _ in casa_rec),
        f"{prefixo}_sofridos_casa_rec": sum(s for _, s in casa_rec),
        f"jogos_{prefixo}_fora": fora["games"],
        f"{prefixo}_fora": fora["for"],
        f"{prefixo}_sofridos_fora": fora["against"],
        f"jogos_{prefixo}_fora_rec": len(fora_rec),
        f"{prefixo}_fora_rec": sum(c for c, _ in fora_rec),
        f"{prefixo}_sofridos_fora_rec": sum(s for _, s in fora_rec),
    }


def corner_record(
    league_code: str,
    home_name: str,
    away_name: str,
    epoca: Optional[str] = None,
    blocking: bool = False,
) -> Optional[Dict[str, int]]:
    """Os cantos do visitado em casa e do visitante fora, nesta época.

    Devolve None quando não há CSV, quando um dos nomes não casa, ou quando
    um dos lados não tem jogos — que são os três casos em que a previsão
    seria a média da liga a fingir que é uma previsão.
    """
    linhas = league_rows(league_code, epoca, blocking=blocking)
    if not linhas:
        return None

    registo = _side_record(linhas, home_name, away_name, "HC", "AC")
    return _as_payload(*registo, "cantos") if registo else None


def shots_record(
    league_code: str,
    home_name: str,
    away_name: str,
    epoca: Optional[str] = None,
    blocking: bool = False,
) -> Optional[Dict[str, int]]:
    """Os remates à baliza do visitado em casa e do visitante fora.

    É o que faz o motor de golos mudar de qualidade. Um remate à baliza é a
    mesma intenção que um golo, com menos sorte pelo meio: medido em 24 566
    jogos, a taxa de remates passada prevê os golos futuros melhor do que a
    taxa de golos passada (0,2732 contra 0,2654), e com dois terços do
    ruído (espalhamento 0,42 contra 0,61).

    Ver GOALS_FROM_SHOTS em model.py para o que se faz com isto.
    """
    linhas = league_rows(league_code, epoca, blocking=blocking)
    if not linhas:
        return None

    registo = _side_record(linhas, home_name, away_name, "HST", "AST")
    return _as_payload(*registo, "remates") if registo else None



def historical_form(
    league_code: str, home_name: str, away_name: str, before: str,
    blocking: bool = False,
) -> Dict[str, float]:
    """CSV inputs available strictly before a historical match.

    CSV dates have no dependable timezone/kickoff metadata. Exclude the
    fixture date and preceding date, including malformed dates, rather than
    guessing when a previous-day match finished. Season and league averages
    must be cut off too, not just each team's goals.
    """
    try:
        cutoff = datetime.fromisoformat(before.replace("Z", "+00:00")).date()
    except (AttributeError, TypeError, ValueError):
        return {}
    rows = league_rows(league_code, season_code(cutoff), blocking=blocking)
    dated = []
    for row in rows:
        raw = (row.get("Date") or "").strip()
        when = None
        for fmt in ("%d/%m/%Y", "%d/%m/%y"):
            try:
                when = datetime.strptime(raw, fmt).date()
                break
            except ValueError:
                pass
        if when is not None and when < cutoff - timedelta(days=1):
            dated.append((when, row))
    dated.sort(key=lambda item: item[0])
    prior = [row for _, row in dated]
    result: Dict[str, float] = {}
    for name, home_col, away_col in (("cantos", "HC", "AC"), ("remates", "HST", "AST")):
        record = _side_record(prior, home_name, away_name, home_col, away_col)
        if not record:
            continue
        result.update(_as_payload(*record, name))
        pairs = [(_inteiro(row.get(home_col)), _inteiro(row.get(away_col))) for row in prior]
        pairs = [(h, a) for h, a in pairs if h is not None and a is not None]
        if len(pairs) >= 30:
            result[f"league_home_{'corners' if name == 'cantos' else 'shots'}_avg"] = round(sum(h for h, _ in pairs) / len(pairs), 3)
            result[f"league_away_{'corners' if name == 'cantos' else 'shots'}_avg"] = round(sum(a for _, a in pairs) / len(pairs), 3)
    return result

def match_corners(
    league_code: str,
    home_name: str,
    away_name: str,
    epoca: Optional[str] = None,
    blocking: bool = False,
) -> Optional[Tuple[int, int]]:
    """Os cantos que um jogo ja disputado deu, para o conferir.

    Devolve None enquanto o CSV nao trouxer esse jogo. O football-data.co.uk
    publica a jornada umas horas depois dela acabar, logo um jogo de hoje a
    noite so e conferivel amanha — e nao ter resposta ainda nao e o mesmo que
    ter dado zero cantos.
    """
    linhas = league_rows(league_code, epoca, blocking=blocking)
    if not linhas:
        return None

    nomes = _team_names(linhas)
    nome_casa = resolve_team(nomes, home_name)
    nome_fora = resolve_team(nomes, away_name)
    if not nome_casa or not nome_fora:
        return None

    for linha in linhas:
        if (linha.get("HomeTeam") or "").strip() != nome_casa:
            continue
        if (linha.get("AwayTeam") or "").strip() != nome_fora:
            continue
        hc, ac = _inteiro(linha.get("HC")), _inteiro(linha.get("AC"))
        if hc is None or ac is None:
            return None
        return hc, ac
    return None


def league_corner_averages(
    league_code: str, epoca: Optional[str] = None, blocking: bool = False
) -> Optional[Dict[str, float]]:
    """A base de cantos da própria liga, que é para onde o modelo encolhe."""
    linhas = league_rows(league_code, epoca, blocking=blocking)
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


def league_shot_averages(
    league_code: str, epoca: Optional[str] = None, blocking: bool = False
) -> Optional[Dict[str, float]]:
    """Os remates à baliza por jogo da própria liga.

    É o que converte remates em golos na escala certa: golos da liga a
    dividir por remates da liga dá a taxa de conversão daquela competição,
    medida e não assumida.
    """
    linhas = league_rows(league_code, epoca, blocking=blocking)
    casa = fora = jogos = 0
    for linha in linhas:
        h, a = _inteiro(linha.get("HST")), _inteiro(linha.get("AST"))
        if h is None or a is None:
            continue
        casa += h
        fora += a
        jogos += 1

    if jogos < 30:
        return None

    return {
        "league_home_shots_avg": round(casa / jogos, 3),
        "league_away_shots_avg": round(fora / jogos, 3),
    }


def unmatched(league_code: str, nomes: List[str], epoca: Optional[str] = None) -> List[str]:
    """Os nomes que o CSV desta liga não reconhece.

    Existe para a falta se ver. Sem isto, uma liga inteira podia ficar sem
    cantos por causa de dois nomes e ninguém dava por nada.
    """
    linhas = league_rows(league_code, epoca)
    if not linhas:
        return list(nomes)

    do_csv = _team_names(linhas)
    return [n for n in nomes if resolve_team(do_csv, n) is None]


def warm_up() -> None:
    """Manda buscar os oito CSV em linhas à parte, sem esperar por nenhum.

    Chamado no arranque. No plano gratuito do Render a instância adormece, e
    sem isto a primeira abertura do quadro depois de acordar saía sem cantos
    — correcta, porque não inventar é o desenho, mas vazia na única vez que
    alguém está mesmo a olhar.
    """
    epoca = season_code()
    for ficheiro in sorted(set(LEAGUE_FILES.values())):
        chave = f"{ficheiro}:{epoca}"
        with _lock:
            if chave in _a_descarregar or chave in _cache:
                continue
            _a_descarregar.add(chave)
        threading.Thread(
            target=_refresh, args=(chave, ficheiro, epoca), daemon=True
        ).start()
