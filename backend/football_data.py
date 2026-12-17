"""Optional match-data provider (football-data.org, free tier).

Best-effort by design: without an API key, or when the provider is unreachable,
every helper raises ProviderUnavailable and the app falls back to manual entry.
Only the competitions in SUPPORTED_LEAGUES offer auto-fill; every other ScoreLab
league keeps working exactly as before, filled by hand.

Quota strategy: one request per competition returns the whole season's matches.
Team splits, recent form and league averages are all computed locally from those
results, so a competition costs one request per cache window no matter how many
analyses are run against it.
"""

import concurrent.futures
import threading
import math
import json
import os
import time
from datetime import datetime, time as dt_time, timedelta, timezone
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, List, Optional, Set, Tuple

BASE_URL = "https://api.football-data.org/v4"
REQUEST_TIMEOUT = 20
MATCHES_TTL = 6 * 60 * 60
RECENT_WINDOW = 5
MIN_LEAGUE_SAMPLE = 20

# ScoreLab league key -> football-data.org competition code (free tier only).
SUPPORTED_LEAGUES: Dict[str, str] = {
    "Liga Portugal": "PPL",
    "Premier League": "PL",
    "Championship": "ELC",
    "La Liga": "PD",
    "Serie A": "SA",
    "Bundesliga": "BL1",
    "Ligue 1": "FL1",
    "Eredivisie": "DED",
    # National-team and continental competitions. The board was eight domestic
    # club leagues, and every bet placed in the app so far has been on a
    # national side or a small league — so nothing anybody actually backed was
    # ever on it, and the model sat idle while the bets were typed by hand.
    "Liga dos Campeões": "CL",
    "Campeonato da Europa": "EC",
    "Brasileirão": "BSA",
}

FINISHED_STATUSES = {"FINISHED", "AWARDED"}
UPCOMING_STATUSES = {"SCHEDULED", "TIMED"}
# O que o quadro leva, que é mais do que o que está por jogar.
#
# A fonte muda o estado de um jogo mal ele arranca: SCHEDULED/TIMED passa a
# IN_PLAY, depois PAUSED ao intervalo, e FINISHED no fim. Aceitar só os dois
# primeiros tirava do quadro todos os jogos de hoje à medida que a tarde
# passava — e tirar do quadro é tirar da aplicação inteira, porque é dele que
# a lista de inserir jogos se alimenta.
#
# Adiados e cancelados ficam de fora: têm uma hora marcada que já não quer
# dizer nada, e um jogo que não se vai jogar não é um jogo para escolher.
BOARD_STATUSES = UPCOMING_STATUSES | FINISHED_STATUSES | {
    "IN_PLAY",
    "PAUSED",
    "SUSPENDED",
}


class ProviderUnavailable(Exception):
    """Raised whenever live data cannot be served; callers fall back to manual."""


_cache: Dict[str, Tuple[float, Any]] = {}


def get_api_key() -> str:
    return (os.getenv("FOOTBALL_DATA_KEY") or "").strip()


def is_configured() -> bool:
    return bool(get_api_key())


def supported_leagues() -> List[str]:
    return sorted(SUPPORTED_LEAGUES.keys())


def _cache_get(key: str, ttl: int) -> Optional[Any]:
    entry = _cache.get(key)
    if not entry:
        return None
    stored_at, value = entry
    if time.time() - stored_at > ttl:
        _cache.pop(key, None)
        return None
    return value


def _cache_put(key: str, value: Any) -> None:
    _cache[key] = (time.time(), value)


def _competition_code(league_key: str) -> str:
    code = SUPPORTED_LEAGUES.get(league_key)
    if not code:
        raise ProviderUnavailable(
            f"'{league_key}' não tem dados automáticos gratuitos. "
            "Preenche os dados desta liga manualmente."
        )
    return code


# One wait, not a queue: a second 429 means the minute really is spent, and
# holding the request open any longer just moves the failure later.
MAX_RETRY_WAIT = 12.0
_retrying = threading.local()


def _retry_after(exc: "urllib.error.HTTPError") -> Optional[float]:
    """How long to wait before trying again, or None to give up now."""
    if getattr(_retrying, "busy", False):
        return None

    header = exc.headers.get("Retry-After") if exc.headers else None
    try:
        wait = float(header) if header else 6.0
    except (TypeError, ValueError):
        wait = 6.0

    return min(max(wait, 1.0), MAX_RETRY_WAIT)


# The free plan allows ten calls a minute and the board now covers twelve
# competitions, so a cold load cannot fit in one window however it is arranged.
# The two that do not fit are refused rather than queued: a page held open for
# a minute is worse than a board that arrives with two competitions missing and
# says so. It heals by itself — the ten that got through are cached for six
# hours, so the next load spends its whole allowance on the ones that did not.
RATE_LIMIT = 10
RATE_WINDOW = 60.0
# Long enough to absorb two people opening the app together, short enough that
# nobody watches a spinner for it.
MAX_SLOT_WAIT = 8.0

# What the board is allowed to wait instead.
#
# Eleven competitions are wired and the free plan allows ten requests a
# minute, so a board built from a cold cache is one request over the line —
# every time, not now and then. With eight seconds of patience the eleventh
# could never get a slot, and the eleventh was whichever sorts last: Serie A
# went missing from the board every single day, while its games were being
# played and every other page could read them.
#
# Waiting out the whole minute inside the request is not the way out of it:
# tried at seventy seconds, the host cut the connection and answered 502
# before the board was finished. No single request can outlast the
# provider's window, so this only buys the time a window that is already
# half spent needs to roll over.
#
# What closes the gap is the second pass of the night, forty minutes later:
# the ten that got through are cached for six hours and cost nothing, so the
# one that was left out is the only request there is to make.
BOARD_SLOT_WAIT = 25.0

_rate_lock = threading.Lock()
_recent_calls: List[float] = []


