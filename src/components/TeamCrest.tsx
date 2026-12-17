import { useState } from "react";
import { TeamFormMark } from "@/components/TeamFormMark";
import type { SeasonTeam } from "@/lib/leagueReport";

/**
 * Os emblemas que já se sabe que não vêm.
 *
 * O browser guarda em cache o que descarrega, mas não guarda o que falhou:
 * um 404 é pedido outra vez em cada linha que o use e em cada vez que a
 * lista se volta a desenhar. Um quadro tem cento e tal jogos, e uma
 * competição cuja fonte não publica emblemas dá duzentos pedidos falhados
 * por visita.
 *
 * Isto é por URL e não por componente, que é o que o useState fazia: a
 * mesma equipa aparece em várias linhas, e o que uma aprendeu serve às
 * outras. Vive enquanto a página estiver aberta, o que chega — numa visita
 * seguinte o que falhou pode já não falhar.
 */
const partidos = new Set<string>();

/**
 * O emblema de uma equipa, e o que se desenha quando ele não existe.
 *
 * Os emblemas vêm no mesmo payload de onde vem o nome da equipa — o backend
 * lia `shortName` e deitava o `crest` fora — e são servidos de um CDN da
 * própria fonte, sem chave. Custam zero pedidos.
 *
 * O que custa é confiar neles. Uma imagem de terceiros falha de três maneiras
 * e as três acontecem: a fonte não tem emblema para aquela equipa, tem e o
 * URL dá 404, ou tem e a rede do telemóvel desiste a meio. Nos três casos o
 * que o browser desenha por omissão é um ícone de imagem partida com um
 * texto alternativo ao lado, que numa lista de quinze jogos é pior do que não
 * ter emblemas nenhuns.
 *
 * Então o recuo não é um espaço vazio: é a sigla de três letras que a fonte
 * manda ao lado do emblema (`tla` — Troyes é ETR, Betis é BET), e se nem essa
 * vier, as iniciais do nome. Um círculo com BET lá dentro é um emblema
 * suficiente para se saber qual é a linha.
 *
 * Nunca é lido em voz alta: o nome da equipa está sempre escrito ao lado, e
 * uma imagem que repete o texto seguinte é ruído para quem ouve a página.
 */

/** As duas letras a que um nome se reduz, quando não há sigla. */
function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function TeamCrest({
  name,
  crest,
  tla,
  size = 24,
  className = "",
}: {
  /** O nome da equipa. Serve de recuo do recuo, não de legenda. */
  name: string;
  /** O URL do emblema, quando a fonte o traz. */
  crest?: string | null;
  /** A sigla de três letras da fonte, quando a traz. */
  tla?: string | null;
  /** Entre 22 e 28. O mesmo tamanho em toda a aplicação. */
  size?: number;
  className?: string;
}) {
  const [failed, setFailed] = useState(() =>
    crest ? partidos.has(crest) : false,
  );

  const box = { width: size, height: size } as const;

  if (!crest || failed) {
    return (
      <span
        aria-hidden="true"
        style={{ ...box, fontSize: Math.max(9, Math.round(size * 0.36)) }}
        className={`sl-crest-fallback flex-none ${className}`}
      >
        {tla || initials(name)}
      </span>
    );
  }

  return (
    <img
      src={crest}
      alt=""
      aria-hidden="true"
      loading="lazy"
      decoding="async"
      width={size}
      height={size}
      style={box}
      onError={() => {
        partidos.add(crest);
        setFailed(true);
      }}
      className={`sl-crest flex-none ${className}`}
    />
  );
}

/**
 * Os dois emblemas de um jogo, sobrepostos: casa à frente, fora atrás.
 *
 * Existe para não haver duas maneiras de desenhar o mesmo par — a lista do
 * Início e o quadro mostram a mesma coisa e tinham de a mostrar igual.
 */
export function MatchCrests({
  homeName,
  homeCrest,
  homeTla,
  awayName,
  awayCrest,
  awayTla,
  homeForm,
  awayForm,
  homeTopVenue = false,
  awayTopVenue = false,
  size = 24,
}: {
  homeName: string;
  homeCrest?: string | null;
  homeTla?: string | null;
  awayName: string;
  awayCrest?: string | null;
  awayTla?: string | null;
  homeForm?: SeasonTeam | null;
  awayForm?: SeasonTeam | null;
  homeTopVenue?: boolean;
  awayTopVenue?: boolean;
  size?: number;
}) {
  return (
    <span className="sl-crest-pair">
      <span className="relative inline-flex"><TeamCrest name={homeName} crest={homeCrest} tla={homeTla} size={size} /><TeamFormMark team={homeForm ?? null} venue="home" topVenue={homeTopVenue} /></span>
      <span className="relative inline-flex"><TeamCrest name={awayName} crest={awayCrest} tla={awayTla} size={size} /><TeamFormMark team={awayForm ?? null} venue="away" topVenue={awayTopVenue} /></span>
    </span>
  );
}
