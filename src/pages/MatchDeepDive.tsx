import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Loader2 } from "lucide-react";
import { AppLayout } from "@/components/layout/AppLayout";
import { Button } from "@/components/ui/button";
import { buildApiUrl } from "@/lib/apiConfig";
import { fetchBoardFromEngine, fetchBoardSnapshot } from "@/lib/boardSource";
import {
  hasScoreMatrix,
  readCachedBoard,
  writeCachedBoard,
  type BoardMatch,
} from "@/lib/probabilityBoardCache";
import { MatchIntelligence } from "@/components/MatchIntelligence";

const BOARD_DAYS = 7;
export default function MatchDeepDive() {
  const { fixtureId = "" } = useParams();
  const navigate = useNavigate();

  const [match, setMatch] = useState<BoardMatch | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [matrixLoading, setMatrixLoading] = useState(false);
  const [matrixRetry, setMatrixRetry] = useState(0);

  const numericId = Number(fixtureId);

  useEffect(() => {
    let cancelled = false;

    const findMatch = async (): Promise<BoardMatch | null> => {
      // The board this came from is already in hand; only a direct link or an
      // expired cache has to pay for the whole thing again.
      const cached = readCachedBoard(BOARD_DAYS);
      const hit = cached?.matches.find((item) => item.fixture_id === numericId);
      if (hit) return hit;

      const response = await fetch(
        buildApiUrl(`/data/probability-board?days=${BOARD_DAYS}`)
      );
      if (!response.ok) throw new Error(String(response.status));
      const data = await response.json();
      writeCachedBoard({
        days: BOARD_DAYS,
        matches: data.matches ?? [],
        unavailable: data.unavailable ?? [],
        skipped: data.skipped ?? 0,
      });
      return (
        (data.matches ?? []).find(
          (item: BoardMatch) => item.fixture_id === numericId
        ) ?? null
      );
    };

    setLoading(true);
    setError(null);
    setMatch(null);

    findMatch()
      .then((found) => {
        if (cancelled) return;
        if (!found) {
          setError("Este jogo já não está no quadro de probabilidades.");
          return;
        }
        setMatch(found);
      })
      .catch(() => {
        if (!cancelled) setError("Não foi possível carregar este jogo.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [numericId]);

  useEffect(() => {
    if (!match || match.fixture_id !== numericId) return;
    if (hasScoreMatrix(match.matriz_resultados)) {
      setMatrixLoading(false);
      return;
    }

    const controller = new AbortController();
    let cancelled = false;
    setMatrixLoading(true);
    const refresh = async () => {
      const cachedAt = readCachedBoard(BOARD_DAYS)?.computedAt ?? 0;
      const snapshot = await fetchBoardSnapshot(BOARD_DAYS);
      const savedMatch = snapshot?.matches.find((item) => item.fixture_id === numericId);
      if (snapshot && snapshot.computedAt >= cachedAt && savedMatch && hasScoreMatrix(savedMatch.matriz_resultados)) {
        return snapshot;
      }
      if (cancelled) return null;
      return fetchBoardFromEngine(BOARD_DAYS, controller.signal);
    };
    refresh()
      .then((fresh) => {
        if (!fresh) return;
        const updated = fresh.matches.find((item) => item.fixture_id === numericId);
        if (cancelled || !updated || !hasScoreMatrix(updated.matriz_resultados)) return;
        // Keep the entire forecast together: the matrix and markets must come
        // from the same calculation, not two different simulations.
        writeCachedBoard({
          days: BOARD_DAYS,
          matches: fresh.matches,
          unavailable: fresh.unavailable,
          skipped: fresh.skipped,
          computedAt: fresh.computedAt,
        });
        setMatch(updated);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setMatrixLoading(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [match, numericId, matrixRetry]);

  if (loading) {
    return (
      <AppLayout>
        <p className="flex items-center gap-2 py-12 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> A carregar o jogo...
        </p>
      </AppLayout>
    );
  }

  if (error || !match) {
    return (
      <AppLayout>
        <div className="py-12 text-center">
          <p className="text-sm text-muted-foreground">{error}</p>
          <Button className="sl-btn-primary mt-4" onClick={() => navigate("/probability")}>
            Voltar às probabilidades
          </Button>
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <Link to="/probability" className="mb-4 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Jogos
      </Link>
      <MatchIntelligence match={match} matrixLoading={matrixLoading} onMatrixRetry={() => setMatrixRetry((value) => value + 1)} />
    </AppLayout>
  );
}
