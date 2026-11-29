import type { ReactNode } from 'react';
import type { NewsItem, SectorId } from '../../engine/types';
import { useUi } from '../context';
import { firmName, NEWS_LABELS, SECTOR_COLORS, sectorName, signedPercent } from '../format';

export function Panel(props: { title: string; aside?: ReactNode; children: ReactNode; className?: string; testId?: string }) {
  return (
    <section className={`panel ${props.className ?? ''}`} data-testid={props.testId}>
      <header>
        <h2>{props.title}</h2>
        {props.aside}
      </header>
      {props.children}
    </section>
  );
}

export function Delta({ value, digits = 1 }: { value: number; digits?: number }) {
  const tone = value > 0.0005 ? 'up' : value < -0.0005 ? 'down' : 'flat';
  return (
    <span className={`delta ${tone}`}>
      {tone === 'up' ? '▲' : tone === 'down' ? '▼' : '■'} {signedPercent(value, digits)}
    </span>
  );
}

export function SectorTag({ sector }: { sector: SectorId }) {
  return (
    <span className="sector-tag">
      <i style={{ background: SECTOR_COLORS[sector] }} />
      {sectorName(sector)}
    </span>
  );
}

export function FirmLink({ firmId }: { firmId: string }) {
  const { openFirm } = useUi();
  return (
    <button type="button" className="link" onClick={() => openFirm(firmId)}>
      {firmName(firmId)}
    </button>
  );
}

export function NewsList({ items, showWeek = false }: { items: NewsItem[]; showWeek?: boolean }) {
  if (items.length === 0) return <p className="muted">Brak wiadomości.</p>;
  return (
    <ul className="news">
      {items.map((item) => (
        <li key={item.id} className={`news-${item.kind} importance-${item.importance}`}>
          <div className="news-head">
            <span className={`kind kind-${item.kind}`}>{NEWS_LABELS[item.kind]}</span>
            {showWeek && <span className="muted">tydz. {item.turn}</span>}
            <strong>{item.title}</strong>
          </div>
          <p>{item.body}</p>
          {item.firmIds.length > 0 && item.firmIds.length <= 4 && (
            <div className="news-links">
              {item.firmIds.map((id) => (
                <FirmLink key={id} firmId={id} />
              ))}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

export function Stat(props: { label: string; value: ReactNode; hint?: string; testId?: string }) {
  return (
    <div className="stat" title={props.hint}>
      <span>{props.label}</span>
      <strong data-testid={props.testId}>{props.value}</strong>
    </div>
  );
}

/**
 * What deserves attention first in a large world: weighty news and news about the
 * player's holdings. The rest stays in the information screen.
 */
export function headlines(items: NewsItem[], holds: (firmId: string) => boolean, limit = 8): { shown: NewsItem[]; rest: number } {
  const score = (n: NewsItem) => n.importance + (n.firmIds.some(holds) ? 2 : 0);
  const relevant = items.filter((n) => score(n) >= 2).sort((a, b) => score(b) - score(a) || b.turn - a.turn);
  const shown = items.length <= limit ? [...items].sort((a, b) => score(b) - score(a)) : relevant.slice(0, limit);
  return { shown, rest: items.length - shown.length };
}

/** Lines worth drawing in a crowded race: the leaders and the player. */
export function raceIds(table: { investorId: string }[], count = 5): string[] {
  const leaders = table.slice(0, count).map((r) => r.investorId);
  return leaders.includes('player') ? leaders : [...leaders, 'player'];
}
