import { controlNeeded, sharesOf } from '../../engine/shares';
import { firmConfig } from '../../engine/config/world';
import { capacityFactor, FULL_CONDITION, restoreCost } from '../../engine/maintenance';
import { profile } from '../../engine/corp/profile';
import { chanceWithin, failureHazard, hazardInputs } from '../../engine/domino/hazard';
import { buyCost, holding } from '../../engine/exchange';
import { inventoryValue, bookEquity } from '../../engine/companies';
import { type FirmReport } from '../../engine/types';
import { LineChart } from '../components/Charts';
import { FirmDemand } from '../components/Orders';
import { MarketPosition } from '../components/MarketPosition';
import { Delta, FirmLink, Panel, SectorTag, Stat } from '../components/common';
import { Investments } from '../components/Investments';
import { Management } from '../components/Management';
import { MarketDesk, OfferInbox } from '../components/MarketDesk';
import { TradeBox } from '../components/TradeBox';
import { CompanyContracts } from '../components/ContractViews';
import { useUi } from '../context';
import { capacityUnits, compact, firmName, investorName, money, percent, SECTOR_COLORS, sectorName, signedMoney, units } from '../format';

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
  const spent = (r: FirmReport) => r.inputCost + r.wages + r.waste + r.fixedCosts + r.storageCost + r.maintenance;
  const costs = spent(now) - spent(before);
  const total = now.ebitda - before.ebitda;
  if (Math.abs(total) < 10_000) return <p className="muted">Zysk operacyjny prawie bez zmian wobec poprzedniego tygodnia.</p>;
  return (
    <ul className="plain why">
      <li><b>Zysk operacyjny: {signedMoney(total)}</b> wobec tygodnia {before.turn}.</li>
      <li>Wolumen sprzedaży ({units(before.sold)} → {units(now.sold)}): {signedMoney(volume)}</li>
      <li>Cena sprzedaży ({money(before.salePrice)} → {money(now.salePrice)}): {signedMoney(price)}</li>
      <li>Koszty (surowce, płace, straty, stałe, utrzymanie): {signedMoney(-costs)}</li>
      <li>Produkcję ograniczały w tym tygodniu: {limitText(now)}.</li>
    </ul>
  );
}

/** Failure risk estimated from public facts: condition, use, upkeep and history. */
function TechnicalRisk({ firmId }: { firmId: string }) {
  const { game, rules } = useUi();
  const firm = game.firms[firmId];
  const inputs = hazardInputs(rules, firm, game.turn - 1);
  const chance = chanceWithin(failureHazard(rules, firm, game.turn - 1), 12);
  const last = (firm.failures ?? []).at(-1);
  const level = chance < 0.07 ? 'niskie' : chance < 0.15 ? 'umiarkowane' : 'wysokie';
  return (
    <p className="muted" data-testid="risk">
      Szacowane ryzyko nowej awarii w ciągu 12 tygodni: <b className={level === 'wysokie' ? 'down' : ''}>{percent(chance)} ({level})</b>.
      {' '}Konserwacja z ostatnich 12 tygodni: {percent(Math.min(inputs.upkeepRatio, 3))} zużycia.
      {' '}{last ? `Ostatnia awaria: tydzień ${last}; w ciągu roku: ${inputs.recentFailures}.` : 'Brak awarii w zapisanej historii.'}
      {' '}To oszacowanie — dobrze utrzymany zakład też może zawieść.
    </p>
  );
}