def _rotated(leagues: List[str]) -> List[str]:
    """The same competitions, starting at a different one each hour.

    They were always asked for in the same order, so when the allowance ran
    out it ran out on the same competition — the one that sorts last — and it
    was that competition, not a different one each time, that vanished from
    the board. Whoever has to lose should at least take turns.
    """
    if not leagues:
        return leagues

    offset = int(time.time() // 3600) % len(leagues)
    return leagues[offset:] + leagues[:offset]


def _wait_for_slot(max_wait: float = MAX_SLOT_WAIT) -> bool:
    """Take a slot from the provider's per-minute allowance, or report failure."""
    deadline = time.time() + max_wait

    while True:
        with _rate_lock:
            now = time.time()
            while _recent_calls and now - _recent_calls[0] >= RATE_WINDOW:
                _recent_calls.pop(0)
            if len(_recent_calls) < RATE_LIMIT:
                _recent_calls.append(now)
                return True
            sleep_for = RATE_WINDOW - (now - _recent_calls[0]) + 0.05

        remaining = deadline - time.time()
        if remaining <= 0:
            return False
        time.sleep(min(sleep_for, remaining, 1.0))


def _request(
    path: str,
    params: Optional[Dict[str, Any]] = None,
    patience: float = MAX_SLOT_WAIT,
) -> Dict[str, Any]:
    api_key = get_api_key()
    if not api_key:
        raise ProviderUnavailable("Fonte de dados não configurada.")

    url = f"{BASE_URL}{path}"
    if params:
        url = f"{url}?{urllib.parse.urlencode(params)}"

    request = urllib.request.Request(url, headers={"X-Auth-Token": api_key})

    if not _wait_for_slot(patience):
        raise ProviderUnavailable(
            "A fonte de dados só permite dez pedidos por minuto e esta competição "
            "ficou de fora desta vez. Volta a procurar daqui a um minuto."
        )

    try:
        with urllib.request.urlopen(request, timeout=REQUEST_TIMEOUT) as response:
            payload = json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        if exc.code == 429:
            # The free plan allows ten requests a minute and the board asks for
            # eight competitions at once, so this is the ordinary outcome of two
            # people opening the app together — not a broken competition. Giving
            # up here dropped a whole league from the board for everyone, which
            # is how a league can go missing while its games are being played.
            wait = _retry_after(exc)
            if wait is not None:
                time.sleep(wait)
                _retrying.busy = True
                try:
                    return _request(path, params, patience)
                finally:
                    _retrying.busy = False
            raise ProviderUnavailable(
                "Demasiados pedidos à fonte de dados. Tenta novamente daqui a um minuto."
            ) from exc
        if exc.code in (401, 403):
            raise ProviderUnavailable(
                "A chave da fonte de dados foi recusada ou esta competição não está "
                "incluída no plano gratuito."
            ) from exc
        raise ProviderUnavailable(f"Fonte de dados respondeu {exc.code}.") from exc
    except Exception as exc:  # network, timeout, malformed JSON
        raise ProviderUnavailable("Não foi possível contactar a fonte de dados.") from exc

    if not isinstance(payload, dict):
        raise ProviderUnavailable("Resposta inesperada da fonte de dados.")

    return payload


def available_competitions() -> Dict[str, Any]:
    """What this API key actually covers, in the provider's own words.

    The wired list is a guess until somebody asks. A competition missing from
    the board because it was never wired looks exactly like one the provider
    refuses, and both look like "there are no games" — so this asks outright,
    and marks which of the answers the board is already using.
    """
    payload = _request("/competitions")
    rows = []

    for competition in payload.get("competitions") or []:
        code = competition.get("code")
        season = competition.get("currentSeason") or {}
        rows.append(
            {
                "code": code,
                "name": competition.get("name"),
                "area": (competition.get("area") or {}).get("name"),
                "emblem": competition.get("emblem"),
                "type": competition.get("type"),
                "season_end": season.get("endDate"),
                "wired": code in set(SUPPORTED_LEAGUES.values()),
            }
        )

    rows.sort(key=lambda row: (not row["wired"], row["name"] or ""))
    return {
        "count": len(rows),
        "wired": sorted(SUPPORTED_LEAGUES.keys()),
        "competitions": rows,
    }


def get_season_matches(
    league_key: str,
    season: Optional[int] = None,
    patience: float = MAX_SLOT_WAIT,
) -> List[Dict[str, Any]]:
    code = _competition_code(league_key)
    cache_key = f"matches:{code}:{season or 'current'}"

    cached = _cache_get(cache_key, MATCHES_TTL)
    if cached is not None:
        return cached

    params = {"season": season} if season else None
    payload = _request(f"/competitions/{code}/matches", params, patience)
    matches = payload.get("matches")
    if not isinstance(matches, list):
        raise ProviderUnavailable("Resposta sem jogos para esta competição.")

    # Uma época vazia é uma falha, não uma notícia — e era guardada.
    #
    # O Championship tem 552 jogos. Quando a fonte responde 200 com a lista
    # vazia, isto punha [] na cache por seis horas e toda a aplicação
    # concluía que a competição não tinha jogos: saía do quadro sem entrar
    # em `unavailable`, porque ninguém tinha falhado, e sem entrar em
    # `skipped`, porque não havia fixturas para saltar. Desaparecia e não
    # havia número nenhum no ecrã que o explicasse.
    #
    # Aconteceu a 20 de Outubro às 15:26 e o quadro ficou sem o Championship
    # inteiro, com um jogo a começar às 18:45. Passa a ser um erro como
    # outro qualquer: aparece na lista das que não responderam, e não fica
    # guardado, por isso a tentativa seguinte volta a pedir.
    if not matches:
        raise ProviderUnavailable(
            "A fonte devolveu uma época sem jogos nenhuns."
        )

    _cache_put(cache_key, matches)
    return matches


def _full_time_goals(match: Dict[str, Any]) -> Tuple[Optional[int], Optional[int]]:
    full_time = (match.get("score") or {}).get("fullTime") or {}
    return full_time.get("home"), full_time.get("away")


def _is_finished(match: Dict[str, Any]) -> bool:
    return match.get("status") in FINISHED_STATUSES


def upcoming_fixtures(
    league_key: str,
    limit: int = 40,
    patience: float = MAX_SLOT_WAIT,
    statuses: Optional[Set[str]] = None,
    since: Optional[float] = None,
) -> List[Dict[str, Any]]:
    """As fixturas de uma competição, por omissão só as que estão por jogar.

    O quadro pede um conjunto mais largo (BOARD_STATUSES): precisa dos jogos
    de hoje mesmo depois do apito. Quem conta "quantos jogos vêm aí" continua
    a querer só os que ainda não começaram, e por isso o valor por omissão
    não muda.

    `since` corta pela hora antes de o `limit` cortar pelo número, e tem de
    ser assim: a época vem ordenada pela hora e as jornadas já jogadas estão
    à frente. Num campeonato com mais de cem jogos feitos, as cem primeiras
    fixturas são todas do passado, e quem quisesse os próximos sete dias
    ficava com uma lista inteira para deitar fora.
    """
    matches = get_season_matches(league_key, patience=patience)
    allowed = statuses or UPCOMING_STATUSES

    fixtures = []
    for match in matches:
        if match.get("status") not in allowed:
            continue
        if since is not None:
            stamp = _kickoff_stamp(match.get("utcDate") or "")
            if stamp is None or stamp < since:
                continue
        home = match.get("homeTeam") or {}
        away = match.get("awayTeam") or {}
        if not home.get("id") or not away.get("id"):
            continue
        fixtures.append(
            {
                "fixture_id": match.get("id"),
                "kickoff": match.get("utcDate"),
                "matchday": match.get("matchday"),
                "home_id": home.get("id"),
                "home_name": home.get("shortName") or home.get("name"),
                "home_crest": home.get("crest"),
                "home_tla": home.get("tla"),
                "away_id": away.get("id"),
                "away_name": away.get("shortName") or away.get("name"),
                "away_crest": away.get("crest"),
                "away_tla": away.get("tla"),
            }
        )

    fixtures.sort(key=lambda item: item.get("kickoff") or "")
    return fixtures[:limit]


def _start_of_today() -> float:
    """O primeiro segundo do dia de hoje, em UTC.

    O quadro cortava em "agora": um jogo das 15:00 saía dele às 15:01 e,
    com ele, saía de toda a aplicação. Mas quem aposta às 14:30 regista a
    aposta às 20:00, e o quadro é o sítio de onde essa aposta se escolhe —
    o jogo tem de lá continuar. É também a única maneira de a linha do
    quadro poder dizer, mais tarde, se o que previu entrou.

    Um jogo a decorrer não é um jogo para apostar, e isso resolve-se onde a
    pergunta se faz: a lista de inserir jogos marca-o, e a linha do quadro
    diz "A decorrer" em vez da hora.
    """
    start = datetime.combine(
        datetime.now(timezone.utc).date(),
        dt_time.min,
        tzinfo=timezone.utc,
    )
    return start.timestamp()


def _end_of_day(days: int) -> float:
    """The last second of the day N days from now, in UTC.

    Counting seven times twenty-four hours from the moment of the request cut
    the seventh day in half: asked at lunchtime, the board offered that day's
    early kickoffs and dropped everything from the afternoon on. A day is
    either on the board or it is not.
    """
    end = datetime.combine(
        datetime.now(timezone.utc).date() + timedelta(days=days),
        dt_time.max,
        tzinfo=timezone.utc,
    )
    return end.timestamp()


def matches_for_days(
    days: int = 7, patience: float = MAX_SLOT_WAIT
) -> Dict[str, Any]:
    """Every analysable fixture across the covered competitions, next N days.

    Competitions that fail are skipped instead of breaking the whole board, so a
    single unavailable league never hides the rest.
    """
    floor = _start_of_today()
    horizon = _end_of_day(max(1, days))
    board: List[Dict[str, Any]] = []
    unavailable: List[str] = []

    def load(league_key: str):
        try:
            return (
                league_key,
                upcoming_fixtures(
                    league_key,
                    limit=100,
                    patience=patience,
                    statuses=BOARD_STATUSES,
                    since=floor,
                ),
                None,
            )
        except ProviderUnavailable as exc:
            return league_key, [], exc

    # Fetch the competitions concurrently: sequentially this is 8 round trips
    # and makes the first (cold cache) load painfully slow.
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(load, _rotated(supported_leagues())))

    for league_key, fixtures, failure in results:
        if failure is not None:
            unavailable.append(league_key)
            continue

        for fixture in fixtures:
            kickoff = fixture.get("kickoff")
            if not kickoff:
                continue
            stamp = _kickoff_stamp(kickoff)
            if stamp is None:
                continue
            # Do princípio do dia de hoje até ao fim do último dia coberto.
            # Era de "agora" em diante, e isso apagava do quadro os jogos de
            # hoje à medida que a tarde passava: quem apostou às 14:30 e foi
            # registar às 20:00 já não encontrava o jogo em lado nenhum, e a
            # linha do quadro nunca chegava a poder dizer se acertou.
            if stamp < floor or stamp > horizon:
                continue
            board.append({**fixture, "league": league_key})

    board.sort(key=lambda item: item.get("kickoff") or "")
    return {"matches": board, "unavailable": unavailable}


def league_diagnostics(days: int = 7) -> Dict[str, Any]:
    """One row per competition: does it answer, and what does it actually hold?

    The board hides a failure by design — one dead competition must not take the
    other seven down — which means a competition can go missing for days without
    anyone being told. This is the page that says why: the provider's own error
    for the ones that fail, and the counts for the ones that work, so "there are
    Dutch games on and I see none" has an answer instead of a guess.

    `window_statuses` conta, por estado, tudo o que a fonte tem marcado para
    os dias cobertos. Sem isso a página sabia dizer que uma competição estava
    vazia mas não porquê: a Liga dos Campeões tinha dezoito jogos marcados
    para terça e quarta e apareceu a zero, e as contas não fechavam com nada
    do que estava escrito. O estado é a resposta, e era o único número que
    faltava.
    """
    floor = _start_of_today()
    horizon = _end_of_day(max(1, days))
    now = time.time()

    def probe(league_key: str) -> Dict[str, Any]:
        row: Dict[str, Any] = {
            "league": league_key,
            "code": SUPPORTED_LEAGUES[league_key],
            "ok": False,
            "error": None,
            "matches": 0,
            "finished": 0,
            "upcoming": 0,
            "within_days": 0,
            "window_statuses": {},
            "next_kickoff": None,
            "season": None,
        }

        try:
            matches = get_season_matches(league_key)
        except ProviderUnavailable as exc:
            row["error"] = str(exc)
            return row
        except Exception as exc:  # noqa: BLE001 - reported, never raised on
            row["error"] = f"Erro inesperado: {exc}"
            return row

        row["ok"] = True
        row["matches"] = len(matches)

        kickoffs: List[str] = []
        janela: Dict[str, int] = {}
        for match in matches:
            estado = match.get("status") or "?"
            stamp = _kickoff_stamp(match.get("utcDate") or "")
            na_janela = stamp is not None and floor <= stamp <= horizon
            if na_janela:
                janela[estado] = janela.get(estado, 0) + 1

            if _is_finished(match):
                row["finished"] += 1
                continue
            if estado not in UPCOMING_STATUSES:
                continue

            row["upcoming"] += 1
            if na_janela:
                row["within_days"] += 1
            if stamp is not None and stamp >= now:
                kickoffs.append(match["utcDate"])

        row["window_statuses"] = dict(sorted(janela.items()))
        if kickoffs:
            row["next_kickoff"] = min(kickoffs)
        if matches:
            row["season"] = ((matches[0].get("season") or {}).get("startDate") or "")[:4]

        return row

    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        rows = list(pool.map(probe, supported_leagues()))

    return {
        "configured": is_configured(),
        "days": days,
        "leagues": rows,
        "failing": [row["league"] for row in rows if not row["ok"]],
        "empty": [row["league"] for row in rows if row["ok"] and row["within_days"] == 0],
    }


def results_for_fixtures(
    league_key: str, fixture_ids: List[int]
) -> List[Dict[str, Any]]:
    """Final scores for fixtures already analysed.

    Served from the same season cache the auto-fill uses, so checking results
    for a whole history of analyses costs no extra quota.
    """
    matches = get_season_matches(league_key)
    by_id = {match.get("id"): match for match in matches}

    results: List[Dict[str, Any]] = []
    for fixture_id in fixture_ids:
        match = by_id.get(fixture_id)
        if not match:
            continue

        home_goals, away_goals = _full_time_goals(match)
        finished = _is_finished(match) and home_goals is not None and away_goals is not None
        home_team = match.get("homeTeam") or {}
        away_team = match.get("awayTeam") or {}

        results.append(
            {
                "fixture_id": fixture_id,
                "status": match.get("status"),
                "finished": finished,
                "home_goals": home_goals if finished else None,
                "away_goals": away_goals if finished else None,
                "kickoff": match.get("utcDate"),
                "home_name": home_team.get("shortName") or home_team.get("name"),
                "home_crest": home_team.get("crest"),
                "home_tla": home_team.get("tla"),
                "away_name": away_team.get("shortName") or away_team.get("name"),
                "away_crest": away_team.get("crest"),
                "away_tla": away_team.get("tla"),
            }
        )

    return results


def _kickoff_stamp(kickoff: str) -> Optional[float]:
    """An ISO-8601 UTC kickoff as a Unix timestamp, or None if unparseable."""
    try:
        return (
            time.mktime(time.strptime(kickoff.replace("Z", "UTC"), "%Y-%m-%dT%H:%M:%S%Z"))
            - time.timezone
        )
    except (ValueError, AttributeError):
        return None


def _played_before(match: Dict[str, Any], before: Optional[str]) -> bool:
    """Use only historical results that were plausibly finished before kickoff.

    The provider exposes the scheduled kickoff and today's final status, not
    when the result became available. A previous kickoff is not proof of a
    finished result. Conservatively exclude the fixture date and the preceding
    UTC date. Invalid/missing timestamps are never evidence of a past result.
    """
    if before is None:
        return True
    try:
        cutoff = datetime.fromisoformat(before.replace("Z", "+00:00")).date()
        kicked_off = datetime.fromisoformat(match["utcDate"].replace("Z", "+00:00")).date()
    except (AttributeError, KeyError, TypeError, ValueError):
        return False
    return kicked_off < cutoff - timedelta(days=1)


