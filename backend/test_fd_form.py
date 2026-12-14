"""Que os cantos cheguem à equipa certa, ou não cheguem de todo."""

from datetime import date

import pytest

import fd_form
from fd_form import (
    corner_record,
    league_corner_averages,
    normalise,
    same_team,
    season_code,
    unmatched,
)


@pytest.fixture(autouse=True)
def cache_limpa():
    fd_form._cache.clear()
    yield
    fd_form._cache.clear()


def semear(league_code: str, linhas, epoca: str = "2627"):
    ficheiro = fd_form.LEAGUE_FILES[league_code]
    fd_form._cache[f"{ficheiro}:{epoca}"] = (float("inf"), linhas)


def jogo(casa, fora, hc, ac):
    return {"HomeTeam": casa, "AwayTeam": fora, "HC": str(hc), "AC": str(ac)}


def test_normalise_strips_what_does_not_distinguish_a_club():
    assert normalise("Atlético Madrid") == "atletico madrid"
    assert normalise("FC Porto") == "porto"
    assert normalise("Nott'm Forest") == "nottm forest"
    assert normalise("1. FC Köln") == "1 koln"


def test_the_same_club_written_two_ways_is_one_club():
    assert same_team("Man City", "Manchester City FC")
    assert same_team("Sp Lisbon", "Sporting CP")
    assert same_team("Ath Madrid", "Atlético de Madrid")
    assert same_team("M'gladbach", "Borussia Mönchengladbach")
    assert same_team("Paris SG", "Paris Saint-Germain FC")
    assert same_team("Inter", "Internazionale")
    assert same_team("Arsenal", "Arsenal FC")


def test_two_clubs_that_share_a_word_are_not_one_club():
    """O falso positivo e o que custa caro: sai o numero de outra equipa.

    Nenhum destes pode casar, e todos partilham uma palavra.
    """
    assert not same_team("Real Madrid", "Real Sociedad")
    assert not same_team("Man City", "Manchester United")
    assert not same_team("Sp Braga", "Sporting CP")
    assert not same_team("Paris FC", "Paris Saint-Germain FC")
    assert not same_team("Ath Madrid", "Athletic Club")
    assert not same_team("Milan", "Inter Milan")
    assert not same_team("", "Arsenal")


def test_a_record_counts_home_games_at_home_and_away_games_away():
    semear("PL", [
        jogo("Man City", "Arsenal", 8, 3),
        jogo("Man City", "Chelsea", 6, 5),
        jogo("Arsenal", "Man City", 4, 7),   # a casa aqui e o Arsenal
        jogo("Chelsea", "Arsenal", 5, 9),
        jogo("Everton", "Arsenal", 2, 6),
    ])

    r = corner_record("PL", "Manchester City FC", "Arsenal FC", epoca="2627")

    # O City so conta os dois em que jogou em casa.
    assert r["jogos_cantos_casa"] == 2
    assert r["cantos_casa"] == 14
    assert r["cantos_sofridos_casa"] == 8

    # O Arsenal so conta os tres em que jogou fora.
    assert r["jogos_cantos_fora"] == 3
    assert r["cantos_fora"] == 3 + 9 + 6
    assert r["cantos_sofridos_fora"] == 8 + 5 + 2


def test_recent_form_is_the_last_five_and_no_more():
    semear("PL", [jogo("Man City", f"Equipa {i}", i, 1) for i in range(1, 9)]
                 + [jogo(f"Equipa {i}", "Arsenal", 1, 2) for i in range(1, 9)])

    r = corner_record("PL", "Manchester City FC", "Arsenal FC", epoca="2627")

    assert r["jogos_cantos_casa"] == 8
    assert r["jogos_cantos_casa_rec"] == 5
    # Os ultimos cinco sao os jogos 4 a 8.
    assert r["cantos_casa_rec"] == 4 + 5 + 6 + 7 + 8


def test_a_name_that_does_not_match_gives_nothing_rather_than_a_guess():
    semear("PL", [jogo("Man City", "Arsenal", 8, 3)] * 3)

    assert corner_record("PL", "Equipa Inventada", "Arsenal FC", epoca="2627") is None
    assert corner_record("PL", "Manchester City FC", "Outra Inventada", epoca="2627") is None


