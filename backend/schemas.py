from pydantic import BaseModel, Field
from typing import List, Optional


class AnalyzeRequest(BaseModel):
    equipa_casa: str
    equipa_fora: str
    liga: str = "default"

    jogos_casa: int
    golos_marcados_casa: int
    golos_sofridos_casa: int
    jogos_casa_rec: int
    golos_marcados_casa_rec: int
    golos_sofridos_casa_rec: int

    jogos_fora: int
    golos_marcados_fora: int
    golos_sofridos_fora: int
    jogos_fora_rec: int
    golos_marcados_fora_rec: int
    golos_sofridos_fora_rec: int

    odd_mais_25: float
    odd_menos_25: float
    odd_mais_35: float
    odd_menos_35: float
    odd_ambas_marcam: float
    odd_ambas_nao_marcam: float
    odd_casa: float
    odd_empate: float
    odd_fora: float
    odd_1x: float = 0
    odd_2x: float = 0
    odd_1x_menos_35: float = 0
    odd_2x_menos_35: float = 0
    odd_1x_mais_15: float = 0
    odd_2x_mais_15: float = 0

    banca: float
    fracao_kelly: float
    league_home_goals_avg: float = Field(default=1.45, gt=0)
    league_away_goals_avg: float = Field(default=1.15, gt=0)
    dixon_coles_rho: float = Field(default=-0.08, ge=-0.5, le=0.5)
    shrinkage_matches: float = Field(default=6.0, ge=0.0, le=30.0)

    # Remates à baliza, que entram no λ dos golos com peso 0,70. Estão aqui
    # e não só no ProbabilityRequest porque é o MESMO motor de golos: uma
    # análise com preço merece o mesmo λ que uma sem. Ver GOALS_FROM_SHOTS.
    remates_casa: Optional[int] = None
    remates_sofridos_casa: Optional[int] = None
    remates_casa_rec: Optional[int] = None
    remates_sofridos_casa_rec: Optional[int] = None
    remates_fora: Optional[int] = None
    remates_sofridos_fora: Optional[int] = None
    remates_fora_rec: Optional[int] = None
    remates_sofridos_fora_rec: Optional[int] = None
    jogos_remates_casa: Optional[int] = None
    jogos_remates_casa_rec: Optional[int] = None
    jogos_remates_fora: Optional[int] = None
    jogos_remates_fora_rec: Optional[int] = None
    league_home_shots_avg: float = Field(default=4.78, gt=0)
    league_away_shots_avg: float = Field(default=3.96, gt=0)


class ProbabilityRequest(BaseModel):
    """Everything a forecast needs and nothing a price would change.

    No odds, no bankroll, no Kelly fraction: this exists so a match can be
    read as pure probability before a bookmaker's price ever enters the
    picture.
    """

    equipa_casa: str
    equipa_fora: str
    liga: str = "default"

    jogos_casa: int
    golos_marcados_casa: int
    golos_sofridos_casa: int
    jogos_casa_rec: int
    golos_marcados_casa_rec: int
    golos_sofridos_casa_rec: int

    jogos_fora: int
    golos_marcados_fora: int
    golos_sofridos_fora: int
    jogos_fora_rec: int
    golos_marcados_fora_rec: int
    golos_sofridos_fora_rec: int

    league_home_goals_avg: float = Field(default=1.45, gt=0)
    league_away_goals_avg: float = Field(default=1.15, gt=0)
    dixon_coles_rho: float = Field(default=-0.08, ge=-0.5, le=0.5)
    shrinkage_matches: float = Field(default=6.0, ge=0.0, le=30.0)

    # Cantos. Opcionais: sem eles nao sai previsao de cantos nenhuma, em vez
    # de sair a media da liga disfarcada de previsao. Ver backend/corners.py.
    cantos_casa: Optional[int] = None
    cantos_sofridos_casa: Optional[int] = None
    cantos_casa_rec: Optional[int] = None
    cantos_sofridos_casa_rec: Optional[int] = None
    cantos_fora: Optional[int] = None
    cantos_sofridos_fora: Optional[int] = None
    cantos_fora_rec: Optional[int] = None
    cantos_sofridos_fora_rec: Optional[int] = None
    # Contagens proprias: um jogo cujo CSV nao traz colunas de cantos conta
    # para os golos e nao pode contar para os cantos.
    jogos_cantos_casa: Optional[int] = None
    jogos_cantos_casa_rec: Optional[int] = None
    jogos_cantos_fora: Optional[int] = None
    jogos_cantos_fora_rec: Optional[int] = None
    league_home_corners_avg: float = Field(default=5.43, gt=0)
    league_away_corners_avg: float = Field(default=4.47, gt=0)

    # Remates à baliza. Entram no λ dos golos com peso 0,70 — ver
    # GOALS_FROM_SHOTS em model.py. Sem eles o motor recua para só-golos.
    remates_casa: Optional[int] = None
    remates_sofridos_casa: Optional[int] = None
    remates_casa_rec: Optional[int] = None
    remates_sofridos_casa_rec: Optional[int] = None
    remates_fora: Optional[int] = None
    remates_sofridos_fora: Optional[int] = None
    remates_fora_rec: Optional[int] = None
    remates_sofridos_fora_rec: Optional[int] = None
    jogos_remates_casa: Optional[int] = None
    jogos_remates_casa_rec: Optional[int] = None
    jogos_remates_fora: Optional[int] = None
    jogos_remates_fora_rec: Optional[int] = None
    league_home_shots_avg: float = Field(default=4.78, gt=0)
    league_away_shots_avg: float = Field(default=3.96, gt=0)


