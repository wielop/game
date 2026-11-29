import { createContext, useContext } from 'react';
import type { Balance } from '../engine/config/balance';
import type { GameState, Order } from '../engine/types';

export type ScreenId = 'overview' | 'empire' | 'market' | 'company' | 'map' | 'news' | 'rivals' | 'finance' | 'summary';

export interface Ui {
  game: GameState;
  /** Economic parameters of this game. */
  rules: Balance;
  pending: Order[];
  queue: (order: Order) => string[];
  open: (screen: ScreenId) => void;
  openFirm: (firmId: string) => void;
  selectedFirm: string;
}

export const UiContext = createContext<Ui | null>(null);

export function useUi(): Ui {
  const ui = useContext(UiContext);
  if (!ui) throw new Error('UiContext is missing');
  return ui;
}
