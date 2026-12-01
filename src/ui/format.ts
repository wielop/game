import type { PricingPolicy, SourcingPolicy } from '../engine/types';
import { CORP } from '../engine/config/corp';
import type { Balance } from '../engine/config/balance';
import { institutionName, isInstitution } from '../engine/institutions';
import { toUnits } from '../engine/resources';
import type { InvestorId, NewsKind, Order, SectorId } from '../engine/types';
import { firmConfig, INVESTOR_COLORS, SECTOR_COLORS, SECTOR_NAMES } from '../engine/config/world';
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
/** 12,3 tys. $, from a million 1,25 mln $ */
export const compact = (cents: number): string =>
  Math.abs(cents) >= 100_000_000 ? `${number(2).format(cents / 100_000_000)} mln $` : `${one.format(cents / 100_000)} tys. $`;
export const units = (qty: number): string => one.format(toUnits(qty));
/** Order quantities are small: two decimals. */
export const amount = (qty: number): string => number(2).format(toUnits(qty));
/** Nominal capacity in whole or tenth units. */
export const capacityUnits = (value: number): string => one.format(value).replace(/,0$/, '');
export const percent = (value: number, digits = 0): string => `${number(digits).format(value * 100)}%`;
export const signedPercent = (value: number, digits = 1): string =>
  `${value > 0.00001 ? '+' : ''}${percent(Math.abs(value) < 0.00001 ? 0 : value, digits)}`;

export { SECTOR_COLORS, INVESTOR_COLORS };

/** Rules of the open game: names of institutions depend on them. */
let rules: Balance | undefined;
export const nameBy = (balance: Balance): void => {
  rules = balance;
};

export const investorName = (id: string): string =>
  INVESTOR_NAMES[id as InvestorId] ??
  (isInstitution(id) ? (rules ? institutionName(rules, id) : 'Fundusz rynku') : id);

/** Name of an investor, an institution or a company. */
export const partyLabel = (id: string): string => {
  const name = investorName(id);
  return name === id ? firmName(id) : name;
};

