import type { PatternReading } from "@/lib/patternResearch";

/** Experimental historical coverage, not a validated betting recommendation. */
export function PatternMarketStatus({ reading }: { reading?: PatternReading }) {
  return <span className="inline-flex rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground" title={reading ? "Padrão experimental ainda não validado" : "Sem padrão histórico disponível para este mercado"}>
    {reading ? "Cuidado" : "Sem dados"}
  </span>;
}