def test_a_league_without_a_csv_gives_nothing():
    assert corner_record("PL", "Manchester City FC", "Arsenal FC", epoca="2627") is None
    # E as competicoes sem cantos nenhuns nem sao tentadas.
    assert corner_record("CL", "Benfica", "Porto", epoca="2627") is None


def test_rows_without_corner_columns_are_skipped_not_counted_as_zero():
    semear("PL", [
        jogo("Man City", "Arsenal", 8, 3),
        {"HomeTeam": "Man City", "AwayTeam": "Chelsea", "HC": "", "AC": ""},
        jogo("Chelsea", "Arsenal", 5, 9),
    ])

    r = corner_record("PL", "Manchester City FC", "Arsenal FC", epoca="2627")

    assert r["jogos_cantos_casa"] == 1
    assert r["cantos_casa"] == 8


def test_the_league_base_waits_until_it_knows_something():
    semear("PL", [jogo("A", "B", 6, 5)] * 20)
    assert league_corner_averages("PL", epoca="2627") is None

    semear("PL", [jogo("A", "B", 6, 5)] * 40)
    base = league_corner_averages("PL", epoca="2627")
    assert base["league_home_corners_avg"] == pytest.approx(6.0)
    assert base["league_away_corners_avg"] == pytest.approx(5.0)


def test_what_did_not_match_is_counted_and_not_swallowed():
    semear("PL", [jogo("Man City", "Arsenal", 8, 3)])

    faltam = unmatched("PL", ["Manchester City FC", "Arsenal FC", "Equipa Inventada"], epoca="2627")

    assert faltam == ["Equipa Inventada"]


def test_the_season_code_turns_over_in_july():
    assert season_code(date(2026, 12, 2)) == "2627"
    assert season_code(date(2027, 5, 20)) == "2627"
    assert season_code(date(2027, 7, 1)) == "2728"
    assert season_code(date(2026, 6, 30)) == "2526"