def _team_side_record(
    matches: List[Dict[str, Any]],
    team_id: int,
    side: str,
    before: Optional[str] = None,
) -> Dict[str, int]:
    """Season and recent goal record for a team, restricted to home or away games."""
    key = "homeTeam" if side == "home" else "awayTeam"

    played = []
    for match in matches:
        if not _is_finished(match):
            continue
        if not _played_before(match, before):
            continue
        if (match.get(key) or {}).get("id") != team_id:
            continue
        home_goals, away_goals = _full_time_goals(match)
        if home_goals is None or away_goals is None:
            continue
        scored, conceded = (
            (home_goals, away_goals) if side == "home" else (away_goals, home_goals)
        )
        played.append(
            {
                "date": match.get("utcDate") or "",
                "scored": scored,
                "conceded": conceded,
            }
        )

    played.sort(key=lambda item: item["date"])
    recent = played[-RECENT_WINDOW:]

    return {
        "games": len(played),
        "scored": sum(item["scored"] for item in played),
        "conceded": sum(item["conceded"] for item in played),
        "recent_games": len(recent),
        "recent_scored": sum(item["scored"] for item in recent),
        "recent_conceded": sum(item["conceded"] for item in recent),
    }


def league_goal_averages(
    matches: List[Dict[str, Any]], before: Optional[str] = None
) -> Dict[str, float]:
    played = 0
    home_goals = 0
    away_goals = 0

    for match in matches:
        if not _is_finished(match):
            continue
        if not _played_before(match, before):
            continue
        home, away = _full_time_goals(match)
        if home is None or away is None:
            continue
        played += 1
        home_goals += home
        away_goals += away

    if played < MIN_LEAGUE_SAMPLE:
        return {}

    return {
        "league_home_goals_avg": round(home_goals / played, 2),
        "league_away_goals_avg": round(away_goals / played, 2),
        "sample_matches": played,
    }


def calibration() -> Dict[str, Any]:
    """Measured goal averages for every covered competition.

    These come from actual results of the season in progress, so they replace
    the hand-entered presets whenever live data exists.
    """

    def measure(league_key: str):
        try:
            matches = get_season_matches(league_key)
        except ProviderUnavailable:
            return league_key, None
        return league_key, league_goal_averages(matches) or None

    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(measure, supported_leagues()))

    return {
        "leagues": {key: value for key, value in results if value},
        "pending": [key for key, value in results if not value],
    }


def _fair_share(board: List[Dict[str, Any]], limit: int) -> List[Dict[str, Any]]:
    """Trim the board without letting any competition fall off it.

    Cutting the sorted list at a fixed length removes the latest kickoffs,
    which on a busy week is an entire competition — the one that plays at the
    weekend. Taking a turn from each competition instead means a cut costs
    every league its last game rather than costing one league all of them.

    The turn is taken per competition *and per day*. Taken per competition
    alone, a league that plays twice in a week spends its whole turn on the
    first day: the Championship had eight games on one day and four on the
    next, and the board showed the eight and a single one of the four. A day
    with four games of a competition now shows four, or shows them short by
    the same amount as everybody else's.
    """
    if len(board) <= limit:
        return board

    by_league: Dict[str, List[Dict[str, Any]]] = {}
    for match in board:
        day = (match.get("kickoff") or "")[:10]
        by_league.setdefault(f"{match['league']}|{day}", []).append(match)

    picked: List[Dict[str, Any]] = []
    round_number = 0
    while len(picked) < limit:
        added = False
        for fixtures in by_league.values():
            if round_number < len(fixtures) and len(picked) < limit:
                picked.append(fixtures[round_number])
                added = True
        if not added:
            break
        round_number += 1

    picked.sort(key=lambda item: item["kickoff"] or "")
    return picked


def probability_board(days: int = 7, limit: int = 140) -> Dict[str, Any]:
    """Every analysable fixture, forecast and ranked by its strongest signal.

    Reuses matches_for_days and build_prefill, so it costs nothing beyond
    what those already fetch and cache: this only adds a numpy simulation
    per fixture, no extra requests to the data provider.
    """
    # Imported here, not at module load: model.py has no reason to know this
    # module exists, and importing it up top would make every football_data
    # call pay numpy's import cost even when only fixtures are needed.
    from model import pick_headline_market, probabilidades_jogo
    from schemas import ProbabilityRequest

    board = matches_for_days(days, patience=BOARD_SLOT_WAIT)
    ranked: List[Dict[str, Any]] = []
    skipped = 0
    # One lookup per competition, not per game: the rates are arithmetic over
    # a season already in the cache, but a board holds eighty games.
    base_rates: Dict[str, Dict[str, float]] = {}

    for fixture in board["matches"]:
        try:
            prefill = build_prefill(fixture["league"], fixture["fixture_id"])
            averages = prefill.get("league_averages") or {}
            data = ProbabilityRequest(
                equipa_casa=prefill["equipa_casa"],
                equipa_fora=prefill["equipa_fora"],
                liga=fixture["league"],
                jogos_casa=prefill["jogos_casa"],
                golos_marcados_casa=prefill["golos_marcados_casa"],
                golos_sofridos_casa=prefill["golos_sofridos_casa"],
                jogos_casa_rec=prefill["jogos_casa_rec"],
                golos_marcados_casa_rec=prefill["golos_marcados_casa_rec"],
                golos_sofridos_casa_rec=prefill["golos_sofridos_casa_rec"],
                jogos_fora=prefill["jogos_fora"],
                golos_marcados_fora=prefill["golos_marcados_fora"],
                golos_sofridos_fora=prefill["golos_sofridos_fora"],
                jogos_fora_rec=prefill["jogos_fora_rec"],
                golos_marcados_fora_rec=prefill["golos_marcados_fora_rec"],
                golos_sofridos_fora_rec=prefill["golos_sofridos_fora_rec"],
                **(
                    {
                        "league_home_goals_avg": averages["league_home_goals_avg"],
                        "league_away_goals_avg": averages["league_away_goals_avg"],
                    }
                    if averages
                    else {}
                ),
                **prefill.get("forma_csv", {}),
            )
            result = probabilidades_jogo(data)
            # Against the competition's own rates, so the game is led with
            # what the model claims to know rather than with whichever
            # market that league makes easy.
            rates = base_rates.setdefault(
                fixture["league"], league_base_rates(fixture["league"])
            )
            headline = pick_headline_market(result["mercados"], rates)
        except ProviderUnavailable:
            skipped += 1
            continue
        except Exception:
            # One malformed fixture must never take the whole board down.
            skipped += 1
            continue

        ranked.append(
            {
                "fixture_id": fixture["fixture_id"],
                "league": fixture["league"],
                "home_name": fixture["home_name"],
                "away_name": fixture["away_name"],
                # O emblema vem no mesmo payload de onde vem o nome, e a
                # fonte serve-o de um CDN sem chave: custa zero pedidos e
                # zero chaves. Estava a ser lido e deitado fora — a aplicação
                # pedia os dados que tinham os emblemas e ficava sem eles.
                # As três letras ficam para quando a imagem falta ou falha.
                "home_crest": fixture.get("home_crest"),
                "home_tla": fixture.get("home_tla"),
                "away_crest": fixture.get("away_crest"),
                "away_tla": fixture.get("away_tla"),
                "kickoff": fixture.get("kickoff"),
                "headline_market": headline["mercado"],
                "headline_pct": headline["probabilidade_pct"],
                # What that market does in this competition anyway, and how
                # far above it the model is willing to go on this game.
                "league_pct": rates.get(headline["mercado"]),
                "edge_pp": (
                    round(headline["probabilidade_pct"] - rates[headline["mercado"]], 1)
                    if rates.get(headline["mercado"]) is not None
                    else None
                ),
                "amostra_pct": result["amostra_pct"],
                "amostra_label": result["amostra_label"],
                "lambda_casa": result["lambda_casa"],
                "lambda_fora": result["lambda_fora"],
                "total_golos_esperados": result["total_golos_esperados"],
                # Nulos quando o jogo nao tem historico de cantos, que sao as
                # competicoes sem fonte. Tem de ir declarado no esquema ou o
                # FastAPI deita-o fora a saida — ver ProbabilityBoardMatch.
                "total_cantos_esperados": result.get("total_cantos_esperados"),
                "lambda_cantos_casa": result.get("lambda_cantos_casa"),
                "lambda_cantos_fora": result.get("lambda_cantos_fora"),
                "mercados": result["mercados"],
                "matriz_resultados": result.get("matriz_resultados"),
            }
        )

    ranked.sort(key=lambda item: item["kickoff"] or "")
    shown = _fair_share(ranked, limit)

    return {
        "matches": shown,
        "truncated": len(ranked) - len(shown),
        "unavailable": board["unavailable"],
        "skipped": skipped,
    }


# The board, after the fact. One simulation per played fixture, at the same
# reduced precision a whole season is scored with.
RESULTS_ITERATIONS = 2_000
RESULTS_TTL = 3 * 60 * 60
MAX_RESULT_MATCHES = 140


def _rates_before(
    recent: List[Tuple[str, List[Dict[str, Any]], Dict[str, Any]]],
) -> Dict[int, Dict[str, float]]:
    """Each competition's market rates as they stood before each game.

    Walked once per competition, in order, snapshotting the rates on the way
    past: counting them again from scratch for every game would settle the
    same season a hundred times over. Using the finished season instead would
    hand the choice of market a result that had not happened yet.
    """
    from model import PROBABILITY_MARKETS, settle_markets

    wanted: Dict[str, Dict[str, Any]] = {}
    for league_key, matches, played in recent:
        entry = wanted.setdefault(league_key, {"matches": matches, "ids": set()})
        entry["ids"].add(played.get("id"))

    snapshots: Dict[int, Dict[str, float]] = {}

    for entry in wanted.values():
        ordered = sorted(
            (
                match
                for match in entry["matches"]
                if _is_finished(match) and None not in _full_time_goals(match)
            ),
            key=lambda match: match.get("utcDate") or "",
        )

        hits = {name: 0 for name, _ in PROBABILITY_MARKETS}
        total = 0

        # Advance only through results safely before the target, rather than
        # immediately consuming earlier kickoffs that may still be playing.
        cursor = 0
        for match in ordered:
            cutoff = match.get("utcDate")
            if not cutoff:
                continue
            while cursor < len(ordered):
                if _kickoff_stamp(ordered[cursor].get("utcDate") or "") is None:
                    cursor += 1
                    continue
                if not _played_before(ordered[cursor], cutoff):
                    break
                home_goals, away_goals = _full_time_goals(ordered[cursor])
                settled = settle_markets(home_goals, away_goals)
                for name in hits:
                    if settled.get(name):
                        hits[name] += 1
                total += 1
                cursor += 1
            if match.get("id") in entry["ids"]:
                snapshots[match["id"]] = (
                    {name: round(100 * landed / total, 1) for name, landed in hits.items()}
                    if total >= MIN_LEAGUE_SAMPLE else {}
                )

    return snapshots


def _start_of_day(days_ago: int) -> float:
    """Midnight UTC, that many days back."""
    start = datetime.combine(
        datetime.now(timezone.utc).date() - timedelta(days=max(0, days_ago)),
        dt_time.min,
        tzinfo=timezone.utc,
    )
    return start.timestamp()


