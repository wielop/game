/** FIN-01: the player's balance sheet with credit, and the debts of controlled companies. */
import { balanceSheet } from '../../engine/balanceSheet';
import { claimsOf, financePosition, instalment, loansOf, openDeposits, owed, weeklyInterest, weeklyService } from '../../engine/finance/books';
import { bestBank } from '../../engine/finance/credit';
import { investorWealth, scoreOf } from '../../engine/scoring';
import type { FirmId } from '../../engine/types';
import { publicView } from '../../engine/view';
import { useUi } from '../context';
import { money, percent, signedMoney } from '../format';
import { FirmLink, Panel, Stat } from './common';

export function CreditResult() {
  const { game } = useUi();
  const position = financePosition(game, 'player');
  const sheet = balanceSheet(game, 'player');
  const net = scoreOf(investorWealth(game, 'player'));
  const received =
    game.finance!.loans.filter((l) => l.lender === 'player').reduce((a, l) => a + l.paidInterest, 0) +
    game.finance!.deposits.filter((d) => d.owner === 'player').reduce((a, d) => a + d.received, 0);
  const paid = game.finance!.loans.filter((l) => l.borrower === 'player').reduce((a, l) => a + l.paidInterest, 0);
  return (
    <Panel title="Majątek, dług i płynność" testId="credit-result">
      <div className="stats">
        <Stat label="Majątek brutto" value={money(net + position.debt)} hint="Gotówka, udziały, lokaty i należności" />
        <Stat label="Zadłużenie" value={money(position.debt)} />
        <Stat label="Majątek netto" value={money(net)} />
        <Stat label="Dostępna gotówka" value={money(sheet.free)} hint="Bez pieniędzy zablokowanych na ofertach" />
        <Stat label={`Lokaty (${openDeposits(game, { owner: 'player' }).length})`} value={money(position.savings)} hint="Nie są gotówką do terminu" />
        <Stat label={`Należności z pożyczek (${claimsOf(game, 'player').length})`} value={money(position.claims)} hint="Po odjęciu rezerw na straty" />
        <Stat label="Przychody odsetkowe" value={money(received)} hint="Otrzymane, z zapisanych umów" />
        <Stat label="Koszty odsetkowe" value={money(paid)} hint="Zapłacone, z zapisanych umów" />
        <Stat label="Wynik z finansowania od startu" value={signedMoney(game.totals.player.parts.finance ?? 0)} hint="Odsetki otrzymane i zapłacone oraz straty" />
      </div>
    </Panel>
  );
}

export function CompanyDebt({ firms }: { firms: FirmId[] }) {
  const { game, rules, open } = useUi();
  const view = publicView(game);
  return (
    <Panel title="Zadłużenie spółek i finansowanie" testId="company-debt" aside={<button type="button" onClick={() => open('financing')}>Finansowanie →</button>}>
      <div className="scroll"><table>
        <thead><tr><th>Spółka</th><th>Dług</th><th>Odsetki / tydz.</th><th>Najbliższa rata</th><th>Zysk oper. / raty</th><th>Status</th><th title="Kredyt inwestycyjny 52 tygodnie bez zastawu">Ile jeszcze pożyczy bank</th></tr></thead>
        <tbody>{firms.map((id) => {
          const loans = loansOf(game, id);
          const debt = loans.reduce((a, l) => a + owed(l), 0);
          const interest = loans.reduce((a, l) => a + weeklyInterest(l.outstanding, l.rate), 0);
          const next = interest + loans.reduce((a, l) => a + instalment(l, game.turn), 0);
          const service = weeklyService(game, id);
          const earned = game.valuationHistory.at(-1)![id].normalizedEbitda;
          const probe = { borrower: id, amount: 1, term: 52, purpose: 'investment' as const, collateral: [] };
          const offer = bestBank(rules, view, probe);
          const room = offer?.decision.max ?? 0;
          return (
            <tr key={id}>
              <td><FirmLink firmId={id} /></td>
              <td className="num">{money(debt)}</td>
              <td className="num">{money(interest)}</td>
              <td className="num">{loans.length ? money(next) : '—'}</td>
              <td className="num">{service ? `${(earned / service).toFixed(2)}×` : '—'}</td>
              <td className={loans.some((l) => l.status !== 'active') ? 'down' : 'muted'}>{loans.some((l) => l.status !== 'active') ? 'zaległości — bez dywidend' : loans.length ? 'spłaca terminowo' : 'bez długu'}</td>
              <td className="num">{offer ? <>{money(room)}<span className="muted block">od {percent(offer.decision.rate, 1)} rocznie</span></> : 'odmowa'}</td>
            </tr>
          );
        })}</tbody>
      </table></div>
    </Panel>
  );
}