# As equipas como o football-data.co.uk as escreve (epoca 2026/27) e como o
# football-data.org as escreve. Os dois lados sao reais, copiados dos dados.
LIGAS_REAIS = {
    "Premier League": (
        "Arsenal|Aston Villa|Bournemouth|Brentford|Brighton|Chelsea|Coventry|"
        "Crystal Palace|Everton|Fulham|Hull|Ipswich|Leeds|Liverpool|Man City|"
        "Man United|Newcastle|Nott'm Forest|Sunderland|Tottenham",
        [
            "Arsenal FC", "Aston Villa FC", "AFC Bournemouth", "Brentford FC",
            "Brighton & Hove Albion FC", "Chelsea FC", "Coventry City FC",
            "Crystal Palace FC", "Everton FC", "Fulham FC", "Hull City AFC",
            "Ipswich Town FC", "Leeds United FC", "Liverpool FC",
            "Manchester City FC", "Manchester United FC", "Newcastle United FC",
            "Nottingham Forest FC", "Sunderland AFC", "Tottenham Hotspur FC",
        ],
    ),
    "La Liga": (
        "Alaves|Ath Bilbao|Ath Madrid|Barcelona|Betis|Celta|Elche|Espanol|"
        "Getafe|La Coruna|Levante|Malaga|Osasuna|Real Madrid|Santander|Sevilla|"
        "Sociedad|Valencia|Vallecano|Villarreal",
        [
            "Deportivo Alavés", "Athletic Club", "Club Atlético de Madrid",
            "FC Barcelona", "Real Betis Balompié", "RC Celta de Vigo", "Elche CF",
            "RCD Espanyol de Barcelona", "Getafe CF", "RC Deportivo de La Coruña",
            "Levante UD", "Málaga CF", "CA Osasuna", "Real Madrid CF",
            "Real Racing Club de Santander", "Sevilla FC",
            "Real Sociedad de Fútbol", "Valencia CF", "Rayo Vallecano de Madrid",
            "Villarreal CF",
        ],
    ),
    "Serie A": (
        "Atalanta|Bologna|Cagliari|Como|Fiorentina|Frosinone|Genoa|Inter|"
        "Juventus|Lazio|Lecce|Milan|Monza|Napoli|Parma|Roma|Sassuolo|Torino|"
        "Udinese|Venezia",
        [
            "Atalanta BC", "Bologna FC 1909", "Cagliari Calcio", "Como 1907",
            "ACF Fiorentina", "Frosinone Calcio", "Genoa CFC",
            "FC Internazionale Milano", "Juventus FC", "SS Lazio", "US Lecce",
            "AC Milan", "AC Monza", "SSC Napoli", "Parma Calcio 1913", "AS Roma",
            "US Sassuolo Calcio", "Torino FC", "Udinese Calcio", "Venezia FC",
        ],
    ),
    "Bundesliga": (
        "Augsburg|Bayern Munich|Dortmund|Ein Frankfurt|Elversberg|FC Koln|"
        "Freiburg|Hamburg|Hoffenheim|Leverkusen|M'gladbach|Mainz|Paderborn|"
        "RB Leipzig|Schalke 04|Stuttgart|Union Berlin|Werder Bremen",
        [
            "FC Augsburg", "FC Bayern München", "Borussia Dortmund",
            "Eintracht Frankfurt", "SV Elversberg", "1. FC Köln",
            "Sport-Club Freiburg", "Hamburger SV", "TSG 1899 Hoffenheim",
            "Bayer 04 Leverkusen", "Borussia Mönchengladbach", "1. FSV Mainz 05",
            "SC Paderborn 07", "RB Leipzig", "FC Schalke 04", "VfB Stuttgart",
            "1. FC Union Berlin", "SV Werder Bremen",
        ],
    ),
    "Ligue 1": (
        "Angers|Auxerre|Brest|Le Havre|Le Mans|Lens|Lille|Lorient|Lyon|"
        "Marseille|Monaco|Nice|Paris FC|Paris SG|Rennes|Strasbourg|Toulouse|Troyes",
        [
            "Angers SCO", "AJ Auxerre", "Stade Brestois 29", "Le Havre AC",
            "Le Mans FC", "RC Lens", "LOSC Lille", "FC Lorient",
            "Olympique Lyonnais", "Olympique de Marseille", "AS Monaco FC",
            "OGC Nice", "Paris FC", "Paris Saint-Germain FC",
            "Stade Rennais FC 1901", "RC Strasbourg Alsace", "Toulouse FC",
            "ESTAC Troyes",
        ],
    ),
    "Liga Portugal": (
        "Academico Viseu|Alverca|Arouca|Benfica|Casa Pia|Estoril|Estrela|"
        "Famalicao|Gil Vicente|Guimaraes|Maritimo|Moreirense|Nacional|Porto|"
        "Rio Ave|Santa Clara|Sp Braga|Sp Lisbon",
        [
            "Académico de Viseu FC", "FC Alverca", "FC Arouca", "SL Benfica",
            "Casa Pia AC", "GD Estoril Praia", "CF Estrela da Amadora",
            "FC Famalicão", "Gil Vicente FC", "Vitória SC", "CS Marítimo",
            "Moreirense FC", "CD Nacional", "FC Porto", "Rio Ave FC",
            "CD Santa Clara", "SC Braga", "Sporting CP",
        ],
    ),
    "Eredivisie": (
        "Ajax|AZ Alkmaar|Cambuur|Den Haag|Excelsior|Feyenoord|For Sittard|"
        "Go Ahead Eagles|Groningen|Heerenveen|Nijmegen|PSV Eindhoven|"
        "Sparta Rotterdam|Telstar|Twente|Utrecht|Willem II|Zwolle",
        [
            "AFC Ajax", "AZ", "SC Cambuur-Leeuwarden", "ADO Den Haag",
            "SBV Excelsior", "Feyenoord Rotterdam", "Fortuna Sittard",
            "Go Ahead Eagles", "FC Groningen", "SC Heerenveen", "NEC Nijmegen",
            "PSV", "Sparta Rotterdam", "SC Telstar", "FC Twente", "FC Utrecht",
            "Willem II Tilburg", "PEC Zwolle",
        ],
    ),
}


