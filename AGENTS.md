# CAPITAL WARS — zasady dalszego rozwoju

Nadrzędny dokument: `CODEX_SPEC.md`. **Gra jest karierą bez limitu czasu** (decyzja właściciela) — nie dodawaj
trybów o ustalonej długości. `createGame({ turns: liczba })` istnieje tylko dla referencji, zgodności i laboratorium.
Stan: M0, M1, BAL-01, DOM-01, MKT-01, CORP-01, WORLD-01, ECO-13A, CORP-02, WORLD-02, ECO-13B, FIN-01, FIN-05 i FIN-07 gotowe (0.2.2).
**Dalsza rozbudowa zatrzymana. Wysoki priorytet: AI-01A (playtest 002, `docs/KNOWN_ISSUES.md`), potem balans D-39 i FIN-13 — nie zaczynaj niczego nowego bez polecenia właściciela.** Właściciel chce
wersję roboczą w grze (serwer i link) przed testami i bardzo krótkie testy. Otwarte decyzje: `docs/DECISION_LOG.md`.

## Polecenia

```bash
npm install
npm run dev            # praca nad UI
npm run play           # build + gra na http://localhost:4190
npm run typecheck      # silnik (bez DOM) i całość
npm test               # unit + integration (Vitest)
npm run test:e2e       # Playwright; na WSL sam pobiera brakujące biblioteki do .sys-libs/
npm run check          # typecheck + testy + build
npm run sim:m0         # zgodność z stress_test_results.csv
npm run sim:trace -- <seed> [balans]   # przebieg jednej partii z decyzjami AI
npm run sim:balance -- --configs 0.1.0,bal01 --seeds 100 [--turns 52] [--strategies a,b] [--prefix val]
npm run sim:balance -- --config 'x={"multiple":64,"upkeep":1,"sectors":true,"floor":"replacement"}'
npx tsx scripts/lab/summary.ts <raport>            # jedna linia na konfigurację
npx tsx scripts/lab/longrun.ts bal01 1560 [strategia]  # stabilność kariery
npx tsx scripts/lab/survival.ts 0.5 520                # czy spółki przeżywają; czy zaniedbanie się opłaca
npx tsx scripts/lab/zombies.ts 0.5 260                 # nadużywający właściciel: trwała niewypłacalność
npx tsx scripts/lab/dividends.ts bal01 30              # badanie dywidend
npx tsx scripts/lab/diagnose.ts bal01                  # kursy, rentowność, koszt przejęcia
npx tsx scripts/lab/domino.ts --configs 'dom01;calm={"preset":"calm"}' --weeks 156 --seeds 24 --prefix tune
npx tsx scripts/lab/maintenance.ts dom01 156 8 tune    # czy zaniedbanie się opłaca
npm run sim:balance -- --scenario living-economy --configs dom01 --strategies analystLive,analystBlind,rebound
bash scripts/lab/dom01-validation.sh                   # pełna walidacja DOM-01 (ok. godziny)
bash scripts/lab/mkt01-validation.sh                   # krótka walidacja rynku (ok. 10 min)
npx tsx scripts/lab/market.ts world dom01,mkt01 156 12 # płynność, przejęcia, kursy
npx tsx scripts/lab/corp.ts owner 52 4                  # co opłaca się właścicielowi
npx tsx scripts/lab/corp.ts monopoly 104 6              # dławienie kopalni z importem i bez
npx tsx scripts/lab/corp.ts world mkt01,corp01 156 8
npx tsx scripts/lab/world.ts 156 3                      # zdrowie dużego świata
npx tsx scripts/lab/rivals.ts 15 250000 40 2            # liczba rywali i kapitał startowy
npx tsx scripts/lab/perf.ts 48 52                       # wydajność; także 12|24|100|200|profile
npx tsx scripts/lab/capex-orders.ts                     # prototyp sprzed ECO-13A
npx tsx scripts/lab/eco.ts eco13 52 2                   # inwestycje: world01|eco13|half|fast|slow|nolevy|wide
npx tsx scripts/lab/takeover.ts 78 2 eco13 ABCDEFG      # strategie przejęć
bash scripts/lab/batch.sh 156 "1 2" world02 eco13b      # przepływy pieniądza (flows.ts), równolegle
python3 scripts/lab/compare.py 156 world02 eco13b       # zestawienie wariantów (variants.ts: baza+część)
npx tsx scripts/lab/investors.ts eco13b 156 1 rival:voss  # źródła majątku, strategie gracza
bash scripts/lab/fin-queue.sh reports/fin01/queue.txt   # FIN-01: przepływy i strategie z kredytem
bash scripts/lab/fin05-queue.sh <plik>                  # FIN-05: to samo dla kontraktów (JOBS=4 przy 3 GB RAM)
npx tsx scripts/lab/contracts.ts 104 k-1 fin05 10       # FIN-05: kariera i przykładowe umowy
npx tsx scripts/lab/returns.ts 104 1                    # D-39: źródła zwrotu z udziałów
bash scripts/lab/fin07-queue.sh <plik>                  # FIN-07: linie „<skrypt> <nazwa> <argumenty>” (JOBS=3)
npx tsx scripts/lab/debt-world.ts fin07 156 w-1 [shock] # FIN-07: świat i scenariusz kryzysowy
npx tsx scripts/lab/debt-strategies.ts factoring 156 s-1 # FIN-07: strategie gracza
npx tsx scripts/lab/rival-diag.ts 156 ai-1              # co rywale naprawdę robią z kapitałem
bash scripts/lab/mirror.sh 156 "1 2" "voss:reyes" eco13b  # test lustrzany; potem scripts/lab/mirror.py
```