def board_results(days: int = 7, limit: int = MAX_RESULT_MATCHES) -> Dict[str, Any]:
    """What the model said, on the games already played in the last N days.

    The board says what is about to happen and is gone by the next morning,
    so there was never anywhere to see whether any of it came true. This is
    that board, scored: each played fixture forecast again from the league as
    it stood before its own kickoff — never from a season that already holds
    the result — and every market it forecast marked against the final score.

    Era só um mercado por jogo, o que o quadro pôs à frente, com a razão de
    que é essa a linha por que o modelo se deixa julgar. Mas a tabela que se
    abre num jogo tem quinze linhas, e depois do apito catorze delas ficavam
    por verificar — uma previsão que ninguém podia voltar a medir, porque
    refazê-la exige a época como estava antes daquele jogo. O resultado
    decide-as todas ao mesmo tempo, e a simulação já foi feita.

    O mercado da frente continua a ter nome próprio no que vai daqui
    (`headline_market`, `landed`): é por ele que o quadro se apresenta, e
    misturá-lo com os outros numa média seria deixar de poder dizer como
    correu aquilo que foi mesmo sugerido.
    """
    from model import pick_headline_market, probabilidades_jogo, settle_markets
    from schemas import ProbabilityRequest

    days = max(1, min(days, 14))
    cache_key = f"board-results:{days}"
    cached = _cache_get(cache_key, RESULTS_TTL)
    if cached is not None:
        return cached

    now = time.time()
    floor = _start_of_day(days - 1)
    unavailable: List[str] = []

    def load(league_key: str):
        try:
            return (
                league_key,
                get_season_matches(league_key, patience=BOARD_SLOT_WAIT),
                None,
            )
        except ProviderUnavailable as exc:
            return league_key, [], exc

    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        seasons = list(pool.map(load, _rotated(supported_leagues())))

    recent: List[Tuple[str, List[Dict[str, Any]], Dict[str, Any]]] = []
    for league_key, matches, failure in seasons:
        if failure is not None:
            unavailable.append(league_key)
            continue

        for played in matches:
            if not _is_finished(played):
                continue
            home_goals, away_goals = _full_time_goals(played)
            if home_goals is None or away_goals is None:
                continue
            stamp = _kickoff_stamp(played.get("utcDate") or "")
            if stamp is None or stamp < floor or stamp > now:
                continue
            recent.append((league_key, matches, played))

    # Newest first, and capped: the oldest game of a fortnight is the one
    # nobody scrolls to, and every one of these costs a simulation.
    recent.sort(key=lambda item: item[2].get("utcDate") or "", reverse=True)
    recent = recent[:limit]

    # The competition's rates as they stood before each of these games, so the
    # market led with is chosen the way the board chooses it — and chosen
    # without the benefit of the games that had not been played yet.
    rates_before = _rates_before(recent)

    scored: List[Dict[str, Any]] = []
    skipped = 0

    for league_key, matches, played in recent:
        kickoff = played.get("utcDate")
        home_goals, away_goals = _full_time_goals(played)

        try:
            prefill = _prefill_for_match(matches, played, league_key, before=kickoff)
            averages = prefill.get("league_averages") or {}
            data = ProbabilityRequest(
                equipa_casa=prefill["equipa_casa"],
                equipa_fora=prefill["equipa_fora"],
                liga=league_key,
                jogos_casa=prefill["jogos_casa"],
                golos_marcados_casa=prefill["golos_marcados_casa"],
                golos_sofridos_casa=prefill["golos_sofridos_casa"],
                jogos_casa_rec=prefill["jogos_casa_rec"],
                golos_marcados_casa_rec=prefill["golos_marcados_casa_rec"],
                golos_sofridos_casa_rec=prefill["golos_sofridos_casa_rec"],
                jogos_fora=prefill["jogos_fora"],
                golos_marcados_fora=prefill["golos_marcados_fora"],
                golos_sofridos_fora=prefill["golos_sofridos_fora"],
                jogos_fora_rec=prefill["jogos_fora_rec"],
                golos_marcados_fora_rec=prefill["golos_marcados_fora_rec"],
                golos_sofridos_fora_rec=prefill["golos_sofridos_fora_rec"],
                **(
                    {
                        "league_home_goals_avg": averages["league_home_goals_avg"],
                        "league_away_goals_avg": averages["league_away_goals_avg"],
                    }
                    if averages
                    else {}
                ),
                **prefill.get("forma_csv", {}),
            )
            forecast = probabilidades_jogo(data, iterations=RESULTS_ITERATIONS)
            rates = rates_before.get(played.get("id")) or {}
            headline = pick_headline_market(forecast["mercados"], rates)
            # The runner-up, to measure whether a lonely favourite is a
            # better bet than one the model could barely separate.
            others = sorted(
                (
                    m["probabilidade_pct"]
                    for m in forecast["mercados"]
                    if m["mercado"] != headline["mercado"]
                ),
                reverse=True,
            )
        except ProviderUnavailable:
            # Nothing played before it: not a miss, simply not scoreable.
            skipped += 1
            continue
        except Exception:
            skipped += 1
            continue

        outcomes = settle_markets(home_goals, away_goals)
        landed = outcomes.get(headline["mercado"])
        if landed is None:
            skipped += 1
            continue

        # Os cantos conferem-se à parte porque vêm de outra fonte, e podem
        # não estar lá ainda: o football-data.co.uk publica a jornada umas
        # horas depois dela acabar, logo um jogo desta noite só é conferível
        # amanhã. Não ter resposta não é o mesmo que ter dado zero cantos, e
        # por isso os mercados de cantos ficam simplesmente de fora da
        # contagem em vez de entrarem como falhados.
        from fd_form import match_corners
        from corners import settle_corner_markets

        nome_casa = (played.get("homeTeam") or {}).get("shortName") or (
            played.get("homeTeam") or {}
        ).get("name")
        nome_fora = (played.get("awayTeam") or {}).get("shortName") or (
            played.get("awayTeam") or {}
        ).get("name")

        cantos_reais = None
        if nome_casa and nome_fora:
            # Sempre a epoca actual: isto confere os jogos dos ultimos dias.
            cantos_reais = match_corners(league_key, nome_casa, nome_fora)
        if cantos_reais:
            outcomes.update(settle_corner_markets(*cantos_reais))

        # Todos os mercados marcados, e não só o que ficou à frente.
        #
        # A tabela que se abre num jogo tem quinze linhas, e depois do apito
        # catorze delas continuavam a ser uma previsão por verificar. O
        # resultado decide-as todas ao mesmo tempo e de graça: a simulação já
        # foi feita e o marcador já cá está. Guardar só uma era deitar fora
        # catorze medições por jogo que ninguém mais ia poder fazer, porque a
        # previsão tem de ser refeita a partir da época anterior ao jogo e
        # isso não se recupera depois.
        marked = [
            {
                "mercado": market["mercado"],
                "probabilidade_pct": market["probabilidade_pct"],
                "landed": bool(outcomes[market["mercado"]]),
            }
            for market in forecast["mercados"]
            if outcomes.get(market["mercado"]) is not None
        ]

        scored.append(
            {
                "fixture_id": played.get("id"),
                "league": league_key,
                "home_name": (played.get("homeTeam") or {}).get("shortName")
                or (played.get("homeTeam") or {}).get("name"),
                "home_crest": (played.get("homeTeam") or {}).get("crest"),
                "home_tla": (played.get("homeTeam") or {}).get("tla"),
                "away_name": (played.get("awayTeam") or {}).get("shortName")
                or (played.get("awayTeam") or {}).get("name"),
                "away_crest": (played.get("awayTeam") or {}).get("crest"),
                "away_tla": (played.get("awayTeam") or {}).get("tla"),
                "kickoff": kickoff,
                "home_goals": home_goals,
                "away_goals": away_goals,
                # Nulos quando a jornada ainda nao foi publicada na fonte dos
                # cantos. Nulo quer dizer "ainda nao se sabe", nao "zero".
                "home_corners": cantos_reais[0] if cantos_reais else None,
                "away_corners": cantos_reais[1] if cantos_reais else None,
                "total_cantos_esperados": forecast.get("total_cantos_esperados"),
                "headline_market": headline["mercado"],
                "headline_pct": headline["probabilidade_pct"],
                "league_pct": rates.get(headline["mercado"]),
                "edge_pp": (
                    round(headline["probabilidade_pct"] - rates[headline["mercado"]], 1)
                    if rates.get(headline["mercado"]) is not None
                    else None
                ),
                # Everything the forecast knew, kept with the result. A
                # record of what was said and what happened is only worth
                # mining if it also holds what it was said from.
                "amostra_pct": forecast["amostra_pct"],
                "amostra_label": forecast["amostra_label"],
                "lambda_casa": forecast["lambda_casa"],
                "lambda_fora": forecast["lambda_fora"],
                "total_golos_esperados": forecast["total_golos_esperados"],
                "runner_up_pp": (
                    round(headline["probabilidade_pct"] - others[0], 1)
                    if others
                    else None
                ),
                "landed": bool(landed),
                "mercados": marked,
                "markets_scored": len(marked),
                "markets_hit": sum(1 for market in marked if market["landed"]),
            }
        )

    hits = sum(1 for row in scored if row["landed"])
    said = sum(row["headline_pct"] for row in scored)
    # A mesma conta sobre tudo o que foi dito, e não só sobre a linha de
    # cima: quinze mercados por jogo são quinze medições, e é sobre elas que
    # se pode dizer alguma coisa sobre o modelo com um fim-de-semana de
    # jogos em vez de com um mês.
    market_rows = sum(row["markets_scored"] for row in scored)
    market_hits = sum(row["markets_hit"] for row in scored)
    market_said = sum(
        market["probabilidade_pct"]
        for row in scored
        for market in row["mercados"]
    )

    payload = {
        "matches": scored,
        "played": len(scored),
        "hits": hits,
        # What the model called, against what it said it was calling: a hit
        # rate alone cannot tell a sharp model from a timid one.
        "hit_pct": round(hits / len(scored) * 100, 1) if scored else 0.0,
        "predicted_pct": round(said / len(scored), 1) if scored else 0.0,
        "markets_played": market_rows,
        "markets_hits": market_hits,
        "markets_hit_pct": (
            round(market_hits / market_rows * 100, 1) if market_rows else 0.0
        ),
        "markets_predicted_pct": (
            round(market_said / market_rows, 1) if market_rows else 0.0
        ),
        "days": days,
        "unavailable": unavailable,
        "skipped": skipped,
    }

    _cache_put(cache_key, payload)
    return payload


def build_prefill(league_key: str, fixture_id: int) -> Dict[str, Any]:
    matches = get_season_matches(league_key)

    target = next(
        (match for match in matches if match.get("id") == fixture_id), None
    )
    if not target:
        raise ProviderUnavailable("Jogo não encontrado nesta competição.")

    return _prefill_for_match(matches, target, league_key)


