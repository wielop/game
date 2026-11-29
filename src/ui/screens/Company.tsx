import { useState } from 'react';
import { BALANCE, firmConfig } from '../../engine/config/balance';
import { cashReserve } from '../../engine/dividends';
import { buyCost, holding } from '../../engine/exchange';
import { inventoryValue, bookEquity } from '../../engine/companies';
import { checkOrders } from '../../engine/orders';
import { OUTPUT_LIMITS, SECTOR_IDS, type DividendPolicy, type FirmReport, type OutputLimit, type Order } from '../../engine/types';
import { LineChart } from '../components/Charts';
import { Delta, FirmLink, Panel, SectorTag, Stat } from '../components/common';
import { TradeBox } from '../components/TradeBox';
import { useUi } from '../context';
import { compact, DIVIDEND_LABELS, firmName, investorName, money, SECTOR_COLORS, sectorName, signedMoney, units } from '../format';
import { withOrder } from '../useGame';

const LIMITS: Record<string, string> = {
  demand: 'popyt (produkuje tyle, ile zamówiono)',
  capacity: 'moce produkcyjne',
  cash: 'brak gotówki',
  margin: 'produkcja nieopłacalna',
};
const limitText = (r: FirmReport) => LIMITS[r.limiting] ?? `brak dostaw: ${sectorName(r.limiting as never).toLowerCase()}`;

function Explanation({ now, before }: { now: FirmReport; before: FirmReport }) {
  const volume = Math.round(((now.sold - before.sold) * before.salePrice) / 1_000_000);
  const price = now.revenue - before.revenue - volume;
  const costs = now.inputCost + now.wages + now.waste + now.fixedCosts - (before.inputCost + before.wages + before.waste + before.fixedCosts);
  const total = now.ebitda - before.ebitda;
  if (Math.abs(total) < 10_000) return <p className="muted">Zysk operacyjny prawie bez zmian wobec poprzedniego tygodnia.</p>;
  return (
    <ul className="plain why">
      <li><b>Zysk operacyjny: {signedMoney(total)}</b> wobec tygodnia {before.turn}.</li>
      <li>Wolumen sprzedaży ({units(before.sold)} → {units(now.sold)}): {signedMoney(volume)}</li>
      <li>Cena sprzedaży ({money(before.salePrice)} → {money(now.salePrice)}): {signedMoney(price)}</li>
      <li>Koszty (surowce, płace, straty, stałe): {signedMoney(-costs)}</li>
      <li>Produkcję ograniczały w tym tygodniu: {limitText(now)}.</li>
    </ul>
  );
}

