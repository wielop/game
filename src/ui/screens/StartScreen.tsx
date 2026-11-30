import { useState } from 'react';
import { scenarioConfig, CAREER_SCENARIO } from '../../engine/config/scenarios';
import { worldOf } from '../../engine/config/world';
import { balanceOf, getBalance, DEFAULT_BALANCE_VERSION } from '../../engine/config/versions';
import { freeSlot, isOldCareer, type GameApi } from '../useGame';

export const randomSeed = (): string => Math.random().toString(36).slice(2, 8).toUpperCase();

export function StartScreen({ api }: { api: GameApi }) {
  const [seed, setSeed] = useState(randomSeed);
  const [confirm, setConfirm] = useState(false);
  const scenario = scenarioConfig(CAREER_SCENARIO);
  const world = worldOf(getBalance(DEFAULT_BALANCE_VERSION));
  const save = api.saved.data;
  const old = save && isOldCareer(save);
  const movable = save ? freeSlot(save, api.kept) !== undefined : false;
  const size = (data: NonNullable<typeof save>) => `${worldOf(balanceOf(data.state)).firms.length} spółek`;

  return (
    <main className="start">
      <div className="start-card">
        <p className="eyebrow">Turowa gra ekonomiczno-strategiczna</p>
        <h1>Capital Wars</h1>
        <p className="lead">
          Masz 250 000 $. {world.investors.length - 1} rywali zaczyna z tym samym. Buduj majątek tak długo, jak chcesz —
          kariera nie ma limitu czasu, a ranking pokazuje majątek netto każdego z was.
        </p>
        <div className="scenario">
          <h2>Scenariusz: {scenario.name}</h2>
          <ul>
            <li>{world.firms.length} spółek w {world.sectors.length} sektorach połączonych łańcuchem dostaw</li>
            <li>Małe zakłady do przejęcia na start i giganci, na których trzeba urosnąć</li>
            <li>Zakładaj nowe spółki, ogłaszaj wezwania i przejmuj konkurentów</li>
            <li>Spółki konkurują cenami o klientów; ustalasz politykę i dostawców swoich firm</li>
            <li>Inwestycje zamawiają prawdziwe dostawy u krajowych producentów</li>
            <li>Kontrakty dostaw: negocjuj ceny, przedpłaty i rezerwacje mocy</li>
            <li>Koniunktura, awarie, popyt zależny od płac i import</li>
          </ul>
        </div>
        {api.loading && <p className="muted" role="status">Wczytywanie zapisów…</p>}
        {save && (
          <button type="button" className={old ? 'big' : 'primary big'} onClick={() => void api.resume()} data-testid="continue">
            Kontynuuj — {save.state.status === 'finished' ? 'zakończona rozgrywka' : `tydzień ${save.state.turn}${save.state.turns ? ` z ${save.state.turns}` : ''}`} (seed {save.state.seed}, {size(save)}{old ? ', dawne zasady' : ''})
          </button>
        )}
        {old && (
          <p className="alert alert-warning" data-testid="old-save-note">
            Zapisana kariera powstała w starszej wersji i gra się dalej na swoich zasadach (<b>{size(save)}</b>). Nowości są w
            nowej karierze{movable ? ' — stary zapis zostanie zachowany osobno' : ''}.
          </p>
        )}
        {api.kept.map(({ key, data }) => (
          <button type="button" key={key} onClick={() => void api.resume(key)} data-testid="continue-kept">
            Zachowana stara kariera — tydzień {data.state.turn} (seed {data.state.seed}, {size(data)})
          </button>
        ))}
        {api.saved.restored && <p className="alert alert-warning" role="alert">Ostatni zapis był uszkodzony — dostępny jest poprzedni poprawny stan.</p>}
        {api.saved.error && <p className="errors" role="alert">{api.saved.error} Rozpocznij nową karierę — zastąpi ten zapis.</p>}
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
          <button type="submit" className={!save || old ? 'primary' : ''} disabled={api.loading} data-testid="new-game">
            {confirm ? 'Tak, nadpisz zapis' : 'Nowa kariera'}
          </button>
        </form>
        {confirm && <p className="muted" role="status">Nowa kariera zastąpi zapisaną rozgrywkę. Kliknij ponownie, aby potwierdzić.</p>}
        <p className="muted">Ten sam seed i te same decyzje dają identyczny przebieg. Gra zapisuje się automatycznie w tej przeglądarce.</p>
      </div>
    </main>
  );
}