def _prefill_for_match(
    matches: List[Dict[str, Any]],
    target: Dict[str, Any],
    league_key: str,
    before: Optional[str] = None,
) -> Dict[str, Any]:
    """Model inputs for one fixture.

    `before` cuts the history off at a moment in time. Scoring past forecasts
    passes the fixture's own kickoff, which is the difference between measuring
    the model and flattering it with results it could not have had.
    """
    fixture_id = target.get("id")
    home_team = target.get("homeTeam") or {}
    away_team = target.get("awayTeam") or {}
    home_id = home_team.get("id")
    away_id = away_team.get("id")
    if not home_id or not away_id:
        raise ProviderUnavailable("Jogo sem equipas identificadas.")

    home = _team_side_record(matches, home_id, "home", before)
    away = _team_side_record(matches, away_id, "away", before)

    if home["games"] == 0 and away["games"] == 0:
        raise ProviderUnavailable(
            "Ainda não há jogos disputados suficientes para preencher este jogo. "
            "Preenche os dados manualmente."
        )

    payload: Dict[str, Any] = {
        # Carried into the saved analysis so the result can be matched back to
        # this exact fixture later, without name-guessing.
        "fixture_id": fixture_id,
        "league": league_key,
        "kickoff": target.get("utcDate"),
        "equipa_casa": home_team.get("shortName") or home_team.get("name") or "",
        "equipa_fora": away_team.get("shortName") or away_team.get("name") or "",
        "jogos_casa": home["games"],
        "golos_marcados_casa": home["scored"],
        "golos_sofridos_casa": home["conceded"],
        "jogos_casa_rec": home["recent_games"],
        "golos_marcados_casa_rec": home["recent_scored"],
        "golos_sofridos_casa_rec": home["recent_conceded"],
        "jogos_fora": away["games"],
        "golos_marcados_fora": away["scored"],
        "golos_sofridos_fora": away["conceded"],
        "jogos_fora_rec": away["recent_games"],
        "golos_marcados_fora_rec": away["recent_scored"],
        "golos_sofridos_fora_rec": away["recent_conceded"],
        "source": {"provider": "football-data.org", "league": league_key},
    }

    averages = league_goal_averages(matches, before)
    if averages:
        payload["league_averages"] = averages

    if before is not None:
        # A historical forecast cannot read the current full-season CSV.
        from fd_form import historical_form
        historic = historical_form(league_key, payload["equipa_casa"], payload["equipa_fora"], before)
        if historic:
            payload["forma_csv"] = historic
        return payload

    # Os cantos vêm de outro sítio, porque este fornecedor não os tem: ver
    # backend/fd_form.py. Falham em silêncio de propósito — sem cantos o
    # jogo continua a ter tudo o resto, e o motor não inventa a média da liga.
    from fd_form import (
        corner_record,
        league_corner_averages,
        league_shot_averages,
        shots_record,
    )

    cantos = corner_record(league_key, payload["equipa_casa"], payload["equipa_fora"])
    if cantos:
        payload["forma_csv"] = dict(cantos)
        base_cantos = league_corner_averages(league_key)
        if base_cantos:
            payload["forma_csv"].update(base_cantos)

    # Os remates à baliza vão para o λ dos GOLOS, não para um mercado
    # próprio: são a mesma intenção que um golo com menos sorte pelo meio, e
    # entram com peso 0,70 na forma de cada equipa. Ver GOALS_FROM_SHOTS.
    #
    # Viajam na mesma chave que os cantos — "forma_csv", e não "cantos",
    # porque chamar-lhe cantos seria mentir sobre o que lá vai — já que os
    # dois saem do mesmo ficheiro e do mesmo pedido.
    remates = shots_record(league_key, payload["equipa_casa"], payload["equipa_fora"])
    if remates:
        payload.setdefault("forma_csv", {}).update(remates)
        base_remates = league_shot_averages(league_key)
        if base_remates:
            payload["forma_csv"].update(base_remates)

    return payload


# Scoring a season costs one simulation per fixture, so it runs at reduced
# precision: see estimate_market_distributions for why that is safe here.
ACCURACY_ITERATIONS = 2_000
ACCURACY_TTL = 6 * 60 * 60
CALIBRATION_BUCKET_PCT = 10

# Five of the fifteen markets the board forecasts are the exact mirror of
# another one: "Menos de 2.5" is true whenever "Mais de 2.5" is false, and a
# probability and its complement score identically. Counting both would weigh
# those events twice and make the calibration curve symmetric by construction
# rather than by merit, so the totals count one side of each pair. The mirrors
# still get their own row in the per-market table, where they are worth reading
# on their own terms.
# O lado "menos" de cada linha. Fica fora das somas porque sai sempre que o
# "mais" nao sai: contar os dois e contar o mesmo jogo duas vezes, uma de
# cada lado. Continua medido, e e dele que sai a resposta a "de que lado?".
#
# Os cantos faltavam aqui, e a falta tinha consequencia visivel: com as seis
# linhas de cantos a contar, o grupo dava 50,0% prometidos e 50,0%
# acontecidos — exactamente, sempre, qualquer que fosse a qualidade do
# modelo, porque um lado e o complemento do outro. Um "bate certo" que era
# aritmetica e nao prova de nada.
MIRRORED_MARKETS = frozenset(
    {
        "1X",
        "2X",
        "Menos de 2.5 Golos",
        "Menos de 3.5 Golos",
        "BTTS No",
    }
    | {f"Menos de {linha:g} Cantos" for linha in (8.5, 9.5, 10.5)}
)