Zrzuty ekranów z e2e: `SHOTS_DIR=/katalog npm run test:e2e`.

## Niezmienniki (sprawdza `engine/invariants.ts` co turę)

1. Suma pieniędzy stała; salda ≥ 0, całkowite centy; księga odtwarza każde saldo od sald kontrolnych (`checkpoint`).
2. Każda spółka ma dokładnie tyle udziałów, ile wyemitowała (zwykle 100), każdy z jednym właścicielem. Udziały
   zmieniają właściciela tylko przez transakcję z zapłatą; nic nie można zarezerwować dwa razy. Od `eco13b` księgi
   animatora i funduszu oszczędnościowego muszą zgadzać się z ich udziałami (test, który ręcznie zmienia własność,
   przypnij do starszego balansu albo popraw też księgi).
3. Zapasy i zobowiązania ≥ 0; sprzedaż ≤ oferta; produkcja ≤ moce.
4. Δ kapitału spółki = wynik netto − dywidendy.
5. Brak NaN i Infinity.
6. Stan techniczny w zakresie 0–100%.
7. Od `fin01`: każdy kredyt to jeden rekord (należność = dług), `firm.debt` równa się jego sumie, zastawionych udziałów
   nie można mieć mniej, niż zastawiono, i nie wolno ich sprzedać; pożyczkodawca nie daje pieniędzy, których nie ma.
8. Od `fin05`: `firm.advances` i `firm.owed` równają się przedpłatom, depozytom ofert i roszczeniom z kontraktów;
   zamknięty kontrakt nie trzyma przedpłaty; depozyt zawiera pieniądze ofert wiążących.
9. Od `fin07`: wierzytelność to ten sam rekord co dług (`Loan` albo `ContractClaim`) z jednym wierzycielem; w
   `firm.advances` należności liczą się po wartości księgowej (saldo − odpis, kupione najwyżej po koszcie), w
   `firm.owed` pełny dług; jedna otwarta oferta sprzedaży na wierzytelność; depozyt zawiera oferty zakupu.

## Reguły kodu

- `src/engine` nie importuje React, DOM ani Node. Bez `Math.random`, `Date`, `Math.exp/pow/log` (użyj `math.ts`).
- Pieniądze wyłącznie przez `ledger.transfer`; stan gry zmienia tylko `turn.ts` (i `exchange.settleTrades`).
- AI i narzędzia analizy dostają tylko `PublicView`. Żadnej wiedzy o przyszłości.
- Gracz i AI przez tę samą `checkOrders`.
- Zdarzenia losowe tylko przez `engine/domino`; każde losowanie z własnym kluczem `rngFor`. `state.world` nigdy
  nie trafia do `PublicView`, UI ani AI.
- Balans kariery bierz przez `balanceOf(stan)` (świat rośnie), liczbę udziałów i próg kontroli przez `engine/shares.ts`.
- Listę spółek, sektorów i inwestorów bierz ze świata (`worldOf(balance)`), nigdy ze stałych. Testy starych
  zachowań przypinaj do `balanceVersion`.
- Moce, płace, receptury, koszty i wartość majątku spółki czytaj przez `corp/profile.ts`, nie z `firmConfig`.
- Parametry w `engine/config`. **Opublikowanej konfiguracji (`0.1.0`, `bal01`, `dom01`, `mkt01`, `corp01`, `world01`, `eco13`, `corp02`, `world02`, `eco13b`, `fin01`, `fin05`, `fin07`) nie zmieniaj** — utwórz nową przez
  `deriveBalance`, zarejestruj w `versions.ts`, porównaj w laboratorium na tych samych seedach i opisz.
  Stare zapisy grają dalej na swojej konfiguracji.
- Zmiana kształtu stanu: podnieś `SCHEMA_VERSION`, dopisz migrację w `migration.ts` i test na starym zapisie.
- Testy `compatibility` porównują z odciskami wygenerowanymi przez wydania 0.1.0 i 0.1.1. Nie regeneruj ich. Krótkie symulacje
  (właściciel ma mało czasu); długie serie tylko na jego prośbę.
- Wszystko, co rośnie z czasem, musi mieć okno w `retention.ts` albo sumę w stanie. Nie indeksuj historii numerem
  tygodnia bez `historyStart`.
- Każdą zmianę ekonomii sprawdź w karierze (`longrun`, `survival`, `zombies`), nie tylko w 12 tygodniach.
- Zdarzenia zmieniają parametry gospodarki, nigdy ceny udziałów.
- Interfejs po polsku, kod po angielsku. Żadnych martwych przycisków.
- Nie modyfikuj plików referencyjnych w katalogu głównym; `stress_test.py` uruchamiaj tylko z kopii.
- Nie wyłączaj testów, żeby przeszły.
- Bez multiplayera, logowania, płatności, zewnętrznych API i nowych sektorów przed akceptacją.
- Zapisy gracza (`ui/storage.ts`) nigdy nie są usuwane.