export function Company() {
  const { game, rules, selectedFirm: id, openFirm, open, world } = useUi();
  const firm = game.firms[id];
  const identity = firmConfig(id);
  const plant = profile(rules, firm);
  const config = { ...identity, capacity: plant.units };
  const quote = game.valuationHistory[game.valuationHistory.length - 1][id];
  const previous = game.valuationHistory.at(-2)?.[id]?.price ?? quote.price;
  const cash = game.accounts[id];
  const last = firm.reports.at(-1);
  const before = firm.reports.at(-2);
  const week = last?.turn;
  const flows = game.ledger.filter((t) => t.reason === 'goods' && t.turn === week && (t.from === id || t.to === id));
  const buys = flows.filter((t) => t.from === id);
  const sells = flows.filter((t) => t.to === id);
  const mine = holding(game, id, 'player');
  const owners = Object.entries(game.shares[id]).sort(([, a], [, b]) => b - a);
  const usable = (capacityFactor(rules, firm.condition) / FULL_CONDITION) * (firm.policy.outputLimitPct / 100);
  const outage = last && last.capacity < config.capacity * 1_000_000 * usable * 0.97;
  const worn = capacityFactor(rules, firm.condition) < FULL_CONDITION;
  const recipe = Object.entries(plant.recipe) as [keyof typeof rules.sectors, number][];
  const dependents = world.sectorIds.filter((s) => config.sector in rules.sectors[s].recipe);
  const need = controlNeeded(rules, firm) - mine;
  const available = holding(game, id, 'marketFund');

  return (
    <div className="screen">
      <div className="firm-picker">
        <button type="button" onClick={() => open('market')}>← Rynek</button>
        <select value={id} onChange={(e) => openFirm(e.target.value)} aria-label="Wybierz spółkę">
          {world.sectorIds.map((s) => (
            <optgroup key={s} label={sectorName(s)}>
              {world.firms.filter((f) => f.sector === s).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </optgroup>
          ))}
        </select>
      </div>
      <Panel title={config.name} aside={<SectorTag sector={config.sector} />} testId="company">
        <div className="stats">
          <Stat label={game.market ? 'Wycena udziału' : 'Kurs udziału'} value={<>{money(quote.price)} <Delta value={previous ? quote.price / previous - 1 : 0} /></>} />
          <Stat label="Gotówka spółki" value={money(cash)} />
          {rules.finance && <Stat label="Dług spółki" value={money(firm.debt ?? 0)} hint="Kredyty i niezapłacone odsetki; odjęte w wycenie" />}
          <Stat label={game.market ? 'Trwały zysk oper. / tydz.' : 'Średni zysk oper. / tydz.'} value={money(quote.normalizedEbitda)} hint={game.market ? 'Szacunek: długa średnia bez skrajności i tygodni awarii, ostatnie tygodnie i koniunktura' : 'Średnia z ostatnich 4 tygodni'} />
          <Stat label="Zarząd" value={firm.controller ? investorName(firm.controller) : 'Autonomiczny'} />
          <Stat label="Produkcja" value={last ? `${units(last.output)} / ${units(last.capacity)} jedn.` : `moce ${capacityUnits(config.capacity)} jedn.`} />
          <Stat label="Ogranicza ją" value={last ? limitText(last) : '—'} />
          {rules.maintenance.enabled && (
            <Stat label="Stan techniczny" testId="condition" value={percent(firm.condition / FULL_CONDITION, 1)} hint={`Poniżej ${percent(rules.maintenance.fullPerformance)} spadają moce`} />
          )}
        </div>
        {outage && <p className="alert alert-fact">W tygodniu {week} moce były niższe od normalnych: {units(last.capacity)} z {capacityUnits(config.capacity)} jednostek.</p>}
        {worn && <p className="alert alert-warning">Zużyta infrastruktura obniża dostępne moce do {percent(capacityFactor(rules, firm.condition) / FULL_CONDITION)}.</p>}
        {(firm.repairDue ?? 0) > 0 && (
          <p className="alert alert-fact">
            Trwa spłata naprawy po awarii: pozostało {money(firm.repairDue!)}. Do tego czasu spółka nie wypłaca dywidend.
          </p>
        )}
        {game.world && <TechnicalRisk firmId={id} />}
        {firm.arrears > 0 && <p className="alert alert-warning">Spółka zalega z płatnościami: {money(firm.arrears)}. Ryzyko utraty płynności.</p>}
      </Panel>

      {rules.corp && (
        <Panel title="Infrastruktura i inwestycje" testId="infrastructure">
          <p className="muted">
            Moce nominalne <b>{capacityUnits(plant.units)}</b> jedn. (bazowe {capacityUnits(plant.baseUnits)}) · płaca na jednostkę {money(plant.wage)} · koszty
            stałe {money(plant.fixedCost)} / tydz. · wartość infrastruktury {money(plant.replacement)} · automatyzacja{' '}
            {firm.corp!.automation}, efektywność {firm.corp!.efficiency}, magazyn {plant.storageWeeks} tyg. · łącznie zainwestowano {money(firm.corp!.capex)}.
          </p>
          <Investments key={id} firmId={id} />
        </Panel>
      )}

      {rules.competition && <MarketPosition firmId={id} />}
      {rules.investment && <FirmDemand firmId={id} />}
      <CompanyContracts firmId={id} />

      <Panel title={`Branża: ${sectorName(config.sector)}`} testId="peers">
        <div className="scroll">
          <table>
            <thead><tr><th>Spółka</th><th>Charakter</th><th>Moce</th><th>Płaca / jedn.</th><th>Stan</th><th>Wycena całości</th><th>Rentowność</th><th>Kontrola</th></tr></thead>
            <tbody>
              {world.firms.filter((f) => f.sector === config.sector).map((f) => {
                const peer = game.firms[f.id];
                const peerPlant = profile(rules, peer);
                const v = game.valuationHistory.at(-1)![f.id];
                return (
                  <tr key={f.id} className={f.id === id ? 'me' : ''}>
                    <td>{f.id === id ? <b>{f.name}</b> : <FirmLink firmId={f.id} />}</td>
                    <td className="muted">{f.profile ?? '—'}</td>
                    <td className="num">{capacityUnits(peerPlant.units)}</td>
                    <td className="num">{money(peerPlant.wage)}</td>
                    <td className="num">{percent(peer.condition / FULL_CONDITION)}</td>
                    <td className="num">{compact(v.equity)}</td>
                    <td className="num">{v.equity > 0 ? percent(v.normalizedEbitda / v.equity, 1) : '—'}</td>
                    <td>{peer.controller ? investorName(peer.controller) : <span className="muted">rozproszona</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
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
              Kontrolę daje {controlNeeded(rules, firm)} z {sharesOf(rules, firm)} udziałów (od następnego tygodnia).
              {game.market ? ` Brakuje Ci ${Math.max(0, need)}; udziały kupisz na aukcji albo w ofercie pakietowej od innego inwestora.` : ''}
              {!game.market && need > 0 && need <= available ? ` Brakuje Ci ${need} — kupione jednym zleceniem kosztowałyby dziś ${money(buyCost(rules.market, quote.price, need))}; w kilku tygodniach narzut będzie mniejszy.` : ''}
              {!game.market && need > available ? ` Fundusz ma już tylko ${available} udziałów.` : ''}
            </p>
          )}
        </Panel>
        {game.market ? (
          <Panel title="Oferty do Ciebie">
            <OfferInbox firmId={id} />
          </Panel>
        ) : (
          <Panel title="Handel udziałami">
            <TradeBox key={`${id}-${game.turn}`} firmId={id} />
          </Panel>
        )}
      </div>
      {game.market && (
        <Panel title="Handel udziałami" testId="desk">
          <MarketDesk firmId={id} />
        </Panel>
      )}

      <Panel title={game.market ? 'Wycena udziału' : 'Kurs udziału'}>
        <LineChart
          title="Wycena fundamentalna po każdym tygodniu"
          labels={game.valuationHistory.flatMap((v, i) => (v[id] ? [game.historyStart + i === 0 ? 'start' : `t${game.historyStart + i}`] : []))}
          format={money}
          height={180}
          series={[{ id, name: config.name, color: SECTOR_COLORS[config.sector], values: game.valuationHistory.flatMap((v) => (v[id] ? [v[id].price] : [])) }]}
        />
      </Panel>

      <div className="columns">
        <Panel title="Skąd ta wycena">
          <dl className="sheet">
            <dt title={rules.maintenance.enabled ? 'Zysk po koszcie konserwacji potrzebnej do utrzymania stanu — niezależnie od tego, ile faktycznie wydano.' : undefined}>
              {rules.valuation.ebitdaMultiple} × {game.market ? 'trwały' : 'średni'} zysk operacyjny{rules.maintenance.enabled ? ' po wymaganej konserwacji' : ''}{game.market ? ', minus zyski tracone w trwającej awarii' : ''}
            </dt><dd>{money(quote.earningsValue)}</dd>
            <dt>Próg majątkowy ({percent(rules.valuation.ppeFloor)} {rules.valuation.floorBasis === 'book' ? 'majątku produkcyjnego' : 'wartości odtworzeniowej'})</dt><dd>{money(quote.floorValue)}</dd>
            <dt className="strong">Wartość działalności (wyższa z dwóch)</dt><dd className="strong">{money(quote.enterpriseValue)}</dd>
            <dt>+ gotówka</dt><dd>{money(quote.cash)}</dd>
            <dt>+ {percent(rules.valuation.inventoryHaircut)} zapasów</dt><dd>{money(quote.inventoryValue)}</dd>
            <dt>− zaległości płatnicze</dt><dd>{money(quote.arrears)}</dd>
            {rules.maintenance.enabled && <><dt>− koszt naprawy zużycia</dt><dd>{money(quote.backlog)}</dd></>}
            <dt className="strong">Wartość dla udziałowców</dt><dd className="strong">{money(quote.equity)}</dd>
            <dt>÷ 100 udziałów</dt><dd>{money(quote.price)}</dd>
          </dl>
        </Panel>
        <Panel title="Bilans księgowy">
          <dl className="sheet">
            <dt>Gotówka</dt><dd>{money(cash)}</dd>
            <dt>Zapasy (po koszcie)</dt><dd>{money(inventoryValue(firm.inventory))}</dd>
            {world.sectorIds.filter((s) => firm.inventory[s]).map((s) => (
              <div key={s} className="sub"><dt>w tym {sectorName(s).toLowerCase()}: {units(firm.inventory[s]!.qty)} jedn.</dt><dd>{money(firm.inventory[s]!.cost)}</dd></div>
            ))}
            <dt>Majątek produkcyjny</dt><dd>{money(firm.ppe)}</dd>
            {firm.corp && <><dt>Inwestycje w budowie</dt><dd>{money(firm.corp.inProgress)}</dd></>}
            <dt>Zobowiązania (zaległości)</dt><dd>{money(firm.arrears)}</dd>
            {rules.contracts && <><dt>Przedpłaty i należności z kontraktów</dt><dd>{money(firm.advances ?? 0)}</dd><dt>Zobowiązania z kontraktów</dt><dd>{money(firm.owed ?? 0)}</dd></>}
            <dt className="strong">Kapitał własny księgowy</dt><dd className="strong">{money(bookEquity(firm, cash))}</dd>
            {rules.maintenance.enabled && (
              <><dt>Naprawa do stanu 100% kosztowałaby</dt><dd>{money(restoreCost(rules, firm, FULL_CONDITION - firm.condition))}</dd></>
            )}
          </dl>
          <p className="muted">Amortyzacja jest wyłącznie księgowa: obniża majątek w bilansie, ale nie jest płatnością.</p>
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
                    ['Koszty stałe', 'fixedCosts'],
                    ...(rules.stock.makeToStock ? [['Magazynowanie', 'storageCost'] as const] : []),
                    ...(rules.maintenance.enabled ? [['Konserwacja', 'maintenance'] as const] : []),
                    ...(firm.reports.some((r) => r.repairs) ? [['Naprawy po awarii', 'repairs'] as const] : []),
                    ...(firm.reports.some((r) => r.capex) ? [['Nakłady inwestycyjne (nie koszt)', 'capex'] as const] : []),
                    ...(firm.reports.some((r) => r.impairment) ? [['Spisane nakłady', 'impairment'] as const] : []),
                    ...(firm.reports.some((r) => r.levy > 0) ? [['Danina od bezczynnej gotówki', 'levy'] as const] : []),
                    ['Zysk operacyjny (EBITDA)', 'ebitda'], ['Amortyzacja (księgowa)', 'depreciation'],
                    ['Wynik netto', 'netIncome'], ['Dywidendy', 'dividends'], ['Gotówka na koniec', 'cash'],
                  ] as const).map(([label, key]) => (
                    <tr key={key} className={key === 'ebitda' || key === 'netIncome' ? 'strong' : ''}>
                      <td>{label}</td>
                      {firm.reports.slice(-6).map((r) => <td key={r.turn} className="num">{compact(r[key] ?? 0)}</td>)}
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
              <p className="muted">Na jednostkę produkcji: {recipe.map(([s, m]) => `${m / 1000} × ${sectorName(s).toLowerCase()}`).join(', ')}.</p>
              <ul className="plain">
                {buys.map((t) => <li key={t.id}><FirmLink firmId={t.to} /> — {units(t.qty!)} jedn. za {money(t.amount)}</li>)}
                {week && recipe.map(([s]) => {
                  const order = last.orders[s as never] ?? 0;
                  const got = last.received[s as never] ?? 0;
                  return order > got + 1000 ? <li key={s} className="down">⚠ {sectorName(s)}: zamówiono {units(order)}, dostarczono {units(got)}</li> : null;
                })}
              </ul>
            </>
          )}
        </Panel>
        <Panel title={week ? `Odbiorcy (tydzień ${week})` : 'Odbiorcy'}>
          <ul className="plain">
            {sells.map((t) => (
              <li key={t.id}>
                {world.firms.some((f) => f.id === t.from) ? <FirmLink firmId={t.from} /> : t.from === 'households' ? 'Gospodarstwa domowe' : 'Rynek zewnętrzny'} — {units(t.qty!)} jedn. za {money(t.amount)}
              </li>
            ))}
          </ul>
          {dependents.length > 0 && (
            <p className="muted">
              Zależą od tego sektora: {world.firms.filter((f) => dependents.includes(f.sector)).map((f) => firmName(f.id)).join(', ')}.
              {' '}<button type="button" className="link" onClick={() => open('map')}>Zobacz na mapie</button>
            </p>
          )}
          {dependents.length === 0 && <p className="muted">To koniec łańcucha dostaw: kupują tylko odbiorcy końcowi.</p>}
        </Panel>
      </div>
    </div>
  );
}