def _bucket_label(probability_pct: float) -> str:
    floor = min(
        int(probability_pct // CALIBRATION_BUCKET_PCT) * CALIBRATION_BUCKET_PCT, 90
    )
    return f"{floor}-{floor + CALIBRATION_BUCKET_PCT}%"


def _corner_season(season: Optional[int]) -> Optional[str]:
    """A epoca no formato do football-data.co.uk, ou None para a actual.

    As duas fontes contam a mesma epoca de maneiras diferentes: o
    football-data.org diz 2024 para 2024/25, o football-data.co.uk escreve
    "2425". Sem esta traducao, conferir um jogo de uma epoca passada ia
    buscar os cantos ao CSV da epoca ACTUAL — e como as mesmas duas equipas
    voltam a jogar todos os anos, encontrava la um jogo com o mesmo nome e
    liquidava a previsao com os cantos do jogo errado. Em silencio, que e o
    pior modo de estar errado.
    """
    if season is None:
        return None
    return f"{season % 100:02d}{(season + 1) % 100:02d}"


def model_accuracy(league_key: str, season: Optional[int] = None) -> Dict[str, Any]:
    """How the model actually did, measured on every match already played.

    Each fixture is forecast again from the league as it stood before its own
    kickoff, then scored against the final result. That is the only honest way
    to answer "is this thing right?": a forecast built from a season that
    already contains the match would be marking its own homework.

    What comes back is not a verdict but the evidence for one — per market and
    per confidence band, how often the model said something would happen
    against how often it did, plus the Brier score, which punishes being
    confident and wrong far more than being unsure and wrong.
    """
    from model import pick_headline_market, probabilidades_jogo, settle_markets
    from corners import settle_corner_markets
    from fd_form import match_corners
    from schemas import ProbabilityRequest

    cache_key = f"accuracy:{league_key}:{season or 'current'}"
    cached = _cache_get(cache_key, ACCURACY_TTL)
    if cached is not None:
        return cached

    matches = get_season_matches(league_key, season)
    played = [
        match
        for match in matches
        if _is_finished(match) and None not in _full_time_goals(match)
    ]
    played.sort(key=lambda match: match.get("utcDate") or "")

    markets: Dict[str, Dict[str, float]] = {}
    buckets: Dict[str, Dict[str, float]] = {}
    # Every distinct prediction, so the overall figures can be worked out over
    # events counted once each.
    counted: List[Tuple[str, float, bool]] = []
    headline_predictions = 0
    headline_hits = 0
    headline_prob_sum = 0.0
    scored = 0
    skipped = 0

    for match in played:
        kickoff = match.get("utcDate")
        home_goals, away_goals = _full_time_goals(match)

        try:
            prefill = _prefill_for_match(matches, match, league_key, before=kickoff)
            averages = prefill.get("league_averages") or {}
            data = ProbabilityRequest(
                equipa_casa=prefill["equipa_casa"],
                equipa_fora=prefill["equipa_fora"],
                liga=league_key,
                jogos_casa=prefill["jogos_casa"],
                golos_marcados_casa=prefill["golos_marcados_casa"],
                golos_sofridos_casa=prefill["golos_sofridos_casa"],
                jogos_casa_rec=prefill["jogos_casa_rec"],
                golos_marcados_casa_rec=prefill["golos_marcados_casa_rec"],
                golos_sofridos_casa_rec=prefill["golos_sofridos_casa_rec"],
                jogos_fora=prefill["jogos_fora"],
                golos_marcados_fora=prefill["golos_marcados_fora"],
                golos_sofridos_fora=prefill["golos_sofridos_fora"],
                jogos_fora_rec=prefill["jogos_fora_rec"],
                golos_marcados_fora_rec=prefill["golos_marcados_fora_rec"],
                golos_sofridos_fora_rec=prefill["golos_sofridos_fora_rec"],
                **(
                    {
                        "league_home_goals_avg": averages["league_home_goals_avg"],
                        "league_away_goals_avg": averages["league_away_goals_avg"],
                    }
                    if averages
                    else {}
                ),
                **prefill.get("forma_csv", {}),
            )
            forecast = probabilidades_jogo(data, iterations=ACCURACY_ITERATIONS)
        except ProviderUnavailable:
            # Early-season fixtures have no history to forecast from. They are
            # not failures, they are simply not scoreable.
            skipped += 1
            continue
        except Exception:
            skipped += 1
            continue

        outcomes = settle_markets(home_goals, away_goals)

        # Os cantos, na mesma janela e com a mesma conta.
        #
        # Ficavam de fora: o settle_markets decide-se pelo marcador, e um
        # marcador nao diz quantos cantos houve. O acerto dos cantos vivia
        # noutro sitio, medido nos ultimos N dias do quadro em vez da epoca
        # inteira — o que dava tres numeros que nao se podiam comparar entre
        # si, porque nao eram da mesma amostra nem do mesmo periodo.
        #
        # Os cantos reais vem do mesmo CSV que ja alimenta a previsao, e o
        # board_results ja fazia exactamente isto. Quando a jornada ainda nao
        # foi publicada, match_corners devolve nada e os mercados de cantos
        # ficam por decidir neste jogo — que e o caso honesto de ainda nao se
        # saber, e nao de ter falhado.
        nome_casa = (match.get("homeTeam") or {}).get("shortName") or (
            match.get("homeTeam") or {}
        ).get("name")
        nome_fora = (match.get("awayTeam") or {}).get("shortName") or (
            match.get("awayTeam") or {}
        ).get("name")
        if nome_casa and nome_fora:
            cantos_reais = match_corners(
                league_key, nome_casa, nome_fora, _corner_season(season)
            )
            if cantos_reais:
                outcomes.update(settle_corner_markets(*cantos_reais))

        scored += 1

        for entry in forecast["mercados"]:
            name = entry["mercado"]
            landed = outcomes.get(name)
            if landed is None:
                continue

            probability = entry["probabilidade_pct"] / 100
            row = markets.setdefault(
                name,
                {"market": name, "grupo": entry["grupo"], "samples": 0, "hits": 0,
                 "prob_sum": 0.0, "brier_sum": 0.0},
            )
            row["samples"] += 1
            row["hits"] += 1 if landed else 0
            row["prob_sum"] += probability
            row["brier_sum"] += (probability - (1.0 if landed else 0.0)) ** 2

            if name in MIRRORED_MARKETS:
                continue

            counted.append((name, probability, bool(landed)))

            bucket = _bucket_label(entry["probabilidade_pct"])
            band = buckets.setdefault(
                bucket, {"bucket": bucket, "samples": 0, "hits": 0, "prob_sum": 0.0}
            )
            band["samples"] += 1
            band["hits"] += 1 if landed else 0
            band["prob_sum"] += probability

        headline = pick_headline_market(forecast["mercados"])
        if outcomes.get(headline["mercado"]) is not None:
            headline_predictions += 1
            headline_prob_sum += headline["probabilidade_pct"] / 100
            headline_hits += 1 if outcomes[headline["mercado"]] else 0

    def rate(hits: float, samples: float) -> float:
        return round(hits / samples * 100, 1) if samples else 0.0

    market_rows = [
        {
            "market": row["market"],
            "grupo": row["grupo"],
            "samples": int(row["samples"]),
            "predicted_pct": rate(row["prob_sum"], row["samples"]),
            "actual_pct": rate(row["hits"], row["samples"]),
            "gap_pp": round(
                rate(row["hits"], row["samples"]) - rate(row["prob_sum"], row["samples"]),
                1,
            ),
            "brier": round(row["brier_sum"] / row["samples"], 4) if row["samples"] else 0.0,
            # False for the mirror of another market on the same board. The row
            # is still worth reading; it just must not be counted a second time
            # in a total, or listed beside the market it is the opposite of.
            "counted": row["market"] not in MIRRORED_MARKETS,
        }
        for row in markets.values()
    ]
    market_rows.sort(key=lambda row: row["market"])

    bucket_rows = [
        {
            "bucket": band["bucket"],
            "samples": int(band["samples"]),
            "predicted_pct": rate(band["prob_sum"], band["samples"]),
            "actual_pct": rate(band["hits"], band["samples"]),
            "gap_pp": round(
                rate(band["hits"], band["samples"]) - rate(band["prob_sum"], band["samples"]),
                1,
            ),
        }
        for band in buckets.values()
    ]
    bucket_rows.sort(key=lambda row: int(row["bucket"].split("-")[0]))

    total_samples = len(counted)
    total_brier = (
        sum((prob - (1.0 if landed else 0.0)) ** 2 for _, prob, landed in counted)
        / total_samples
        if total_samples
        else 0.0
    )

    # What the same predictions would have scored by ignoring the match
    # entirely and always quoting how often that market lands. It is the
    # honest thing to compare a forecast against: beating it is the whole job,
    # and a Brier score on its own says nothing without it.
    base_rates: Dict[str, List[bool]] = {}
    for name, _prob, landed in counted:
        base_rates.setdefault(name, []).append(landed)

    baseline_brier = (
        sum(
            (sum(landed) / len(landed) - (1.0 if landed_one else 0.0)) ** 2
            for name, landed in base_rates.items()
            for landed_one in landed
        )
        / total_samples
        if total_samples
        else 0.0
    )

    payload = {
        "league": league_key,
        "season": season,
        "fixtures_scored": scored,
        "fixtures_skipped": skipped,
        "predictions": total_samples,
        "markets_counted": len(base_rates),
        "markets_forecast": len(market_rows),
        "brier": round(total_brier, 4),
        "baseline_brier": round(baseline_brier, 4),
        # Above zero means the forecast beat simply knowing how often each
        # market lands; at or below zero it added nothing.
        "skill_pct": round((1 - total_brier / baseline_brier) * 100, 1)
        if baseline_brier
        else 0.0,
        "headline": {
            "predictions": headline_predictions,
            "predicted_pct": rate(headline_prob_sum, headline_predictions),
            "actual_pct": rate(headline_hits, headline_predictions),
        },
        "markets": market_rows,
        "calibration": bucket_rows,
    }

    _cache_put(cache_key, payload)
    return payload


# Abaixo disto, uma margem e mais larga do que qualquer desvio que interesse
# encontrar, e um veredicto nessas condicoes e uma opiniao com ar de medicao.
ACCURACY_MIN_SAMPLES = 200


def _margin_pp(hits: float, samples: float) -> float:
    """Quanto e que uma taxa medida em `samples` jogos pode estar ao lado.

    Dois erros padrao, que e a conta usada no resto da aplicacao. E a unica
    coisa que separa "o modelo falha neste mercado" de "ainda nao ha jogos que
    cheguem para o saber": com 110 jogos, uma taxa perto dos 50% tem 9,5
    pontos de margem, e quase nada passa isso.
    """
    if samples <= 0:
        return 0.0
    p = hits / samples
    return round(2 * math.sqrt(p * (1 - p) / samples) * 100, 1)


# As duas pontas de uma mesma linha. A pergunta "vale mais o +2.5 ou o
# -2.5?" nao se responde com um numero: responde-se pondo os dois lados ao
# lado um do outro, porque um deles sai sempre que o outro nao sai.
#
# A ordem e a da pergunta: o lado "mais" primeiro, que e como se fala.
MARKET_PAIRS: Tuple[Tuple[str, str, str], ...] = (
    ("2.5 golos", "Mais de 2.5 Golos", "Menos de 2.5 Golos"),
    ("3.5 golos", "Mais de 3.5 Golos", "Menos de 3.5 Golos"),
    ("Ambas marcam", "Ambas Marcam", "BTTS No"),
    ("8.5 cantos", "Mais de 8.5 Cantos", "Menos de 8.5 Cantos"),
    ("9.5 cantos", "Mais de 9.5 Cantos", "Menos de 9.5 Cantos"),
    ("10.5 cantos", "Mais de 10.5 Cantos", "Menos de 10.5 Cantos"),
)


# As epocas que entram na soma, alem da actual.
#
# Nao sao todas as que a fonte tem, e a razao e a unica que importa numa
# pagina destas: o modelo foi AFINADO em 17 691 jogos ate Junho de 2024 e
# validado nos seguintes. Medi-lo nas epocas que ajudaram a escolher a
# correccao do lambda era corrigir o proprio exame — daria um numero melhor
# e nao queria dizer nada.
#
# Junho de 2024 e a fronteira, por isso entram 2024/25 e 2025/26 e mais
# nenhuma para tras. Sao cerca de sete mil jogos a juntar aos mil e
# trezentos da epoca actual, e e o que faz a margem cair de tres pontos
# para menos de um — que e a diferenca entre "esta tudo calibrado" e
# conseguir ver um enviesamento de um ponto.
ACCURACY_SEASONS: Tuple[Optional[int], ...] = (None, 2025, 2024)


def _season_label(season: Optional[int]) -> str:
    if season is None:
        return "época actual"
    return f"{season}/{(season + 1) % 100:02d}"


def accuracy_summary(
    leagues: Optional[List[str]] = None, cached_only: bool = True
) -> Dict[str, Any]:
    """O acerto do modelo por GRUPO de mercado, com as competicoes somadas.

    A pergunta a que isto responde e "no que e que o modelo acerta?", e a
    resposta so significa alguma coisa somada: uma epoca de uma liga sao cento
    e tal jogos, e com cento e tal jogos a margem come qualquer desvio. Oito
    ligas juntas sao perto de mil previsoes por mercado, e ai a margem cai
    para um terco.

    Nao confundir com "que mercado entra mais vezes". O mercado que mais entra
    e so o mais comum — "Mais de 1.5 Golos" entra em tres de cada quatro
    jogos e isso nao diz nada sobre o modelo. O que esta aqui e outra coisa: a
    distancia entre o que o modelo disse e o que aconteceu.

    `cached_only` por omissao, e isto e importante: cada liga e uma simulacao
    por jogo da epoca, segundos de trabalho. Um pedido do utilizador le o que
    ja esta calculado e diz quais faltam; e o trabalho nocturno que aquece a
    cache, uma liga de cada vez.
    """
    alvo = leagues or sorted(SUPPORTED_LEAGUES.keys())

    # grupo -> acumulado. Os espelhos (1X, Menos de 2.5, BTTS No) ficam de
    # fora da soma: contar um mercado e o seu oposto e contar o mesmo jogo
    # duas vezes, uma de cada lado.
    grupos: Dict[str, Dict[str, Any]] = {}
    # O outro lado de cada linha — o "menos de 2.5", o "BTTS No". Fora das
    # somas, medidos na mesma, e e deles que sai a resposta a "de que lado?".
    lados: Dict[str, Dict[str, Any]] = {}
    contadas: List[str] = []
    # Os pares liga-epoca que ainda nao estao calculados, e as ligas que nao
    # trouxeram epoca nenhuma. Sao coisas diferentes: trinta e tres pares em
    # falta numa lista e ilegivel, e uma liga de que nao se sabe NADA e uma
    # noticia de outra ordem — e a que tem de ir ao rodape da pagina.
    pares_em_falta: List[str] = []
    jogos = 0
    # A curva de calibracao, somada: por faixa de probabilidade, o que o
    # modelo disse contra o que aconteceu. E o grafico que diz se um 70% e
    # mesmo um 70% — e o unico que mostra ONDE o modelo se engana, em vez de
    # dizer so quanto.
    faixas: Dict[str, Dict[str, float]] = {}
    # Brier e a taxa base, para a soma ter uma medida de qualidade propria e
    # nao so desvios. Pesados pelo numero de previsoes de cada liga.
    brier_sum = 0.0
    baseline_sum = 0.0
    previsoes = 0

    epocas: List[Optional[int]] = []

    # Um ciclo so, sobre pares liga-epoca. Dois ciclos encaixados obrigavam
    # a reindentar o corpo inteiro, e o corpo e o mesmo: um relatorio e um
    # relatorio, venha da epoca que vier.
    for league_key, season in [
        (liga, epoca) for liga in alvo for epoca in ACCURACY_SEASONS
    ]:
        cache_key = f"accuracy:{league_key}:{season or 'current'}"
        relatorio = _cache_get(cache_key, ACCURACY_TTL)

        if relatorio is None:
            if cached_only:
                pares_em_falta.append(f"{league_key} ({_season_label(season)})")
                continue
            try:
                relatorio = model_accuracy(league_key, season)
            except Exception:
                pares_em_falta.append(f"{league_key} ({_season_label(season)})")
                continue

        # Uma liga conta uma vez, tenha trazido uma epoca ou tres; as epocas
        # contam-se a parte. Repetir o nome da liga por epoca fazia onze
        # competicoes parecerem trinta e tres.
        if league_key not in contadas:
            contadas.append(league_key)
        if season not in epocas:
            epocas.append(season)
        jogos += int(relatorio.get("fixtures_scored") or 0)

        # O Brier de cada liga pesa pelas previsoes que traz. Uma media simples
        # de oito ligas daria a uma liga de meia epoca o mesmo peso de uma
        # epoca inteira.
        n_liga = int(relatorio.get("predictions") or 0)
        if n_liga > 0:
            previsoes += n_liga
            brier_sum += float(relatorio.get("brier") or 0) * n_liga
            baseline_sum += float(relatorio.get("baseline_brier") or 0) * n_liga

        for banda in relatorio.get("calibration") or []:
            n_banda = int(banda.get("samples") or 0)
            if n_banda <= 0:
                continue
            faixa = faixas.setdefault(
                str(banda.get("bucket")),
                {"samples": 0.0, "prob_sum": 0.0, "hits": 0.0},
            )
            faixa["samples"] += n_banda
            faixa["prob_sum"] += float(banda.get("predicted_pct") or 0) / 100 * n_banda
            faixa["hits"] += float(banda.get("actual_pct") or 0) / 100 * n_banda

        for linha in relatorio.get("markets") or []:
            n = int(linha.get("samples") or 0)
            if n <= 0:
                continue

            # O lado "menos" de uma linha fica fora das somas — contar o
            # "mais de 2.5" e o "menos de 2.5" e contar o mesmo jogo duas
            # vezes. Mas e medido na mesma, e e dele que sai a resposta a
            # "de que lado?": vai para o seu proprio sitio.
            if not linha.get("counted"):
                lado = lados.setdefault(
                    linha["market"],
                    {"market": linha["market"], "grupo": linha.get("grupo") or "Outros",
                     "samples": 0, "hits": 0.0, "prob_sum": 0.0},
                )
                lado["samples"] += n
                lado["hits"] += float(linha.get("actual_pct") or 0) / 100 * n
                lado["prob_sum"] += float(linha.get("predicted_pct") or 0) / 100 * n
                continue

            grupo = grupos.setdefault(
                linha.get("grupo") or "Outros",
                {"grupo": linha.get("grupo") or "Outros", "samples": 0,
                 "hits": 0.0, "prob_sum": 0.0, "markets": {}},
            )
            # As taxas vem em percentagem; aqui voltam a ser contagens, para
            # ligas de tamanhos diferentes pesarem pelo que trazem.
            acertos = float(linha.get("actual_pct") or 0) / 100 * n
            prometido = float(linha.get("predicted_pct") or 0) / 100 * n

            grupo["samples"] += n
            grupo["hits"] += acertos
            grupo["prob_sum"] += prometido

            mercado = grupo["markets"].setdefault(
                linha["market"],
                {"market": linha["market"], "samples": 0, "hits": 0.0, "prob_sum": 0.0},
            )
            mercado["samples"] += n
            mercado["hits"] += acertos
            mercado["prob_sum"] += prometido

    def linha_de(bruto: Dict[str, Any], nome_campo: str) -> Dict[str, Any]:
        n = bruto["samples"]
        diz = round(bruto["prob_sum"] / n * 100, 1) if n else 0.0
        aconteceu = round(bruto["hits"] / n * 100, 1) if n else 0.0
        desvio = round(aconteceu - diz, 1)
        margem = _margin_pp(bruto["hits"], n)

        if n < ACCURACY_MIN_SAMPLES:
            veredicto = "cedo"
        elif abs(desvio) <= margem:
            veredicto = "calibrado"
        elif desvio > 0:
            veredicto = "acima"
        else:
            veredicto = "abaixo"

        return {
            nome_campo: bruto[nome_campo],
            "samples": int(n),
            "predicted_pct": diz,
            "actual_pct": aconteceu,
            "gap_pp": desvio,
            # O que separa um desvio de uma descoberta.
            "margin_pp": margem,
            "verdict": veredicto,
        }

    linhas = []
    for bruto in grupos.values():
        linha = linha_de(bruto, "grupo")
        linha["markets"] = sorted(
            (linha_de(m, "market") for m in bruto["markets"].values()),
            key=lambda row: abs(row["gap_pp"]),
        )
        linhas.append(linha)

    # Pelo que esta mais perto da verdade primeiro. "O que mais acerta" e
    # isto, e nao o que entra mais vezes.
    linhas.sort(key=lambda row: (row["verdict"] == "cedo", abs(row["gap_pp"])))

    # A curva, por ordem de probabilidade. Cada ponto leva a sua margem: um
    # desvio na faixa dos 90% medido em quarenta previsoes nao e um desvio.
    curva = []
    for nome, faixa in faixas.items():
        n = faixa["samples"]
        diz = round(faixa["prob_sum"] / n * 100, 1) if n else 0.0
        aconteceu = round(faixa["hits"] / n * 100, 1) if n else 0.0
        curva.append(
            {
                "bucket": nome,
                "samples": int(n),
                "predicted_pct": diz,
                "actual_pct": aconteceu,
                "gap_pp": round(aconteceu - diz, 1),
                "margin_pp": _margin_pp(faixa["hits"], int(n)),
            }
        )
    curva.sort(key=lambda row: int(row["bucket"].split("-")[0]))

    # "Vale mais o +2.5 ou o -2.5?" — os dois lados, lado a lado.
    #
    # Numa linha, um lado sai sempre que o outro nao sai, por isso o que o
    # modelo erra num erra-o ao contrario no outro. Dizer isto com os dois a
    # vista e a unica forma de a pergunta ter resposta: um "promete a mais"
    # sozinho nao diz onde e que o jogo tem andado a cair.
    por_nome: Dict[str, Dict[str, Any]] = dict(lados)
    for bruto in grupos.values():
        for mercado in bruto["markets"].values():
            por_nome[mercado["market"]] = {**mercado, "grupo": bruto["grupo"]}

    pares = []
    for rotulo, nome_mais, nome_menos in MARKET_PAIRS:
        mais = por_nome.get(nome_mais)
        menos = por_nome.get(nome_menos)
        if not mais or not menos:
            continue
        if mais["samples"] <= 0 or menos["samples"] <= 0:
            continue
        pares.append(
            {
                "linha": rotulo,
                "grupo": mais.get("grupo") or menos.get("grupo") or "Outros",
                "mais": linha_de(mais, "market"),
                "menos": linha_de(menos, "market"),
            }
        )

    # Pelo que tem mais a dizer: a linha onde o modelo mais se afasta do que
    # aconteceu vem primeiro, e as que ainda nao tem jogos que cheguem vao
    # para o fim.
    pares.sort(
        key=lambda par: (
            par["mais"]["verdict"] == "cedo",
            -abs(par["mais"]["gap_pp"]),
        )
    )

    brier = round(brier_sum / previsoes, 4) if previsoes else 0.0
    baseline = round(baseline_sum / previsoes, 4) if previsoes else 0.0

    return {
        "groups": linhas,
        "leagues_counted": contadas,
        # So as ligas de que nao se sabe nada. Uma liga com duas das tres
        # epocas calculadas ja diz alguma coisa e nao e uma ausencia.
        "leagues_missing": [liga for liga in alvo if liga not in contadas],
        "seasons_counted": [_season_label(epoca) for epoca in epocas],
        # Quantos pares liga-epoca ainda nao foram calculados. Um numero e
        # nao uma lista: a lista tem trinta e tres entradas e ninguem a le.
        "seasons_missing": len(pares_em_falta),
        "fixtures_scored": jogos,
        # O numero de previsoes conferidas, nao de jogos: cada jogo rende uma
        # previsao por mercado.
        "predictions": previsoes,
        "brier": brier,
        "baseline_brier": baseline,
        # Acima de zero, o modelo bateu quem se limitasse a dizer sempre a
        # frequencia historica de cada mercado. Em zero, nao acrescentou nada.
        "skill_pct": round((1 - brier / baseline) * 100, 1) if baseline else 0.0,
        "calibration": curva,
        # Os dois lados de cada linha, para a pergunta "+2.5 ou -2.5?".
        "pairs": pares,
    }


REPORT_TTL = 6 * 60 * 60
FORM_WINDOW = 5
DOMESTIC_TABLE_LEAGUES = {"Liga Portugal", "Premier League", "Championship", "La Liga", "Serie A", "Bundesliga", "Ligue 1", "Eredivisie", "Brasileirão"}


def _is_table_stage(match: Dict[str, Any]) -> bool:
    return match.get("stage") in (None, "REGULAR_SEASON", "LEAGUE_STAGE")


def _season_table(matches: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Derived league table and form from the same season fixture cache.

    This is not an official table: deductions, head-to-head tie-breaks and
    corrections outside the provider's fixtures are not available here.
    """
    teams: Dict[int, Dict[str, Any]] = {}
    for match in sorted(matches, key=lambda item: item.get("utcDate") or ""):
        # Promotion/relegation playoffs are not part of the league table.
        # Older cached fixture payloads omit stage; retain those as before.
        if not _is_table_stage(match):
            continue
        sides = []
        for side in ("homeTeam", "awayTeam"):
            data = match.get(side) or {}
            team_id = data.get("id")
            if team_id is None:
                sides.append(None)
                continue
            row = teams.setdefault(team_id, {"team_id": team_id, "team": data.get("name") or "?", "short_name": data.get("shortName"),
                "tla": data.get("tla"), "crest": data.get("crest"), "played": 0, "won": 0, "drawn": 0, "lost": 0,
                "scored": 0, "conceded": 0, "points": 0, "_games": []})
            for key, source in (("team", "name"), ("short_name", "shortName"), ("tla", "tla"), ("crest", "crest")):
                if data.get(source):
                    row[key] = data[source]
            sides.append(row)
        hg, ag = _full_time_goals(match)
        if not _is_finished(match) or hg is None or ag is None or len(sides) != 2 or None in sides:
            continue
        for row, scored, conceded, venue in ((sides[0], hg, ag, "home"), (sides[1], ag, hg, "away")):
            outcome = "V" if scored > conceded else "E" if scored == conceded else "D"
            points = 3 if outcome == "V" else 1 if outcome == "E" else 0
            row["played"] += 1
            row[{"V": "won", "E": "drawn", "D": "lost"}[outcome]] += 1
            row["scored"] += scored
            row["conceded"] += conceded
            row["points"] += points
            row["_games"].append({"result": outcome, "points": points, "scored": scored, "conceded": conceded, "venue": venue})

    rows = list(teams.values())
    for row in rows:
        games = row.pop("_games")
        last, previous = games[-FORM_WINDOW:], games[-2 * FORM_WINDOW:-FORM_WINDOW]
        points = sum(game["points"] for game in last)
        previous_points = sum(game["points"] for game in previous) if len(previous) == FORM_WINDOW else None
        row["goal_difference"] = row["scored"] - row["conceded"]
        row["form"] = {"played": len(last), "points": points, "run": "".join(game["result"] for game in last),
            "scored": sum(game["scored"] for game in last), "conceded": sum(game["conceded"] for game in last),
            "previous_points": previous_points, "improving": points > previous_points if previous_points is not None and len(last) == FORM_WINDOW else None,
            "rank": None, "top_five": False, "bottom_five": False}

        # Additional, descriptive splits use the same finished league games.
        # Keep the existing overall form and its markers unchanged.
        row["venues"] = {}
        for venue in ("home", "away"):
            venue_games = [game for game in games if game["venue"] == venue]
            recent = venue_games[-FORM_WINDOW:]
            scored = sum(game["scored"] for game in venue_games)
            conceded = sum(game["conceded"] for game in venue_games)
            row["venues"][venue] = {
                "played": len(venue_games), "won": sum(game["result"] == "V" for game in venue_games),
                "drawn": sum(game["result"] == "E" for game in venue_games),
                "lost": sum(game["result"] == "D" for game in venue_games),
                "scored": scored, "conceded": conceded, "goal_difference": scored - conceded,
                "points": sum(game["points"] for game in venue_games),
                "form": {"played": len(recent), "points": sum(game["points"] for game in recent),
                         "run": "".join(game["result"] for game in recent),
                         "scored": sum(game["scored"] for game in recent),
                         "conceded": sum(game["conceded"] for game in recent)},
            }

    # Do not mark the top or bottom when one of the season's known teams has
    # fewer than five matches, or the competition has fewer than ten teams.
    if len(rows) >= 10 and all(row["form"]["played"] == FORM_WINDOW for row in rows):
        def form_key(row: Dict[str, Any]) -> Tuple[int, int, int]:
            form = row["form"]
            return (form["points"], form["scored"] - form["conceded"], form["scored"])

        ranked = sorted(rows, key=lambda row: tuple(-value for value in form_key(row)) + (row["team"].casefold(),))
        for index, row in enumerate(ranked):
            key = form_key(row)
            start = next(i for i, other in enumerate(ranked) if form_key(other) == key)
            end = max(i for i, other in enumerate(ranked) if form_key(other) == key)
            row["form"]["rank"] = start + 1
            # A boundary-spanning tie cannot be fairly ordered by team name.
            row["form"]["top_five"] = end < 5
            row["form"]["bottom_five"] = start >= len(ranked) - 5
    rows.sort(key=lambda row: (-row["points"], -row["goal_difference"], -row["scored"], row["team"].casefold()))
    return rows


def _form_table(played: List[Dict[str, Any]], window: int = FORM_WINDOW) -> List[Dict[str, Any]]:
    """Every team's last N games, in points.

    Three for a win and one for a draw, over the last five each team actually
    played — not the last five rounds, because a team with a game in hand has
    played four of them and would otherwise be ranked on less football than
    everybody else.
    """
    by_team: Dict[int, Dict[str, Any]] = {}

    for match in sorted(played, key=lambda item: item.get("utcDate") or ""):
        home_goals, away_goals = _full_time_goals(match)
        if home_goals is None or away_goals is None:
            continue

        for side, scored, conceded in (
            ("homeTeam", home_goals, away_goals),
            ("awayTeam", away_goals, home_goals),
        ):
            team = match.get(side) or {}
            team_id = team.get("id")
            if team_id is None:
                continue

            entry = by_team.setdefault(
                team_id,
                {"team": team.get("name") or "?", "games": []},
            )
            entry["team"] = team.get("name") or entry["team"]
            entry["games"].append({"scored": scored, "conceded": conceded})

    rows: List[Dict[str, Any]] = []
    for entry in by_team.values():
        recent = entry["games"][-window:]
        if not recent:
            continue

        points = 0
        won = drawn = lost = 0
        scored = conceded = 0
        run = ""

        for game in recent:
            scored += game["scored"]
            conceded += game["conceded"]
            if game["scored"] > game["conceded"]:
                points += 3
                won += 1
                run += "V"
            elif game["scored"] == game["conceded"]:
                points += 1
                drawn += 1
                run += "E"
            else:
                lost += 1
                run += "D"

        rows.append(
            {
                "team": entry["team"],
                "played": len(recent),
                "points": points,
                "won": won,
                "drawn": drawn,
                "lost": lost,
                "scored": scored,
                "conceded": conceded,
                "run": run,
            }
        )

    # Points first, then goal difference, then goals scored: the order a table
    # is read in, so nobody has to be told what broke a tie.
    rows.sort(
        key=lambda row: (
            row["points"],
            row["scored"] - row["conceded"],
            row["scored"],
        ),
        reverse=True,
    )
    return rows


def _market_hits(played: List[Dict[str, Any]]) -> Dict[str, int]:
    """How many of these matches each market landed in.

    Settled by the very function that scores the model, so a market cannot
    mean one thing as a league's own rate and another when it is forecast.
    """
    from model import PROBABILITY_MARKETS, settle_markets

    hits: Dict[str, int] = {name: 0 for name, _ in PROBABILITY_MARKETS}

    for match in played:
        home_goals, away_goals = _full_time_goals(match)
        if home_goals is None or away_goals is None:
            continue
        settled = settle_markets(home_goals, away_goals)
        for name in hits:
            if settled.get(name):
                hits[name] += 1

    return hits


def market_base_rates(played: List[Dict[str, Any]]) -> Dict[str, float]:
    """What each market does in this competition without being asked.

    The number a forecast has to beat to be saying anything: a league where
    three in four games stay under 3.5 goals makes "Menos de 3.5 a 78%" a
    remark, not a finding.
    """
    total = len([m for m in played if None not in _full_time_goals(m)])
    if total == 0:
        return {}

    return {
        name: round(100 * hits / total, 1)
        for name, hits in _market_hits(played).items()
    }


def league_base_rates(league_key: str) -> Dict[str, float]:
    """The competition's own rates, from the season already in the cache.

    Served only from what is in hand: these annotate a board, and spending a
    request on them would take it from the board itself.
    """
    if not is_season_cached(league_key):
        return {}

    try:
        report = league_report(league_key)
    except ProviderUnavailable:
        return {}

    if not report.get("played"):
        return {}

    return {
        row["mercado"]: row["pct"]
        for row in report["markets"]
        if row.get("pct") is not None
    }


def league_report(league_key: str, season: Optional[int] = None) -> Dict[str, Any]:
    """How often each market has landed in a competition, and who is in form.

    Arithmetic over the season already in the cache, so it costs nothing at
    the provider: the same matches the board and the forecasts are built from.

    The markets are settled by the very function that scores the model, which
    reads the masks the simulation sums over — so a market cannot mean one
    thing on this page and another when it is forecast.
    """
    from model import PROBABILITY_MARKETS

    cache_key = f"report:{league_key}:{season or 'current'}"
    cached = _cache_get(cache_key, REPORT_TTL)
    if cached is not None:
        return cached

    matches = get_season_matches(league_key, season)
    played = [
        match
        for match in matches
        if _is_finished(match) and None not in _full_time_goals(match)
    ]

    hits = _market_hits(played)
    goals_home = 0
    goals_away = 0

    for match in played:
        home_goals, away_goals = _full_time_goals(match)
        goals_home += home_goals
        goals_away += away_goals

    total = len(played)
    markets = [
        {
            "mercado": name,
            "grupo": grupo,
            "jogos": hits[name],
            "pct": round(100 * hits[name] / total, 1) if total else None,
        }
        for name, grupo in PROBABILITY_MARKETS
    ]

    payload = {
        "league": league_key,
        "played": total,
        "markets": markets,
        "goals": {
            "home_avg": round(goals_home / total, 2) if total else None,
            "away_avg": round(goals_away / total, 2) if total else None,
            "total_avg": round((goals_home + goals_away) / total, 2) if total else None,
        },
        "form": _form_table(played),
        "form_window": FORM_WINDOW,
        # Additive fields: existing API consumers keep the same response shape.
        "table": _season_table(matches) if league_key in DOMESTIC_TABLE_LEAGUES else None,
        "last_result_at": max((match.get("utcDate") for match in played if match.get("utcDate") and (league_key not in DOMESTIC_TABLE_LEAGUES or _is_table_stage(match))), default=None),
    }

    _cache_put(cache_key, payload)
    return payload


def is_season_cached(league_key: str, season: Optional[int] = None) -> bool:
    """Whether a competition's season is in hand without asking the provider."""
    code = _competition_code(league_key)
    return _cache_get(f"matches:{code}:{season or 'current'}", MATCHES_TTL) is not None


def leagues_health(probe: bool = False) -> Dict[str, Any]:
    """Whether each wired competition is actually answering, one row each.

    Cache-first on purpose: a competition already read is proof it works, and
    reading it again would spend one of the ten calls a minute to prove it
    twice. With `probe`, the ones not yet in hand are asked for — which is the
    only way to tell "never needed yet" apart from "the provider refuses it",
    and is exactly what somebody checking the connection wants to know.

    Costs nothing without `probe`, and never more than one request per
    competition with it.
    """
    rows: List[Dict[str, Any]] = []

    for league_key in supported_leagues():
        code = _competition_code(league_key)
        matches = _cache_get(f"matches:{code}:current", MATCHES_TTL)
        state = "lida"
        detail = None

        if matches is None:
            if not probe:
                rows.append(
                    {
                        "league": league_key,
                        "code": code,
                        "state": "por-ler",
                        "detail": None,
                        "played": None,
                        "upcoming": None,
                        "next_kickoff": None,
                    }
                )
                continue

            try:
                matches = get_season_matches(league_key)
            except ProviderUnavailable as exc:
                rows.append(
                    {
                        "league": league_key,
                        "code": code,
                        "state": "falhou",
                        "detail": str(exc),
                        "played": None,
                        "upcoming": None,
                        "next_kickoff": None,
                    }
                )
                continue

        played = [
            match
            for match in matches
            if _is_finished(match) and None not in _full_time_goals(match)
        ]
        upcoming = sorted(
            (
                match.get("utcDate")
                for match in matches
                if match.get("status") in UPCOMING_STATUSES and match.get("utcDate")
            )
        )

        if not played and not upcoming:
            # Answered, with nothing in it: a season that has not started, or
            # one already over. Not a failure, and not usable either.
            state = "vazia"

        rows.append(
            {
                "league": league_key,
                "code": code,
                "state": state,
                "detail": detail,
                "played": len(played),
                "upcoming": len(upcoming),
                "next_kickoff": upcoming[0] if upcoming else None,
            }
        )

    return {"leagues": rows, "probed": probe, "rate_limit": RATE_LIMIT}


def league_rates() -> Dict[str, Any]:
    """Every covered competition's market rates, in one answer.

    The board shows games from up to a dozen competitions at once, and asking
    for one report per competition would spend a dozen requests to say what is
    already computed and cached. The form is left out: this exists to be read
    against a forecast, game by game, and nobody reads a form table that way.

    Served strictly from what is already cached. The free plan allows ten calls
    a minute and the board alone wants one per competition, so an endpoint that
    fetched would take slots from the very board it is annotating — and a
    missing competition here costs a note under a game, while a missing
    competition there costs the game itself. A competition not yet in hand
    simply says nothing until the board warms it.
    """
    rates: List[Dict[str, Any]] = []

    for league_key in supported_leagues():
        if not is_season_cached(league_key):
            continue

        try:
            report = league_report(league_key)
        except ProviderUnavailable:
            continue

        if report["played"] == 0:
            continue

        rates.append(
            {
                "league": report["league"],
                "played": report["played"],
                "teams": report.get("table"),
                "last_result_at": report.get("last_result_at"),
                "markets": [
                    {
                        "mercado": market["mercado"],
                        "grupo": market["grupo"],
                        "jogos": market["jogos"],
                        "pct": market["pct"],
                    }
                    for market in report["markets"]
                ],
            }
        )

    return {"leagues": rates}