@pytest.mark.parametrize("liga", sorted(LIGAS_REAIS))
def test_every_real_team_resolves_to_itself_and_to_nobody_else(liga):
    """Os 132 nomes reais das sete ligas que cabem aqui, nos dois alfabetos.

    Este teste e a rede. O casamento de nomes e a parte desta funcionalidade
    que se estraga sozinha — muda um nome, sobe uma equipa de divisao — e uma
    equipa sem cantos nao da erro nenhum, so desaparece do ecra.

    Guarda as duas falhas: a que nao casa (fica sem cantos) e a que casa com
    a equipa errada (mostra os cantos do vizinho). A segunda e pior, e ja
    aconteceu: o "RCD Espanyol de Barcelona" resolvia para o Barcelona.
    """
    nomes_csv, nomes_api = LIGAS_REAIS[liga]
    csv = nomes_csv.split("|")

    resolvidos = {}
    for api in nomes_api:
        achado = fd_form.resolve_team(csv, api)
        assert achado is not None, f"{api} nao casou com nada em {liga}"
        resolvidos.setdefault(achado, []).append(api)

    duplicados = {k: v for k, v in resolvidos.items() if len(v) > 1}
    assert not duplicados, f"duas equipas de {liga} na mesma: {duplicados}"
    assert len(resolvidos) == len(nomes_api)


def test_every_league_the_board_fills_can_find_its_corner_file():
    """A chave da liga tem de ser a mesma dos dois lados.

    Esta e a falha que ja aconteceu e nao deu erro nenhum: o preenchimento
    passava "Premier League" e a tabela so tinha "PL". LEAGUE_FILES.get()
    devolvia None, league_rows() devolvia lista vazia, corner_record()
    devolvia None, e o quadro saia com setenta jogos e zero cantos sem uma
    linha de aviso em lado nenhum.
    """
    from football_data import SUPPORTED_LEAGUES

    # As oito domesticas tem ficheiro, pelo nome E pelo codigo.
    domesticas = {
        "Liga Portugal", "Premier League", "Championship", "La Liga",
        "Serie A", "Bundesliga", "Ligue 1", "Eredivisie",
    }
    for nome in domesticas:
        assert nome in SUPPORTED_LEAGUES, f"{nome} deixou de ser preenchida"
        codigo = SUPPORTED_LEAGUES[nome]
        assert fd_form.LEAGUE_FILES.get(nome), f"{nome} sem ficheiro de cantos"
        assert fd_form.LEAGUE_FILES.get(codigo), f"{codigo} sem ficheiro de cantos"
        assert fd_form.LEAGUE_FILES[nome] == fd_form.LEAGUE_FILES[codigo]

    # E as que nao tem cantos continuam sem, de propósito.
    for nome in set(SUPPORTED_LEAGUES) - domesticas:
        assert fd_form.LEAGUE_FILES.get(nome) is None, f"{nome} nao devia ter cantos"


def test_the_league_name_and_the_league_code_give_the_same_corners():
    semear("Premier League", [jogo("Man City", "Arsenal", 8, 3)] * 4)

    pelo_nome = corner_record("Premier League", "Manchester City FC", "Arsenal FC", epoca="2627")
    pelo_codigo = corner_record("PL", "Manchester City FC", "Arsenal FC", epoca="2627")

    assert pelo_nome is not None
    assert pelo_nome == pelo_codigo


def test_the_board_never_waits_for_the_network():
    """Sem cache, nao bloqueia: devolve nada e manda buscar por tras.

    Oito CSV descarregados dentro do pedido empurraram o quadro de trinta e
    cinco segundos para la dos cinquenta e cinco, e no Render gratuito a
    instancia adormece — logo isso acontecia na primeira abertura, que e a
    que alguem esta a ver. Os cantos valem 0,0015 de Brier por aposta; nao
    valem um quadro que nao abre.
    """
    chamou = []

    def nao_devia_ser_chamado(ficheiro, epoca):
        chamou.append(ficheiro)
        raise AssertionError("o quadro foi a rede")

    original = fd_form._fetch_csv
    fd_form._fetch_csv = nao_devia_ser_chamado
    try:
        assert fd_form.league_rows("PL", "2627", blocking=False) == []
        assert corner_record("PL", "Arsenal FC", "Chelsea FC", epoca="2627") is None
    finally:
        fd_form._fetch_csv = original
        fd_form._a_descarregar.clear()


