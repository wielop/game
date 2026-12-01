import { createContext, useContext } from 'react';
import type { Balance } from '../engine/config/balance';
import type { World } from '../engine/config/world';
import type { GameState, Order } from '../engine/types';

export type ScreenId = 'overview' | 'empire' | 'market' | 'company' | 'map' | 'economy' | 'competition' | 'business' | 'financing' | 'contracts' | 'debts' | 'prospects' | 'news' | 'rivals' | 'finance' | 'summary';

export interface Ui {
  game: GameState;
  /** Economic parameters of this game. */
  rules: Balance;
  pending: Order[];
  queue: (order: Order) => string[];
  open: (screen: ScreenId) => void;
  openFirm: (firmId: string) => void;
  selectedFirm: string;
  /** Who exists in this game. */
  world: World;
}

export const UiContext = createContext<Ui | null>(null);

export function useUi(): Ui {
  const ui = useContext(UiContext);
  if (!ui) throw new Error('UiContext is missing');
  return ui;
}