export const sectorName = (id: SectorId): string => SECTOR_NAMES[id];
export const firmName = (id: string): string => {
  try {
    return firmConfig(id).name;
  } catch {
    return id;
  }
};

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
    const action = { pause: 'wstrzymaj', resume: 'wznów', cancel: 'anuluj', raise: 'zwiększ budżet o 15% wyceny —' }[order.action];
    return `${firmName(order.firmId)}: ${action} projekt`;
  }
  if (order.type === 'offering') return `${order.listing ? 'Debiut giełdowy' : 'Emisja'} ${firmName(order.firmId)}: ${order.newShares + order.secondaryShares} ud. po ${money(order.price)}`;
  if (order.type === 'subscribe') return `Zapis na udziały ${firmName(order.firmId)}: ${order.shares} ud.`;
  if (order.type === 'found') return `Nowa spółka ${order.name}: obejmujesz ${order.shares} ze 100 udziałów`;
  if (order.type === 'join') return `Runda założycielska ${firmName(order.firmId)}: ${order.shares} ud.`;
  if (order.type === 'venture') return `${firmName(order.firmId)}: ${{ cancel: 'porzuć budowę', pause: 'wstrzymaj budowę', resume: 'wznów budowę', fund: `dopłać ${order.shares} ud.` }[order.action]}`;
  if (order.type === 'tender') return `Wezwanie na ${firmName(order.firmId)}: do ${order.shares} ud. po ${money(order.price)}`;
  if (order.type === 'tender-reply') return `Odpowiedź na wezwanie ${firmName(order.firmId)}: sprzedaję ${order.shares} ud.`;
  if (order.type === 'contract-offer') {
    const terms = order.terms;
    const what = order.amends ? (terms.weeks === 0 ? 'rozwiązanie za porozumieniem' : 'zmiana warunków') : order.side === 'buy' ? 'propozycja zakupu' : 'propozycja sprzedaży';
    return `${firmName(order.firmId)} → ${firmName(order.counterparty)}: ${what}, ${(terms.weekly / 1_000_000).toFixed(1).replace('.', ',')} jedn. tyg.`;
  }
  if (order.type === 'contract-reply') return `${firmName(order.firmId)}: ${{ accept: 'przyjmij', reject: 'odrzuć', counter: 'kontrpropozycja do' }[order.answer]} ofertę ${order.offerId}`;
  if (order.type === 'contract-act') return `${firmName(order.firmId)}: ${{ terminate: 'rozwiąż', withhold: 'wstrzymaj dostawy', resume: 'wznów dostawy' }[order.action]} (kontrakt ${order.contractId})`;
  if (order.type === 'contract-delegate') return `${firmName(order.firmId)}: ${order.on ? 'zarząd negocjuje umowy' : 'umowy zatwierdzasz sam'}`;
  if (order.type === 'debt-sell') return `Sprzedaż wierzytelności ${order.receivableId} za ${money(order.price)}`;
  if (order.type === 'debt-buy') return `Zakup wystawionej wierzytelności (oferta ${order.listingId})`;
  if (order.type === 'debt-bid') return `Oferta zakupu wierzytelności ${order.receivableId}: ${money(order.price)}`;
  if (order.type === 'debt-answer') return `${{ accept: 'Przyjęcie', reject: 'Odrzucenie', counter: 'Kontroferta wobec' }[order.answer]} oferty ${order.bidId}${order.price ? `: ${money(order.price)}` : ''}`;
  if (order.type === 'debt-withdraw') return `Wycofanie oferty ${order.offerId}`;
  if (order.type === 'debt-factor') return `Faktoring: sprzedaż faktury ${order.receivableId} do ${investorName(order.bank)}`;
  if (order.type === 'debt-delegate') return `${firmName(order.firmId)}: ${order.on ? 'zarząd zarządza należnościami' : 'o należnościach decydujesz sam'}`;
  if (order.type === 'borrow') return `Kredyt ${money(order.amount)} z ${investorName(order.lender)} dla: ${partyLabel(order.borrower)}, ${order.term} tyg.`;
  if (order.type === 'repay') return `Spłata kredytu ${order.loanId}: do ${money(order.amount)}`;
  if (order.type === 'deposit') return `Lokata ${money(order.amount)} w ${investorName(order.bank)} na ${order.term} tyg.`;
  if (order.type === 'withdraw') return `Zerwanie lokaty ${order.depositId}`;
  if (order.type === 'apply') return `Wniosek o pożyczkę ${money(order.amount)} dla: ${partyLabel(order.borrower)} (do ${percent(order.maxRate)} rocznie)`;
  if (order.type === 'lend') return `Oferta pożyczki ${money(order.amount)} na ${percent(order.rate)} rocznie`;
  if (order.type === 'accept-loan') return `Przyjęcie oferty pożyczki ${order.offerId}`;
  if (order.type === 'reply') return `${order.accept ? 'Przyjmij' : 'Odrzuć'} ofertę: ${firmName(order.firmId)}`;
  const limit = order.limit ? ` ${order.type === 'buy' ? 'do' : 'od'} ${money(order.limit)}` : '';
  return `${order.type === 'buy' ? 'Kup' : 'Sprzedaj'} ${order.shares} ud. ${firmName(order.firmId)}${limit}`;
}

export const PRICING_LABELS: Record<PricingPolicy, string> = {
  auto: 'Automatyczna', margin: 'Maksymalizacja marży', share: 'Zdobywanie rynku', stable: 'Stabilna cena', manual: 'Ręczna',
};

export const SOURCING_LABELS: Record<SourcingPolicy, string> = {
  balanced: 'Zrównoważony', cheapest: 'Najtańsi', reliable: 'Najbardziej niezawodni', preferred: 'Preferowani dostawcy', diversified: 'Wielu dostawców',
};
