/** ECO-13B: income and gains of the player, kept apart so nothing is counted twice. */
import { investorAttribution } from '../../engine/analysis';
import { balanceSheet } from '../../engine/balanceSheet';
import { checkOrders } from '../../engine/orders';
import { useUi } from '../context';
import { money, signedMoney } from '../format';
import { Panel, Stat } from './common';

export function CapitalResult() {
  const { game, pending } = useUi();
  const sheet = balanceSheet(game, 'player');
  const positions = Object.entries(game.totals.player.positions);
  const dividends = positions.reduce((a, [, p]) => a + p!.dividends, 0);
  const realized = positions.reduce((a, [, p]) => a + (p!.realized ?? 0), 0);
  // What is held now against what it cost: not yet money.
  const cost = positions.reduce((a, [, p]) => a + (p!.basis?.cost ?? 0), 0);
  const unrealized = sheet.financial - cost;
  // Net worth also holds savings, claims and debts; see the credit panel.
  const premiums = -(investorAttribution(game, 'player').spread + investorAttribution(game, 'player').slippage);
  const takeovers = game.ledger
    .filter((t) => t.reason === 'sharePurchase' && ((t.from === 'player' && /-block-|^W/.test(t.ref)) || (t.from === 'escrow' && t.ref.includes('-player-'))))
    .reduce((a, t) => a + t.amount, 0);
  // Orders waiting for the end of the week reserve cash too.
  const waiting = pending.length ? checkOrders(game, 'player', pending) : undefined;
  const ordered = waiting ? Math.max(0, game.accounts.player - waiting.cashAfter) : 0;

  return (
    <Panel title="Dochody, zyski i gotówka" testId="capital-result">
      <div className="stats">
        <Stat label="Dywidendy od startu" value={money(dividends)} hint="Gotówka otrzymana od spółek" />
        <Stat label="Zyski zrealizowane" value={signedMoney(realized)} hint="Ze sprzedanych udziałów: cena sprzedaży minus średni koszt zakupu" />
        <Stat label="Niezrealizowana zmiana wartości" value={signedMoney(unrealized)} hint="Dzisiejsza wycena posiadanych udziałów minus ich koszt; to jeszcze nie pieniądze" />
        <Stat label="Zapłacone premie netto" value={signedMoney(premiums)} hint="O tyle więcej niż wycena zapłacono w transakcjach (ujemne = kupowano taniej). Zawarte w dwóch poprzednich liczbach" />
        <Stat label="Pakiety i wezwania (ostatnie tygodnie)" value={money(takeovers)} hint="Wydatki na pakiety i wezwania z zapisanej księgi" />
        <Stat label="Gotówka dostępna" value={money(sheet.free - ordered)} />
        <Stat label="Gotówka zarezerwowana" value={money(sheet.reserved + ordered)} hint="Zlecenia tego tygodnia, otwarte oferty, wezwania i rundy założycielskie" />
        <Stat label="Należności / zobowiązania" value={`${money(sheet.receivables)} / ${money(sheet.liabilities)}`} hint="Kredyty pojawią się w etapie bankowym" />
      </div>
    </Panel>
  );
}