def test_stale_corners_are_better_than_none():
    """Cache velha serve e manda-se buscar fresca por tras.

    Uma jornada atrasada nos cantos de uma equipa muda a previsao em
    decimas; esperar muda-a em nao aparecer.
    """
    ficheiro = fd_form.LEAGUE_FILES["PL"]
    velhas = [jogo("Man City", "Arsenal", 8, 3)] * 4
    fd_form._cache[f"{ficheiro}:2627"] = (0.0, velhas)  # de 1970

    original = fd_form._fetch_csv
    fd_form._fetch_csv = lambda f, e: velhas
    try:
        assert fd_form.league_rows("PL", "2627", blocking=False) == velhas
    finally:
        fd_form._fetch_csv = original
        fd_form._a_descarregar.clear()


# Os nomes que o quadro produziu mesmo, a 2 de Dezembro de 2026, colhidos da
# resposta de /data/probability-board em producao. Sao shortName do
# football-data.org, que e o que o preenchimento usa — e nao o nome longo.
NOMES_DO_QUADRO = [
    ("Bundesliga", "1. FC Köln"), ("Bundesliga", "Augsburg"), ("Bundesliga", "Bayern"),
    ("Bundesliga", "Bremen"), ("Bundesliga", "Frankfurt"), ("Bundesliga", "Freiburg"),
    ("Bundesliga", "Hoffenheim"), ("Bundesliga", "HSV"), ("Bundesliga", "Leverkusen"),
    ("Bundesliga", "M'gladbach"), ("Bundesliga", "Mainz"), ("Bundesliga", "RB Leipzig"),
    ("Bundesliga", "SC Paderborn"), ("Bundesliga", "Union Berlin"),
    ("Championship", "Birmingham"), ("Championship", "Blackburn"), ("Championship", "Bolton"),
    ("Championship", "Bristol City"), ("Championship", "Cardiff"), ("Championship", "Charlton"),
    ("Championship", "Derby County"), ("Championship", "Lincoln City"),
    ("Championship", "Middlesbrough"), ("Championship", "Millwall"), ("Championship", "Norwich"),
    ("Championship", "Portsmouth"), ("Championship", "QPR"), ("Championship", "Sheffield Utd"),
    ("Championship", "Southampton"), ("Championship", "Stoke"), ("Championship", "Swansea"),
    ("Championship", "Watford"), ("Championship", "West Brom"), ("Championship", "West Ham"),
    ("Championship", "Wolverhampton"), ("Championship", "Wrexham"),
    ("Eredivisie", "AZ"), ("Eredivisie", "Feyenoord"), ("Eredivisie", "Groningen"),
    ("Eredivisie", "NEC"), ("Eredivisie", "PSV"), ("Eredivisie", "Sittard"),
    ("Eredivisie", "Sparta"), ("Eredivisie", "Telstar"), ("Eredivisie", "Willem II"),
    ("Eredivisie", "Zwolle"),
    ("La Liga", "Alavés"), ("La Liga", "Atleti"), ("La Liga", "Barça"), ("La Liga", "Celta"),
    ("La Liga", "Deportivo"), ("La Liga", "Espanyol"), ("La Liga", "Levante"),
    ("La Liga", "Rayo Vallecano"), ("La Liga", "Real Madrid"), ("La Liga", "Real Sociedad"),
    ("La Liga", "Santander"), ("La Liga", "Villarreal"),
    ("Liga Portugal", "Arouca"), ("Liga Portugal", "Braga"), ("Liga Portugal", "CD Nacional"),
    ("Liga Portugal", "Marítimo"), ("Liga Portugal", "Porto"), ("Liga Portugal", "Santa Clara"),
    ("Liga Portugal", "SL Benfica"), ("Liga Portugal", "Sporting CP"),
    ("Ligue 1", "Angers SCO"), ("Ligue 1", "Auxerre"), ("Ligue 1", "Le Havre"),
    ("Ligue 1", "Le Mans"), ("Ligue 1", "Lille"), ("Ligue 1", "Lorient"), ("Ligue 1", "Monaco"),
    ("Ligue 1", "Paris FC"), ("Ligue 1", "PSG"), ("Ligue 1", "RC Lens"),
    ("Ligue 1", "Strasbourg"), ("Ligue 1", "Toulouse"),
    ("Premier League", "Arsenal"), ("Premier League", "Aston Villa"),
    ("Premier League", "Bournemouth"), ("Premier League", "Brentford"),
    ("Premier League", "Brighton Hove"), ("Premier League", "Chelsea"),
    ("Premier League", "Coventry City"), ("Premier League", "Crystal Palace"),
    ("Premier League", "Everton"), ("Premier League", "Fulham"), ("Premier League", "Hull City"),
    ("Premier League", "Ipswich Town"), ("Premier League", "Leeds United"),
    ("Premier League", "Liverpool"), ("Premier League", "Man City"),
    ("Premier League", "Man United"), ("Premier League", "Newcastle"),
    ("Premier League", "Nottingham"), ("Premier League", "Sunderland"),
    ("Premier League", "Tottenham"),
    ("Serie A", "Bologna"), ("Serie A", "Como 1907"), ("Serie A", "Frosinone"),
    ("Serie A", "Inter"), ("Serie A", "Lecce"), ("Serie A", "Monza"), ("Serie A", "Napoli"),
    ("Serie A", "Roma"),
]

