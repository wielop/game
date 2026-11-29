/**
 * WORLD-02: competitors found companies, join founding rounds, take up and offer
 * shares — with the same public figures, prices and checks as the player.
 */
import { balanceOf } from '../config/versions';
import { firmConfig, worldOf } from '../config/world';
import type { VentureSize } from '../config/ventures';
import { preemption } from '../capital/offering';
import { holding } from '../exchange';
import { controlNeeded, shareScale, sharesOf } from '../shares';
import { activeVentures, planVenture, ventureId } from '../ventures';
import { mayList } from '../orders';
import type { Cents, InvestorId, Order, SectorId } from '../types';
import type { PublicView } from '../view';
import type { Personality } from './personalities';

type Add = (order: Order, reason: string) => boolean;

const money = (c: Cents) => `${Math.round(c / 100).toLocaleString('en-US').replace(/,/g, ' ')} $`;

/** Weekly earnings against the money built in that make a new company worth it. */
const WORTHWHILE = 1 / 70;
/** Sectors busier than this leave room for another producer. */
const BUSY = 0.88;

export function planEnterprise(
  view: PublicView,
  investorId: InvestorId,
  p: Personality,
  /** Cash above the reserve. */
  budget: Cents,
  add: Add,
): Cents {
  const balance = balanceOf(view);
  if (!balance.ventures) return 0;
  const world = worldOf(balance);
  let spent = 0;
  const ventures = activeVentures(view);

  // Own building sites: pay what is missing while it still makes sense, otherwise give up.
  for (const venture of ventures) {
    if (venture.status !== 'building' || venture.founder !== investorId) continue;
    const project = venture.project!;
    if (project.delay !== 'budget') continue;
    const cost = 10 * venture.sharePrice;
    if (cost <= budget - spent && view.turn - venture.created < 40) {
      if (add({ type: 'venture', firmId: venture.id, action: 'fund', shares: 10 }, `Dopłaca do budowy ${venture.def.name}: zabrakło budżetu.`)) spent += cost;
    } else if (view.turn - venture.created >= 40) {
      add({ type: 'venture', firmId: venture.id, action: 'cancel' }, `Porzuca budowę ${venture.def.name}: nie ma z czego jej dokończyć.`);
    }
  }

  // Founding rounds of others.
  for (const venture of ventures) {
    if (venture.status !== 'raising' || venture.created >= view.turn || venture.founder === investorId) continue;
    const quote = planVenture(balance, view, venture.def.sector, venture.size, venture.plan);
    if (quote.weeklyEarnings < quote.building * WORTHWHILE) continue;
    const liking = p.preferredSectors.includes(venture.def.sector) || p.anyTarget || p.founds === 'partner';
    const shares = Math.min(100 - venture.founderShares, liking ? 25 : 12, Math.floor((budget - spent) / 2 / venture.sharePrice));
    if (shares < 3) continue;
    if (add({ type: 'join', firmId: venture.id, shares }, `Dokłada się do ${venture.def.name}: ${shares} ud. po ${money(venture.sharePrice)}.`)) spent += shares * venture.sharePrice;
  }

  // Offerings: take up shares worth their price; owners protect their control.
  for (const offering of view.offerings ?? []) {
    if (offering.status !== 'open' || offering.made >= view.turn || offering.by === investorId) continue;
    const value = view.valuationHistory[view.valuationHistory.length - 1][offering.firmId]?.price ?? 0;
    const liking = p.preferredSectors.includes(firmConfig(offering.firmId).sector) ? 1.08 : 1.02;
    if (offering.price > value * liking) continue;
    const rights = preemption(balance, view, offering, investorId);
    const wanted = Math.max(rights, Math.round((p.seeksControl ? 20 : 10) * shareScale(balance, view.firms[offering.firmId])));
    const shares = Math.min(wanted, offering.newShares + offering.secondaryShares, Math.floor((budget - spent) / 2 / offering.price));
    if (shares < 1) continue;
    if (add({ type: 'subscribe', firmId: offering.firmId, offeringId: offering.id, shares }, `Zapisuje się na ${shares} ud. ${firmConfig(offering.firmId).name} po ${money(offering.price)}.`)) spent += shares * offering.price;
  }

  // Own companies: list young profitable private ones; ask for capital where a project starves.
  const index = world.investorIds.indexOf(investorId);
  if ((view.turn + index) % 13 === 0) {
    for (const f of world.firms) {
      const firm = view.firms[f.id];
      if (firm.listed === false ? !mayList(view.shares[f.id], firm.controller, investorId) : firm.controller !== investorId) continue;
      const value = view.valuationHistory[view.valuationHistory.length - 1][f.id].price;
      const issued = sharesOf(balance, firm);
      const owned = holding(view, f.id, investorId);
      const spare = firm.controller === investorId ? owned - controlNeeded(balance, firm) : 0;
      if (firm.listed === false) {
        const weeks = firm.reports.length;
        const profitable = weeks >= 12 && firm.reports.slice(-4).every((r) => r.ebitda > 0);
        if (!profitable) continue;
        const float = Math.ceil(balance.ventures.offering.listingFloat * issued * 1.1);
        const secondary = Math.min(owned, float);
        if (add({ type: 'offering', firmId: f.id, newShares: float - secondary + Math.ceil(issued * 0.1), secondaryShares: secondary, price: value, minShares: Math.ceil(float / 2), listing: true },
          `Wprowadza ${f.name} na giełdę po ${money(value)} za udział.`)) break;
      } else if (firm.corp?.saving && spare > 8 * shareScale(balance, firm) && view.accounts[f.id] < view.valuationHistory[view.valuationHistory.length - 1][f.id].equity * 0.05) {
        const newShares = Math.max(1, Math.round(issued * 0.1));
        if (add({ type: 'offering', firmId: f.id, newShares, secondaryShares: 0, price: Math.round(value * 0.97), minShares: Math.ceil(newShares / 2), listing: false },
          `Ogłasza emisję ${newShares} nowych udziałów ${f.name}: spółce brakuje gotówki na inwestycję.`)) break;
      }
    }
  }

  // One investor a week considers founding, so they do not all rush into one sector.
  if (p.founds && view.turn > 4 && (view.turn + index) % world.investorIds.length === 0) {
    const own = ventures.filter((v) => v.founder === investorId).length;
    if (own === 0 && ventures.length + (view.companies?.length ?? 0) < balance.ventures.limits.companies) {
      const taken = new Set<SectorId>(ventures.map((v) => v.def.sector));
      const options = world.sectorIds
        .filter((s) => !taken.has(s) && (!p.preferredSectors.length || p.preferredSectors.includes(s) || p.founds === 'partner'))
        .flatMap((sector) =>
          (['medium', 'small'] as VentureSize[]).map((size) => ({ sector, size, quote: planVenture(balance, view, sector, size, 'modern') })),
        )
        .filter((o) => o.quote.utilisation >= BUSY && o.quote.weeklyEarnings >= o.quote.building * WORTHWHILE)
        .map((o) => ({ ...o, shares: Math.min(100, Math.floor((budget - spent) / o.quote.sharePrice)) }))
        .filter((o) => (p.founds === 'partner' ? o.shares >= balance.ventures!.founderShares : o.shares >= 55))
        // Buying a plant in the sector must not be clearly cheaper than building one.
        .filter((o) => {
          const cheapest = Math.min(
            ...world.firms
              .filter((f) => f.sector === o.sector)
              .map((f) => (view.valuationHistory[view.valuationHistory.length - 1][f.id].equity / f.capacity) * o.quote.def.capacity),
          );
          return o.quote.capital < cheapest * 1.35;
        })
        .sort((a, b) => b.quote.weeklyEarnings / b.quote.capital - a.quote.weeklyEarnings / a.quote.capital || a.sector.localeCompare(b.sector));
      const best = options[0];
      if (best) {
        const surname = (world.investors.find((i) => i.id === investorId)?.name ?? investorId).split(' ').at(-1)!;
        const sectorName = world.sectors.find((s) => s.id === best.sector)!.name.split(' ')[0];
        const name = `${surname} ${sectorName}`.slice(0, 26) + ((view.companies?.length ?? 0) > 0 ? ` ${view.turn}` : '');
        const shares = p.founds === 'partner' ? Math.min(best.shares, 55) : best.shares;
        const order: Order = {
          type: 'found', name, sector: best.sector, size: best.size, plan: 'modern', shares,
          minShares: shares === 100 ? 100 : Math.max(shares, balance.ventures.minShares), mandate: p.mandate ?? 'growth',
          firmId: ventureId(view.turn, investorId, best.sector, name, best.size, 'modern'),
        };
        if (add(order, `Zakłada spółkę ${name}: sektor pracuje na ${Math.round(best.quote.utilisation * 100)}% mocy, a kupno zakładu nie jest dużo tańsze.`)) {
          spent += shares * best.quote.sharePrice;
        }
      }
    }
  }
  return spent;
}