class ProbabilityMarketResult(BaseModel):
    mercado: str
    grupo: str
    probabilidade_pct: float
    min_pct: float
    max_pct: float


class ProbabilityResponse(BaseModel):
    lambda_casa: float
    lambda_fora: float
    total_golos_esperados: float
    amostra_pct: float
    amostra_label: str
    mercados: List[ProbabilityMarketResult]
    matriz_resultados: Optional[List[List[float]]] = None
    # Nulos quando o jogo vem sem historico de cantos, que e o caso honesto
    # de nao haver nada a dizer.
    total_cantos_esperados: Optional[float] = None
    lambda_cantos_casa: Optional[float] = None
    lambda_cantos_fora: Optional[float] = None


class ProbabilityBoardMatch(BaseModel):
    """One row of the auto-ranked probability board."""

    fixture_id: int
    league: str
    home_name: str
    away_name: str
    # Os emblemas, pela mesma razão que league_pct e os cantos abaixo: um
    # campo que o esquema não conhece sai do motor e não chega à página, sem
    # nada dito. Nulos quando a fonte não traz emblema para aquela equipa, e
    # aí é a sigla que se desenha.
    home_crest: Optional[str] = None
    home_tla: Optional[str] = None
    away_crest: Optional[str] = None
    away_tla: Optional[str] = None
    kickoff: Optional[str] = None
    headline_market: str
    headline_pct: float
    # The competition's own rate for that market, and the gap. Declared here
    # or FastAPI drops them on the way out: a field the schema does not know
    # about leaves the engine and never reaches the page, with nothing said.
    league_pct: Optional[float] = None
    edge_pp: Optional[float] = None
    amostra_pct: float
    amostra_label: str
    lambda_casa: float
    lambda_fora: float
    total_golos_esperados: float
    # Os cantos tambem precisam de ser declarados aqui, pela mesma razao que
    # league_pct e edge_pp acima: um campo que o esquema nao conhece sai do
    # motor e nao chega a pagina, sem nada dito. Aconteceu: os mercados de
    # cantos apareciam e o total esperado nao.
    total_cantos_esperados: Optional[float] = None
    lambda_cantos_casa: Optional[float] = None
    lambda_cantos_fora: Optional[float] = None
    mercados: List[ProbabilityMarketResult]
    matriz_resultados: Optional[List[List[float]]] = None


class ProbabilityBoardResponse(BaseModel):
    matches: List[ProbabilityBoardMatch]
    unavailable: List[str]
    skipped: int
    # Fixtures inside the window that did not fit the board. Reported rather
    # than dropped in silence: a missing game and a game that lost are not the
    # same thing to somebody deciding what to bet.
    truncated: int = 0


class MarketResult(BaseModel):
    mercado: str
    odd: float
    prob_usada_pct: float
    prob_implicita_pct: float
    value_bet_pct: float
    edge_lb_pct: float
    robustness_pct: float
    uncertainty_pct: float
    kelly_pct: float
    stake_sugerida: float
    risco: int
    confianca: float
    classificacao: str
    decisao: str


class AnalyzeResponse(BaseModel):
    lambda_casa: float
    lambda_fora: float
    total_golos_esperados: float
    margem_casa_pct: float = 0.0
    mercados: List[MarketResult]
