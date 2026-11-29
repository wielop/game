# Architektura

```
src/engine/   czysty TypeScript (strict), bez React, DOM, I/O i Math.random
  config/       world (kto istnieje), balance (typ i 0.1.0), bal01, dom01, dynamics, versions, scenarios
  types.ts      typy domeny i stan gry
  random.ts     losowość bez stanu        math.ts       przenośne exp/ln
  resources.ts  stałoprzecinkowe ilości, podziały
  ledger.ts     atomowe transfery
  demand.ts     popyt końcowy             production.ts czysty solver tygodnia
  snapshot.ts   wejście solvera           companies.ts  rachunkowość
  market.ts     ceny towarów              valuation.ts  wycena spółek
  exchange.ts   giełda                    orders.ts     walidacja zleceń (wspólna)
  ownership.ts  kontrola                  dividends.ts  dywidendy
  events.ts     wydarzenia skryptowane    intelligence.ts przyczyny i wiadomości
  domino/       world (stan i harmonogram zdarzeń), hazard (ryzyko awarii),
                bulletins (wiadomości), outlook (publiczne założenia do prognoz)
  forecast.ts   projekcja „co, jeśli”     view.ts       publiczny widok
  ai/           przekonania, osobowości, decyzje
  scoring.ts    majątek i ranking         summary.ts    analiza rozgrywki
  invariants.ts kontrole twarde           serialization.ts zapis i hash
  maintenance.ts zużycie i konserwacja    migration.ts  stare zapisy
  analysis.ts   skąd wziął się zysk (dekompozycja co do centa)
  circulation.ts obieg pieniądza          retention.ts  roczne okno historii
  capital/      auction (czysta aukcja), fund (kwotowania), settle (rozliczenie tygodnia),
                investor (zlecenia i negocjacje AI), outlook (okoliczności wyceny)
  corp/         profile (parametry spółki dziś), projects (projekty i płatności), board (zarządy),
                analysis (scenariusze), news
  turn.ts       jedyne miejsce zmieniające stan gry (także przez capital/settle i exchange)
src/ui/       React; czyta stan, wysyła zlecenia
scripts/      m0.ts (referencja), trace.ts (jedna partia), strategies.ts, lab/ (balans), e2e.sh
tests/        unit, integration, e2e, fixtures
```

## Wersje balansu

Silnik nie ma globalnych parametrów: funkcje dostają `Balance`, a stan gry pamięta `balanceVersion`.
Laboratorium rejestruje własne konfiguracje w locie. Aktualny schemat zapisu to 5 (`state.market` i `FirmState.corp` tylko w nowszych karierach). Zapisy z 0.1.0 i 0.1.1 są
migrowane i grają dalej na swoich konfiguracjach, bez `state.world`; testy dowodzą, że przebieg jest identyczny
co do centa. Nieopublikowane stany pośrednie 0.1.2 nie są wspierane.

## Silnik i informacja

`state.world` zna przyszłość (zdarzenia jeszcze nierozpoczęte, ich siłę i czas). `publicView` przekazuje tylko
zdarzenia rozpoczęte w rozliczonym tygodniu, ogłoszoną fazę koniunktury i wiadomości. UI pokazuje graczowi
wyłącznie dane z tego widoku; testy sprawdzają, że usunięcie ukrytych zdarzeń nie zmienia widoku ani decyzji AI.

## Przepływ

`createGame({ seed, turns: null })` → `resolveTurn(stan, zlecenia, { expectedTurn })` → nowy stan. Wejściowy stan nie jest
modyfikowany. UI trzyma `{ state, pending }`, waliduje zlecenia tą samą funkcją co silnik i zapisuje sesję po każdej zmianie.

## Gwarancje

- **Determinizm:** ten sam seed i zlecenia → ten sam `hashState`.
- **Izolacja AI:** `decide(PublicView, …)`; testy zmieniają przyszłe wydarzenia i sprawdzają, że decyzje się nie zmieniają.
- **Brak podwójnego rozliczenia:** `expectedTurn` + blokada w UI + modal raportu.
- **Zapis:** wersja schematu i balansu, suma kontrolna, niezmienniki przy wczytaniu.

## Granice i długi techniczne

- Kariera ma stały rozmiar: 52 tygodnie szczegółów, ok. 1,6 MB zapisu i 35–50 ms na turę przez co najmniej
  1560 tygodni. `resolveTurn` nadal klonuje stan przez JSON.
- Co jest poza oknem historii, przepada (poza saldami i wynikami życiowymi). Archiwum wymagałoby IndexedDB.
- Teksty wiadomości i uzasadnień powstają w silniku po polsku; przed lokalizacją trzeba je zamienić na klucze z parametrami.
- M2 doda `credit`, `contracts`, `bankruptcy`; zaległości (`arrears`) są zalążkiem zobowiązań.
