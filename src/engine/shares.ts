/**
 * WORLD-02: companies may issue shares, so their number and the number that gives
 * control differ from company to company. Older careers always have 100 shares.
 */
import type { Balance } from './config/balance';
import type { FirmState } from './types';

type Issued = Pick<FirmState, 'issued'> | undefined;

/** Shares in existence. */
export const sharesOf = (balance: Balance, firm: Issued): number => firm?.issued ?? balance.market.sharesPerFirm;

/** The fewest shares that give control: more than half of them. */
export const controlNeeded = (balance: Balance, firm: Issued): number =>
  firm?.issued === undefined ? balance.market.controlThreshold : Math.floor(firm.issued / 2) + 1;

/** Block sizes were chosen for companies of 100 shares; this scales them. */
export const shareScale = (balance: Balance, firm: Issued): number => sharesOf(balance, firm) / balance.market.sharesPerFirm;
