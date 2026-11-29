import { CORP } from '../engine/config/corp';
import { toUnits } from '../engine/resources';
import type { InvestorId, NewsKind, Order, SectorId } from '../engine/types';
import { FIRMS, SECTOR_NAMES } from '../engine/config/world';
import { INVESTOR_NAMES } from '../engine/intelligence';

const number = (digits: number) =>
  new Intl.NumberFormat('pl-PL', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    useGrouping: 'always' as unknown as boolean,
  });
const whole = number(0);
const one = number(1);

/** 12 345 $ (never "-0 $") */
export const money = (cents: number): string => `${whole.format(Math.round(cents / 100) || 0)} $`;
export const signedMoney = (cents: number): string => `${Math.round(cents / 100) > 0 ? '+' : ''}${money(cents)}`;
/** 12,3 tys. $ */
export const compact = (cents: number): string => `${one.format(cents / 100_000)} tys. $`;
export const units = (qty: number): string => one.format(toUnits(qty));
export const percent = (value: number, digits = 0): string => `${number(digits).format(value * 100)}%`;
export const signedPercent = (value: number, digits = 1): string =>
  `${value > 0.00001 ? '+' : ''}${percent(Math.abs(value) < 0.00001 ? 0 : value, digits)}`;

export const SECTOR_COLORS: Record<SectorId, string> = {
  energy: '#338ced',
  ore: '#e76624',
  logistics: '#00a888',
  steel: '#d28e05',
  food: '#e24d8b',
  construction: '#0aac23',
};

export const INVESTOR_COLORS: Record<InvestorId, string> = {
  player: '#338ced',
  kane: '#e76624',
  voss: '#00a888',
  crowe: '#d28e05',
};

export const investorName = (id: string): string =>
  INVESTOR_NAMES[id as InvestorId] ?? (id === 'marketFund' ? 'Fundusz rynku' : id);

export const sectorName = (id: SectorId): string => SECTOR_NAMES[id];
export const firmName = (id: string): string => FIRMS.find((f) => f.id === id)?.name ?? id;

export const NEWS_LABELS: Record<NewsKind, string> = {
  fact: 'Fakt',
  forecast: 'Prognoza',
  warning: 'Ostrzeżenie',
  rumor: 'Niepotwierdzone',
};

export const DIVIDEND_LABELS = {
  retain: 'Zatrzymuj gotówkę',
  standard: 'Standard: 25% nadwyżki tygodniowo',
  maximize: 'Maksimum: cała nadwyżka',
} as const;

export const MANDATE_LABELS = {
  growth: 'Wzrost: rozbudowa i modernizacja',
  profit: 'Rentowność: oszczędności i małe rozbudowy',
  safety: 'Bezpieczeństwo: remonty, magazyny, zapasy',
  dividends: 'Wypłata dywidend: tylko niezbędne remonty',
} as const;

const PROJECT_LABELS = Object.fromEntries(Object.entries(CORP.projects).map(([id, p]) => [id, p.name.toLowerCase()]));

export const MAINTENANCE_LABELS = {
  none: 'Wstrzymana',
  reduced: 'Ograniczona: połowa zużycia',
  standard: 'Standardowa: utrzymuje stan',
  intensive: 'Wzmożona: odrabia zaległości',
} as const;

export function orderLabel(order: Order): string {
  if (order.type === 'policy') {
    const dividend = { retain: 'bez dywidend', standard: 'dywidendy standard', maximize: 'dywidendy maks.' }[order.dividend];
    const upkeep = { none: ', bez konserwacji', reduced: ', konserwacja ogr.', standard: '', intensive: ', konserwacja wzm.' }[order.maintenance];
    return `Zarząd ${firmName(order.firmId)}: produkcja ${order.outputLimitPct}%, ${dividend}${upkeep}`;
  }
  if (order.type === 'offer') {
    return `Oferta do ${investorName(order.counterparty)}: ${order.side === 'buy' ? 'kupno' : 'sprzedaż'} ${order.shares} ud. ${firmName(order.firmId)} po ${money(order.price)}`;
  }
  if (order.type === 'project') return `Inwestycja ${firmName(order.firmId)}: ${PROJECT_LABELS[order.project]}`;
  if (order.type === 'project-control') {
    const action = { pause: 'wstrzymaj', resume: 'wznów', cancel: 'anuluj' }[order.action];
    return `${firmName(order.firmId)}: ${action} projekt`;
  }
  if (order.type === 'reply') return `${order.accept ? 'Przyjmij' : 'Odrzuć'} ofertę: ${firmName(order.firmId)}`;
  const limit = order.limit ? ` ${order.type === 'buy' ? 'do' : 'od'} ${money(order.limit)}` : '';
  return `${order.type === 'buy' ? 'Kup' : 'Sprzedaj'} ${order.shares} ud. ${firmName(order.firmId)}${limit}`;
}
