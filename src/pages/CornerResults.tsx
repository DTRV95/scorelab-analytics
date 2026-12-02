import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Flag, Loader2, RefreshCw } from "lucide-react";
import { AppLayout } from "@/components/layout/AppLayout";
import { Button } from "@/components/ui/button";
import { fadeUp, stagger } from "@/lib/motion";
import {
  cornerVerdict,
  fetchCornerResults,
  marginPp,
  VERDICT_LABEL,
  VERDICT_TONE,
  type CornerResults as Registo,
} from "@/lib/cornerResults";

const DIAS = [3, 7, 14];

function pct(n: number | null | undefined): string {
  return n === null || n === undefined ? "—" : `${n.toFixed(1)}%`;
}

export default function CornerResults() {
  const [dias, setDias] = useState(7);
  const [registo, setRegisto] = useState<Registo | null>(null);
  const [erro, setErro] = useState("");
  const [aCarregar, setACarregar] = useState(true);

  const carregar = useCallback(
    (janela: number, signal?: AbortSignal) => {
      setACarregar(true);
      setErro("");
      return fetchCornerResults(janela, signal)
        .then((dados) => setRegisto(dados))
        .catch((e: unknown) => {
          if ((e as Error)?.name === "AbortError") return;
          setErro(
            (e as Error)?.message ||
              "O motor não respondeu. Se esteve parado pode demorar um minuto a acordar.",
          );
        })
        .finally(() => setACarregar(false));
    },
    [],
  );

  useEffect(() => {
    const controller = new AbortController();
    void carregar(dias, controller.signal);
    return () => controller.abort();
  }, [dias, carregar]);

  const resumo = registo?.resumo;
  const veredicto = resumo
    ? cornerVerdict(resumo.acertos, resumo.jogos, resumo.taxa_prometida_pct)
    : "cedo";
  const margem = resumo ? marginPp(resumo.acertos, resumo.jogos) : null;

  return (
    <AppLayout>
      <motion.div
        variants={stagger}
        initial="hidden"
        animate="show"
        className="space-y-5"
      >
        <motion.header variants={fadeUp} className="space-y-2">
          <div className="flex items-center gap-2">
            <Flag className="h-5 w-5 text-muted-foreground" />
            <h1 className="text-xl font-bold text-foreground">Cantos</h1>
          </div>
          <p className="max-w-2xl text-sm text-muted-foreground">
            De cada jogo, a linha de cantos que o modelo pôs mais alto — a que
            se apostaria — e o que aconteceu. Não é a média dos seis mercados:
            metade deles é o avesso da outra metade, e essa média sai sempre
            perto de 50% sem dizer nada sobre o que se faria com dinheiro.
          </p>
        </motion.header>

        <motion.div variants={fadeUp} className="flex flex-wrap items-center gap-2">
          {DIAS.map((janela) => (
            <Button
              key={janela}
              variant={janela === dias ? "default" : "outline"}
              size="sm"
              onClick={() => setDias(janela)}
            >
              {janela} dias
            </Button>
          ))}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void carregar(dias)}
            disabled={aCarregar}
          >
            {aCarregar ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            <span className="ml-2">Reconferir</span>
          </Button>
        </motion.div>

        {erro && (
          <motion.p
            variants={fadeUp}
            className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
          >
            {erro}
          </motion.p>
        )}

        {resumo && (
          <motion.section
            variants={fadeUp}
            className="rounded-2xl border border-border bg-[hsl(var(--sl-surface))] p-4"
          >
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                  Apostas conferidas
                </p>
                <p className="mt-1 font-mono-data text-2xl font-bold text-foreground">
                  {resumo.jogos}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                  Entraram
                </p>
                <p className="mt-1 font-mono-data text-2xl font-bold text-foreground">
                  {resumo.acertos}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                  Taxa real
                </p>
                <p className="mt-1 font-mono-data text-2xl font-bold text-foreground">
                  {pct(resumo.taxa_real_pct)}
                </p>
                {margem !== null && (
                  <p className="text-[11px] text-muted-foreground">
                    ± {margem.toFixed(1)}
                  </p>
                )}
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                  O modelo prometia
                </p>
                <p className="mt-1 font-mono-data text-2xl font-bold text-foreground">
                  {pct(resumo.taxa_prometida_pct)}
                </p>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center rounded-full px-3 py-1 text-[11px] font-semibold ring-1 ${VERDICT_TONE[veredicto]}`}
              >
                {VERDICT_LABEL[veredicto]}
              </span>
              {veredicto === "cedo" && (
                <span className="text-[11px] text-muted-foreground">
                  Abaixo de trinta apostas a margem passa os dezoito pontos — é
                  mais larga do que qualquer desvio que interesse encontrar.
                </span>
              )}
              {resumo.por_conferir > 0 && (
                <span className="text-[11px] text-muted-foreground">
                  {resumo.por_conferir} à espera da fonte: a jornada só é
                  publicada horas depois dos jogos, e não ter resposta ainda não
                  é o mesmo que ter falhado.
                </span>
              )}
            </div>
          </motion.section>
        )}

        {registo && registo.por_linha.length > 0 && (
          <motion.section variants={fadeUp} className="space-y-2">
            <h2 className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
              Por linha
            </h2>
            <div className="overflow-hidden rounded-2xl border border-border">
              <table className="w-full text-sm">
                <thead className="bg-[hsl(var(--sl-surface))] text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-left font-bold">Linha</th>
                    <th className="px-3 py-2 text-right font-bold">Apostas</th>
                    <th className="px-3 py-2 text-right font-bold">Entraram</th>
                    <th className="px-3 py-2 text-right font-bold">Real</th>
                    <th className="px-3 py-2 text-right font-bold">Dizia</th>
                  </tr>
                </thead>
                <tbody>
                  {registo.por_linha.map((linha) => (
                    <tr key={linha.mercado} className="border-t border-border">
                      <td className="px-3 py-2 text-foreground">{linha.mercado}</td>
                      <td className="px-3 py-2 text-right font-mono-data">{linha.n}</td>
                      <td className="px-3 py-2 text-right font-mono-data">
                        {linha.acertos}
                      </td>
                      <td className="px-3 py-2 text-right font-mono-data text-foreground">
                        {pct(linha.taxa_real_pct)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono-data text-muted-foreground">
                        {pct(linha.diz_pct)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </motion.section>
        )}

        {registo && registo.jogos.length > 0 && (
          <motion.section variants={fadeUp} className="space-y-2">
            <h2 className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
              Jogo a jogo, do mais provável para o menos
            </h2>
            <div className="space-y-2">
              {registo.jogos.map((pick) => (
                <div
                  key={`${pick.jogo}-${pick.mercado}`}
                  className="rounded-xl border border-border bg-[hsl(var(--sl-surface))] p-3"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-foreground">
                        {pick.jogo}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {pick.liga} · {pick.mercado}
                      </p>
                    </div>
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ${
                        pick.cantos_reais === null
                          ? "sl-pill-muted"
                          : pick.entrou
                            ? "sl-pill-win"
                            : "sl-pill-loss"
                      }`}
                    >
                      {pick.cantos_reais === null
                        ? "por conferir"
                        : pick.entrou
                          ? "entrou"
                          : "falhou"}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 font-mono-data text-[12px] text-muted-foreground">
                    <span>
                      dizia{" "}
                      <span className="text-foreground">
                        {pick.probabilidade_pct.toFixed(1)}%
                      </span>
                    </span>
                    {pick.odd_minima !== null && (
                      <span>
                        odd mínima{" "}
                        <span className="text-foreground">
                          {pick.odd_minima.toFixed(2)}
                        </span>
                      </span>
                    )}
                    {pick.cantos_esperados !== null && (
                      <span>esperava {pick.cantos_esperados.toFixed(2)}</span>
                    )}
                    {pick.cantos_reais !== null && (
                      <span>
                        saiu{" "}
                        <span className="text-foreground">{pick.cantos_reais}</span>
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </motion.section>
        )}

        {!aCarregar && !erro && registo && registo.jogos.length === 0 && (
          <motion.p variants={fadeUp} className="text-sm text-muted-foreground">
            Nenhum jogo conferível nesta janela. Os cantos vêm das oito ligas
            domésticas, e a fonte publica a jornada horas depois dos jogos.
          </motion.p>
        )}

        <motion.p
          variants={fadeUp}
          className="max-w-2xl text-[11px] leading-relaxed text-muted-foreground"
        >
          Medido em 23 641 jogos, o modelo de cantos bate a taxa base por 0,0015
          de Brier por aposta. É real e é pequeno: não chega sozinho para passar
          a margem de uma casa, que em cantos anda nos 5 a 7 por cento. A odd
          mínima é o ponto de equilíbrio — abaixo dela perde-se dinheiro a longo
          prazo, por muito que a linha entre.
        </motion.p>
      </motion.div>
    </AppLayout>
  );
}