CSV_DA_EPOCA = {
    "Championship": (
        "Birmingham|Blackburn|Bolton|Bristol City|Burnley|Cardiff|Charlton|Derby|Lincoln|"
        "Middlesbrough|Millwall|Norwich|Portsmouth|Preston|QPR|Sheffield United|Southampton|"
        "Stoke|Swansea|Watford|West Brom|West Ham|Wolves|Wrexham"
    ),
}


def test_the_names_the_board_really_produces_all_resolve():
    """Os nomes que o quadro deu mesmo, em producao, a 2 de Dezembro.

    Os outros testes usavam o nome LONGO do football-data.org ("Tottenham
    Hotspur FC"). O preenchimento usa o shortName, que para varios clubes e
    a alcunha: "Barça", "Atleti", "HSV". Tres jogos do quadro ficaram sem
    cantos por causa disso, e nenhum teste dava por nada.
    """
    csv_por_liga = {liga: nomes.split("|") for liga, (nomes, _) in LIGAS_REAIS.items()}
    csv_por_liga["Championship"] = CSV_DA_EPOCA["Championship"].split("|")

    falhas = []
    for liga, nome in NOMES_DO_QUADRO:
        if fd_form.resolve_team(csv_por_liga[liga], nome) is None:
            falhas.append(f"{liga}: {nome}")

    assert not falhas, "sem cantos por causa do nome: " + ", ".join(falhas)


def test_historical_form_excludes_match_day_future_and_other_seasons():
    def row(day, home, away, hs, aws, hc, ac):
        return {"Date": day, "HomeTeam": home, "AwayTeam": away,
                "HST": str(hs), "AST": str(aws), "HC": str(hc), "AC": str(ac)}

    semear("PL", [
        row("01/09/2024", "Man City", "Chelsea", 6, 2, 8, 3),
        row("03/09/2024", "Everton", "Arsenal", 3, 5, 4, 7),
        row("10/09/2024", "Man City", "Arsenal", 30, 30, 30, 30),
        row("11/09/2024", "Man City", "Arsenal", 50, 50, 50, 50),
        row("", "Man City", "Arsenal", 99, 99, 99, 99),
    ], epoca="2425")
    semear("PL", [row("01/09/2026", "Man City", "Arsenal", 80, 80, 80, 80)], epoca="2627")

    result = fd_form.historical_form("PL", "Man City", "Arsenal", "2024-09-10T19:00:00Z")
    assert result["jogos_remates_casa"] == 1
    assert result["remates_casa"] == 6
    assert result["remates_fora"] == 5
    assert result["cantos_casa"] == 8
    assert result["cantos_fora"] == 7
    assert "league_home_shots_avg" not in result


def test_historical_form_rejects_bad_cutoff():
    assert fd_form.historical_form("PL", "A", "B", "invalid") == {}
