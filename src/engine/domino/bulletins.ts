/**
 * Public information about the living economy. True and false signals are built by
 * the same function from the same fields, so nothing in them reveals which is which.
 */
import type { Balance } from '../config/balance';
import type { ShockRule } from '../config/dynamics';
import { firmConfig, SECTOR_NAMES, worldOf } from '../config/world';
import type { CyclePhase, EventInfo, FirmId, NewsItem, SectorId, Shock, ShockType } from '../types';

export const PHASE_NAMES: Record<CyclePhase, string> = {
  expansion: 'Ekspansja',
  slowdown: 'Spowolnienie',
  recession: 'Recesja',
  recovery: 'Odbudowa',
};

const PHASE_TEXT: Record<CyclePhase, string> = {
  expansion: 'Zamówienia z zewnątrz i konsumpcja są powyżej normy. Przy wysokim popycie łatwiej o braki i przeciążenia.',
  slowdown: 'Popyt, zwłaszcza zewnętrzny na stal i budownictwo, zaczyna słabnąć. Dalszy kierunek nie jest pewny.',
  recession: 'Popyt zewnętrzny wyraźnie spadł. Spółki z wysokimi kosztami stałymi zarabiają dużo mniej.',
  recovery: 'Zamówienia wracają do normy. Tempo odbudowy jest niepewne.',
};

export function shockName(balance: Balance, type: ShockType): string {
  return type === 'failure' ? 'Awaria' : balance.dynamics!.shocks[type].name;
}

/** Short label of an event or threat, used in causal chains. */
export function shockLabel(balance: Balance, type: ShockType, firmIds: FirmId[]): string {
  return type === 'failure' ? `Awaria ${firmConfig(firmIds[0]).name}` : shockName(balance, type);
}

/** Whether a disturbance is good news for the companies it concerns. */
export function isFavourable(rule: ShockRule): boolean {
  return rule.effect === 'wage' ? rule.direction < 0 : rule.direction > 0;
}

/** Companies whose products or costs a threat concerns. */
export function concernedFirms(balance: Balance, type: ShockType, firmIds: FirmId[]): FirmId[] {
  if (type === 'failure') return firmIds;
  const rule = balance.dynamics!.shocks[type];
  if (!rule.demand) return firmIds;
  const sectors = new Set(rule.demand.map((k) => k.split(':')[1] as SectorId));
  return worldOf(balance).firms.filter((f) => sectors.has(f.sector)).map((f) => f.id);
}

const chance = (p: number) => `${Math.round(p * 100)} na 100`;

export function signalNews(
  balance: Balance,
  week: number,
  type: ShockType,
  target: string,
  firmIds: FirmId[],
  level: number,
): NewsItem {
  const dynamics = balance.dynamics!;
  const { precision, name: levelName } = dynamics.levels[level];
  const rule = type === 'failure' ? undefined : dynamics.shocks[type];
  const favourable = rule ? isFavourable(rule) : false;
  const firms = concernedFirms(balance, type, firmIds);
  const rumor = level === 0;
  const title = rule ? rule.signalTitle : `Sygnały problemów technicznych: ${firmConfig(firmIds[0]).name}`;
  const subject = rule
    ? `Dotyczy: ${rule.sector ? SECTOR_NAMES[rule.sector].toLowerCase() : firms.map((f) => firmConfig(f).name).join(', ')}.`
    : 'Dostawcy części i załoga zgłaszają niepokojące objawy w instalacjach.';
  return {
    id: `sig-${week}-${type}-${target}`,
    turn: week + 1,
    kind: rumor ? 'rumor' : favourable ? 'forecast' : 'warning',
    category: 'event',
    title: rumor ? `Plotka: ${title.charAt(0).toLowerCase()}${title.slice(1)}` : title,
    body: `${subject} Ocena: ${levelName === 'plotka' ? 'informacja niepotwierdzona' : `sygnał ${levelName}`} — doniesienia tej klasy sprawdzają się mniej więcej w ${chance(precision)} przypadków w ciągu ${dynamics.signalWindow} tygodni.`,
    firmIds: firms.slice(0, 4),
    importance: !rumor && precision >= 0.5 ? 2 : 1,
    signal: { type, target, firmIds: firms, level, probability: precision, window: dynamics.signalWindow },
  };
}