function Management({ firmId }: { firmId: string }) {
  const { game, pending, queue } = useUi();
  const firm = game.firms[firmId];
  const queued = pending.find((o) => o.firmId === firmId && o.type === 'policy') as Extract<Order, { type: 'policy' }> | undefined;
  const [dividend, setDividend] = useState<DividendPolicy>(queued?.dividend ?? firm.policy.dividend);
  const [limit, setLimit] = useState<OutputLimit>(queued?.outputLimitPct ?? firm.policy.outputLimitPct);
  const [done, setDone] = useState(false);
  const order: Order = { type: 'policy', firmId, dividend, outputLimitPct: limit };
  const check = checkOrders(game, 'player', withOrder(pending, order));

  return (
    <div className="management" data-testid="management">
      <label>
        Dywidendy
        <select value={dividend} onChange={(e) => { setDividend(e.target.value as DividendPolicy); setDone(false); }} data-testid="dividend-select">
          {Object.entries(DIVIDEND_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label>
        Limit produkcji
        <select value={limit} onChange={(e) => { setLimit(Number(e.target.value) as OutputLimit); setDone(false); }} data-testid="limit-select">
          {OUTPUT_LIMITS.map((v) => <option key={v} value={v}>{v}% mocy</option>)}
        </select>
      </label>
      <p className="muted">
        Dywidenda trafia do wszystkich udziałowców proporcjonalnie — także do rywali i funduszu. Spółka zawsze
        zatrzymuje rezerwę {money(cashReserve(firmId, game.prices))}. Ograniczenie produkcji może podnieść cenę towaru,
        ale zmniejsza sprzedaż i uderza w odbiorców.
      </p>
      {!check.ok && <ul className="errors">{check.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      <button type="button" className="primary" disabled={!check.ok} onClick={() => setDone(queue(order).length === 0)} data-testid="queue-policy">
        Dodaj decyzję zarządu (1 działanie)
      </button>
      {done && <p className="ok" role="status">Dodano do zleceń.</p>}
    </div>
  );
}

export function Company() {
  const { game, selectedFirm: id, openFirm, open } = useUi();
  const config = firmConfig(id);
  const firm = game.firms[id];
  const quote = game.valuationHistory[game.valuationHistory.length - 1][id];
  const previous = game.valuationHistory.at(-2)?.[id].price ?? quote.price;
  const cash = game.accounts[id];
  const last = firm.reports.at(-1);
  const before = firm.reports.at(-2);
  const week = last?.turn;
  const flows = game.ledger.filter((t) => t.reason === 'goods' && t.turn === week && (t.from === id || t.to === id));
  const buys = flows.filter((t) => t.from === id);
  const sells = flows.filter((t) => t.to === id);
  const mine = holding(game, id, 'player');
  const owners = Object.entries(game.shares[id]).sort(([, a], [, b]) => b - a);
  const outage = last && last.capacity < Math.floor((config.capacity * 1_000_000 * firm.policy.outputLimitPct) / 100) - 1;
  const recipe = Object.entries(BALANCE.sectors[config.sector].recipe) as [keyof typeof BALANCE.sectors, number][];
  const dependents = SECTOR_IDS.filter((s) => config.sector in BALANCE.sectors[s].recipe);
  const need = BALANCE.market.controlThreshold - mine;
  const available = holding(game, id, 'marketFund');

  return (
    <div className="screen">
      <div className="firm-picker">
        <button type="button" onClick={() => open('market')}>← Rynek</button>
        <select value={id} onChange={(e) => openFirm(e.target.value)} aria-label="Wybierz spółkę">
          {BALANCE.firms.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
      </div>
      <Panel title={config.name} aside={<SectorTag sector={config.sector} />} testId="company">
        <div className="stats">
          <Stat label="Kurs udziału" value={<>{money(quote.price)} <Delta value={previous ? quote.price / previous - 1 : 0} /></>} />
          <Stat label="Gotówka spółki" value={money(cash)} />
          <Stat label="Średni zysk oper. / tydz." value={money(quote.normalizedEbitda)} hint="Średnia z ostatnich 4 tygodni" />
          <Stat label="Zarząd" value={firm.controller ? investorName(firm.controller) : 'Autonomiczny'} />
          <Stat label="Produkcja" value={last ? `${units(last.output)} / ${units(last.capacity)} jedn.` : `moce ${config.capacity} jedn.`} />
          <Stat label="Ogranicza ją" value={last ? limitText(last) : '—'} />
        </div>
        {outage && <p className="alert alert-fact">W tygodniu {week} moce były niższe od normalnych: {units(last.capacity)} z {config.capacity} jednostek.</p>}
        {firm.arrears > 0 && <p className="alert alert-warning">Spółka zalega z kosztami stałymi: {money(firm.arrears)}. Ryzyko utraty płynności.</p>}
      </Panel>

      <div className="columns">
        <Panel title="Udziały i właściciele">
          <div className="ownership" role="img" aria-label={owners.map(([o, n]) => `${investorName(o)} ${n}`).join(', ')}>
            {owners.map(([owner, n]) => (
              <span key={owner} className={`owner owner-${owner}`} style={{ flexGrow: n }} title={`${investorName(owner)}: ${n}`} />
            ))}
          </div>
          <ul className="plain owners">
            {owners.map(([owner, n]) => <li key={owner}><i className={`swatch owner-${owner}`} />{investorName(owner)} <b className="num">{n}</b></li>)}
          </ul>
          {firm.controller === 'player' ? (
            <>
              <h3>Zarządzasz tą spółką</h3>
              <Management key={`${id}-${game.turn}`} firmId={id} />
            </>
          ) : (
            <p className="muted">
              Kontrolę daje {BALANCE.market.controlThreshold} udziałów (od następnego tygodnia).
              {need > 0 && need <= available ? ` Brakuje Ci ${need} — kupione jednym zleceniem kosztowałyby dziś ${money(buyCost(quote.price, need))}; w kilku tygodniach narzut będzie mniejszy.` : ''}
              {need > available ? ` Fundusz ma już tylko ${available} udziałów.` : ''}
            </p>
          )}
        </Panel>
        <Panel title="Handel udziałami">
          <TradeBox key={`${id}-${game.turn}`} firmId={id} />
        </Panel>
      </div>

      <Panel title="Kurs udziału">
        <LineChart
          title="Wycena fundamentalna po każdym tygodniu"
          labels={game.valuationHistory.map((_, i) => (i === 0 ? 'start' : `t${i}`))}
          format={money}
          height={180}
          series={[{ id, name: config.name, color: SECTOR_COLORS[config.sector], values: game.valuationHistory.map((v) => v[id].price) }]}
        />
      </Panel>

      <div className="columns">
        <Panel title="Skąd ta wycena">
          <dl className="sheet">
            <dt>16 × średni zysk operacyjny</dt><dd>{money(16 * Math.max(0, quote.normalizedEbitda))}</dd>
            <dt>Próg majątkowy (55% majątku produkcyjnego)</dt><dd>{money(Math.round(0.55 * firm.ppe))}</dd>
            <dt className="strong">Wartość działalności (wyższa z dwóch)</dt><dd className="strong">{money(quote.enterpriseValue)}</dd>
            <dt>+ gotówka</dt><dd>{money(cash)}</dd>
            <dt>+ 70% zapasów</dt><dd>{money(Math.round(0.7 * inventoryValue(firm.inventory)))}</dd>
            <dt>− zaległości</dt><dd>{money(firm.arrears)}</dd>
            <dt className="strong">Wartość dla udziałowców</dt><dd className="strong">{money(quote.equity)}</dd>
            <dt>÷ 100 udziałów</dt><dd>{money(quote.price)}</dd>
          </dl>
        </Panel>
        <Panel title="Bilans księgowy">
          <dl className="sheet">
            <dt>Gotówka</dt><dd>{money(cash)}</dd>
            <dt>Zapasy (po koszcie)</dt><dd>{money(inventoryValue(firm.inventory))}</dd>
            {SECTOR_IDS.filter((s) => firm.inventory[s]).map((s) => (
              <div key={s} className="sub"><dt>w tym {sectorName(s).toLowerCase()}: {units(firm.inventory[s]!.qty)} jedn.</dt><dd>{money(firm.inventory[s]!.cost)}</dd></div>
            ))}
            <dt>Majątek produkcyjny</dt><dd>{money(firm.ppe)}</dd>
            <dt>Zobowiązania (zaległości)</dt><dd>{money(firm.arrears)}</dd>
            <dt className="strong">Kapitał własny księgowy</dt><dd className="strong">{money(bookEquity(firm, cash))}</dd>
          </dl>
        </Panel>
      </div>

      <Panel title="Wyniki tygodniowe">
        {!last ? (
          <p className="muted">Pierwszy raport pojawi się po zakończeniu tygodnia 1. Wycena startowa zakłada normalny tydzień przy cenach bazowych.</p>
        ) : (
          <>
            {before && <Explanation now={last} before={before} />}
            <div className="scroll">
              <table>
                <thead>
                  <tr><th>Pozycja</th>{firm.reports.slice(-6).map((r) => <th key={r.turn}>t{r.turn}</th>)}</tr>
                </thead>
                <tbody>
                  {([
                    ['Przychody', 'revenue'], ['Surowce i usługi', 'inputCost'], ['Płace', 'wages'], ['Straty (niewykorzystane)', 'waste'],
                    ['Koszty stałe', 'fixedCosts'], ['Zysk operacyjny (EBITDA)', 'ebitda'], ['Amortyzacja', 'depreciation'],
                    ['Wynik netto', 'netIncome'], ['Dywidendy', 'dividends'], ['Gotówka na koniec', 'cash'],
                  ] as const).map(([label, key]) => (
                    <tr key={key} className={key === 'ebitda' || key === 'netIncome' ? 'strong' : ''}>
                      <td>{label}</td>
                      {firm.reports.slice(-6).map((r) => <td key={r.turn} className="num">{compact(r[key])}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Panel>

      <div className="columns">
        <Panel title={week ? `Dostawcy (tydzień ${week})` : 'Potrzebne dostawy'}>
          {recipe.length === 0 ? (
            <p className="muted">Nie kupuje surowców — potrzebuje tylko pracy i infrastruktury.</p>
          ) : (
            <>
              <p className="muted">Na jednostkę produkcji: {recipe.map(([s, m]) => `${m / 1000} × ${BALANCE.sectors[s].name.toLowerCase()}`).join(', ')}.</p>
              <ul className="plain">
                {buys.map((t) => <li key={t.id}><FirmLink firmId={t.to} /> — {units(t.qty!)} jedn. za {money(t.amount)}</li>)}
                {week && recipe.map(([s]) => {
                  const order = last.orders[s as never] ?? 0;
                  const got = last.received[s as never] ?? 0;
                  return order > got + 1000 ? <li key={s} className="down">⚠ {BALANCE.sectors[s].name}: zamówiono {units(order)}, dostarczono {units(got)}</li> : null;
                })}
              </ul>
            </>
          )}
        </Panel>
        <Panel title={week ? `Odbiorcy (tydzień ${week})` : 'Odbiorcy'}>
          <ul className="plain">
            {sells.map((t) => (
              <li key={t.id}>
                {BALANCE.firms.some((f) => f.id === t.from) ? <FirmLink firmId={t.from} /> : t.from === 'households' ? 'Gospodarstwa domowe' : 'Rynek zewnętrzny'} — {units(t.qty!)} jedn. za {money(t.amount)}
              </li>
            ))}
          </ul>
          {dependents.length > 0 && (
            <p className="muted">
              Zależą od tego sektora: {BALANCE.firms.filter((f) => dependents.includes(f.sector)).map((f) => firmName(f.id)).join(', ')}.
              {' '}<button type="button" className="link" onClick={() => open('map')}>Zobacz na mapie</button>
            </p>
          )}
          {dependents.length === 0 && <p className="muted">To koniec łańcucha dostaw: kupują tylko odbiorcy końcowi.</p>}
        </Panel>
      </div>
    </div>
  );
}
