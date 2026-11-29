/**
 * Weekly uniform-price auction of one company's shares. Pure: orders in, price
 * and fills out. The price maximises the executable volume; among equal volumes
 * it minimises the imbalance and then stays closest to the reference price.
 * Better limits are served first; equal limits share pro rata, leftover single
 * shares by seeded tickets, so processing order favours nobody.
 */
import type { Rng } from '../random';
import { sum } from '../resources';
import type { AccountId, Cents } from '../types';

export interface AuctionOrder {
  ref: string;
  owner: AccountId;
  shares: number;
  limit: Cents;
}

export interface Match {
  buy: AuctionOrder;
  sell: AuctionOrder;
  shares: number;
}

export interface AuctionResult {
  /** Undefined when no bid reaches any ask. */
  price?: Cents;
  volume: number;
  /** Filled shares per order reference. */
  filled: Record<string, number>;
  matches: Match[];
}

const demandAt = (bids: AuctionOrder[], price: Cents) => sum(bids.filter((o) => o.limit >= price).map((o) => o.shares));
const supplyAt = (asks: AuctionOrder[], price: Cents) => sum(asks.filter((o) => o.limit <= price).map((o) => o.shares));

export function clearingPrice(bids: AuctionOrder[], asks: AuctionOrder[], reference: Cents): { price?: Cents; volume: number } {
  const candidates = [...new Set([...bids, ...asks].map((o) => o.limit).concat(reference))];
  let best: { price: Cents; volume: number; imbalance: number; distance: number } | undefined;
  for (const price of candidates) {
    const demand = demandAt(bids, price);
    const supply = supplyAt(asks, price);
    const volume = Math.min(demand, supply);
    if (volume === 0) continue;
    const imbalance = Math.abs(demand - supply);
    const distance = Math.abs(price - reference);
    const better =
      !best ||
      volume > best.volume ||
      (volume === best.volume &&
        (imbalance < best.imbalance ||
          (imbalance === best.imbalance && (distance < best.distance || (distance === best.distance && price < best.price)))));
    if (better) best = { price, volume, imbalance, distance };
  }
  return best ? { price: best.price, volume: best.volume } : { volume: 0 };
}

/** Gives `volume` shares to the eligible orders: by price priority, pro rata within a price. */
function allocate(orders: AuctionOrder[], volume: number, better: (a: Cents, b: Cents) => number, rng: Rng) {
  const filled: Record<string, number> = {};
  // Tickets are drawn in a canonical order.
  const canonical = [...orders].sort((a, b) => a.ref.localeCompare(b.ref));
  const ticket = new Map(canonical.map((o) => [o.ref, rng()]));
  let left = volume;
  const levels = [...new Set(orders.map((o) => o.limit))].sort(better);
  for (const level of levels) {
    if (left === 0) break;
    const group = canonical.filter((o) => o.limit === level);
    const wanted = sum(group.map((o) => o.shares));
    if (wanted <= left) {
      for (const o of group) filled[o.ref] = o.shares;
      left -= wanted;
      continue;
    }
    const exact = group.map((o) => (left * o.shares) / wanted);
    const parts = exact.map(Math.floor);
    let rest = left - sum(parts);
    const order = group
      .map((_, i) => i)
      .sort((a, b) => exact[b] - parts[b] - (exact[a] - parts[a]) || ticket.get(group[a].ref)! - ticket.get(group[b].ref)!);
    for (let k = 0; rest > 0; k++, rest--) parts[order[k % order.length]] += 1;
    group.forEach((o, i) => (filled[o.ref] = parts[i]));
    left = 0;
  }
  return filled;
}

export function runAuction(bids: AuctionOrder[], asks: AuctionOrder[], reference: Cents, rng: Rng): AuctionResult {
  const { price, volume } = clearingPrice(bids, asks, reference);
  if (price === undefined) return { volume: 0, filled: {}, matches: [] };
  const buyers = bids.filter((o) => o.limit >= price);
  const sellers = asks.filter((o) => o.limit <= price);
  const bought = allocate(buyers, volume, (a, b) => b - a, rng);
  const sold = allocate(sellers, volume, (a, b) => a - b, rng);
  const queue = (orders: AuctionOrder[], filled: Record<string, number>) =>
    orders
      .filter((o) => filled[o.ref] > 0)
      .sort((a, b) => a.ref.localeCompare(b.ref))
      .map((order) => ({ order, left: filled[order.ref] }));
  const buyQueue = queue(buyers, bought);
  const sellQueue = queue(sellers, sold);
  const matches: Match[] = [];
  let i = 0;
  let j = 0;
  while (i < buyQueue.length && j < sellQueue.length) {
    const shares = Math.min(buyQueue[i].left, sellQueue[j].left);
    matches.push({ buy: buyQueue[i].order, sell: sellQueue[j].order, shares });
    buyQueue[i].left -= shares;
    sellQueue[j].left -= shares;
    if (buyQueue[i].left === 0) i++;
    if (sellQueue[j].left === 0) j++;
  }
  return { price, volume, filled: { ...bought, ...sold }, matches };
}