function effectText(balance: Balance, shock: Shock): string {
  const size = `${Math.round(shock.intensity * 100)}%`;
  if (shock.type === 'failure') return `Moce niższe o ok. ${size}.`;
  const rule = balance.dynamics!.shocks[shock.type];
  if (rule.effect === 'capacity') return `Moce niższe o ok. ${size}.`;
  if (rule.effect === 'wage') return `Koszt pracy na jednostkę ${rule.direction < 0 ? 'niższy' : 'wyższy'} o ok. ${size}.`;
  return `Popyt odbiorców końcowych ${rule.direction > 0 ? 'rośnie' : 'spada'} docelowo o ok. ${size}${shock.ramp > 0 ? ', stopniowo' : ''}.`;
}

export function eventNews(
  balance: Balance,
  week: number,
  shock: Shock,
  phase: EventInfo['phase'],
): NewsItem {
  const rule = shock.type === 'failure' ? undefined : balance.dynamics!.shocks[shock.type];
  const label = shockLabel(balance, shock.type, shock.firmIds);
  const firms = concernedFirms(balance, shock.type, shock.firmIds);
  const repair = shock.repair;
  const money = (c: number) => `${Math.round(c / 100).toLocaleString('en-US').replace(/,/g, ' ')} $`;
  const text: Record<EventInfo['phase'], { title: string; body: string }> = {
    active: {
      title: shock.type === 'failure' ? `${label} (${shock.severity === 'severe' ? 'ciężka' : shock.severity === 'major' ? 'poważna' : 'drobna'})` : rule!.title,
      body: `Przyczyna: ${shock.cause}. ${effectText(balance, shock)}${repair ? ` Naprawa: ${money(repair.cost)}, przy pełnym finansowaniu co najmniej ${repair.weeks} tyg.; do spłacenia rachunku spółka nie wypłaca dywidend.` : ' Czas trwania nie jest znany.'}`,
    },
    ending: {
      title: `${label}: oznaki wygasania`,
      body: repair
        ? 'Wykonawca zapowiada rychłe zakończenie naprawy. Termin może się przesunąć.'
        : 'Analitycy widzą pierwsze oznaki powrotu do normy. To prognoza — zjawisko może potrwać dłużej.',
    },
    delayed: {
      title: `${label}: naprawa się opóźnia`,
      body: `Spółce brakuje wolnej gotówki. Do zapłaty pozostaje ${money(repair ? repair.cost - repair.paid : 0)}; zakład pracuje w ograniczonym zakresie, aż spłaci naprawę z bieżących wpływów.`,
    },
    resolved: {
      title: shock.type === 'failure' ? `${firmConfig(shock.firmIds[0]).name} przywraca pełne moce` : `Koniec: ${label.toLowerCase()}`,
      body: 'Zaburzenie ustąpiło. Ceny i wyniki wracają do równowagi z opóźnieniem.',
    },
  };
  const severe = shock.severity === 'severe';
  return {
    id: `ev-${shock.id}-${phase}`,
    turn: week + 1,
    kind: phase === 'ending' ? 'forecast' : 'fact',
    category: 'event',
    title: text[phase].title,
    body: text[phase].body,
    firmIds: firms.slice(0, 4),
    causeId: shock.id,
    importance: phase === 'active' ? (severe ? 3 : shock.severity === 'major' ? 2 : 1) : phase === 'delayed' ? 2 : 1,
    event: {
      shockId: shock.id,
      type: shock.type,
      target: shock.target,
      firmIds: firms,
      phase,
      start: shock.start,
      intensity: shock.intensity,
      severity: shock.severity,
      repair: repair ? { cost: repair.cost, weeks: repair.weeks } : undefined,
    },
  };
}

export function cycleNews(week: number, phase: CyclePhase): NewsItem {
  return {
    id: `cycle-${week}-${phase}`,
    turn: week + 1,
    kind: 'forecast',
    category: 'market',
    title: `Ekonomiści: ${PHASE_NAMES[phase].toLowerCase()}`,
    body: `${PHASE_TEXT[phase]} Ocena koniunktury pojawia się z opóźnieniem względem danych.`,
    firmIds: [],
    importance: 3,
    cycle: phase,
  };
}
