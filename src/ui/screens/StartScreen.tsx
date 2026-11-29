import { useState } from 'react';
import { CAREER_SCENARIO, scenarioConfig } from '../../engine/config/scenarios';
import { getBalance } from '../../engine/config/versions';
import { freeSlot, type GameApi } from '../useGame';

export const randomSeed = (): string => Math.random().toString(36).slice(2, 8).toUpperCase();

export function StartScreen({ api }: { api: GameApi }) {
  const [seed, setSeed] = useState(randomSeed);
  const [confirm, setConfirm] = useState(false);
  const scenario = scenarioConfig(CAREER_SCENARIO);
  const save = api.saved.data;
  const old = save && !getBalance(save.state.balanceVersion).corp;
  const movable = save ? freeSlot(save) !== undefined : false;

  return (
    <main className="start">
      <div className="start-card">
        <p className="eyebrow">Turowa gra ekonomiczno-strategiczna</p>
        <h1>Capital Wars</h1>
        <p className="lead">
          Masz 250 000 $. Trzech rywali zaczyna z tym samym. Buduj majątek tak długo, jak chcesz — kariera nie ma
          limitu czasu, a ranking pokazuje, kto może dziś spieniężyć najwięcej.
        </p>
        <div className="scenario">
          <h2>Scenariusz: {scenario.name}</h2>
          <ul>
            <li>12 spółek w sześciu sektorach połączonych łańcuchem dostaw</li>
            <li>Rywale: monopolista, analityczka makro i łowca okazji</li>
            <li>Koniunktura, awarie i wahania popytu przez całą karierę</li>
            <li>Czytaj sygnały — nie każdy się sprawdza i nie każde zdarzenie ma ostrzeżenie</li>
          </ul>
        </div>
        {save && (
          <button type="button" className={old ? 'big' : 'primary big'} onClick={() => api.resume()} data-testid="continue">
            Kontynuuj — {save.state.status === 'finished' ? 'zakończona rozgrywka' : `tydzień ${save.state.turn}${save.state.turns ? ` z ${save.state.turns}` : ''}`} (seed {save.state.seed}{old ? ', dawne zasady' : ''})
          </button>
        )}
        {old && (
          <p className="alert alert-warning" data-testid="old-save-note">
            Zapisana kariera powstała w starszej wersji: gra się dalej bez zmian, ale{' '}
            <b>
              {save.state.market ? 'bez inwestycji' : save.state.world ? 'bez rynku kapitałowego i inwestycji' : 'bez żywej gospodarki, rynku i inwestycji'}
            </b>. Nowości
            są w nowej karierze{movable ? ' — stary zapis zostanie zachowany osobno' : ''}.
          </p>
        )}
        {api.kept.map(({ key, data }) => (
          <button type="button" key={key} onClick={() => api.resume(key)} data-testid="continue-kept">
            Zachowana stara kariera — tydzień {data.state.turn} (seed {data.state.seed}, dawne zasady)
          </button>
        ))}
        {api.saved.error && <p className="errors" role="alert">{api.saved.error} Rozpocznij nową grę — stary zapis zostanie nadpisany.</p>}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            // An old career is moved aside, so nothing is lost and nothing to confirm.
            if (save && !movable && !confirm) setConfirm(true);
            else api.start(seed.trim() || randomSeed());
          }}
        >
          <label>
            Numer kariery (seed)
            <input value={seed} onChange={(e) => setSeed(e.target.value)} maxLength={24} data-testid="seed" />
          </label>
          <button type="button" onClick={() => setSeed(randomSeed())}>Losuj</button>
          <button type="submit" className={!save || old ? 'primary' : ''} data-testid="new-game">
            {confirm ? 'Tak, nadpisz zapis' : 'Nowa kariera'}
          </button>
        </form>
        {confirm && <p className="muted" role="status">Nowa kariera zastąpi zapisaną rozgrywkę. Kliknij ponownie, aby potwierdzić.</p>}
        <p className="muted">Ten sam seed i te same decyzje dają identyczny przebieg. Gra zapisuje się automatycznie w tej przeglądarce.</p>
      </div>
    </main>
  );
}
