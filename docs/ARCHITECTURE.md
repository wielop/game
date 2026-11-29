# Architektura

```
src/engine/   czysty TypeScript (strict), bez React, DOM, I/O i Math.random
  config/       world (kto istnieje), balance (typ i 0.1.0), bal01, versions (rejestr), scenarios
  types.ts      typy domeny i stan gry
  random.ts     losowość bez stanu        math.ts       przenośne exp/ln
  resources.ts  stałoprzecinkowe ilości, podziały
  ledger.ts     atomowe transfery
  demand.ts     popyt końcowy             production.ts czysty solver tygodnia
  snapshot.ts   wejście solvera           companies.ts  rachunkowość
  market.ts     ceny towarów              valuation.ts  wycena spółek
  exchange.ts   giełda                    orders.ts     walidacja zleceń (wspólna)
  ownership.ts  kontrola                  dividends.ts  dywidendy
  events.ts     wydarzenia                intelligence.ts przyczyny i wiadomości
  forecast.ts   projekcja „co, jeśli”     view.ts       publiczny widok
  ai/           przekonania, osobowości, decyzje
  scoring.ts    majątek i ranking         summary.ts    analiza rozgrywki
  invariants.ts kontrole twarde           serialization.ts zapis i hash
  maintenance.ts zużycie i konserwacja    migration.ts  stare zapisy
  analysis.ts   skąd wziął się zysk (dekompozycja co do centa)
  circulation.ts obieg pieniądza          retention.ts  roczne okno historii
  turn.ts       jedyne miejsce zmieniające stan gry
src/ui/       React; czyta stan, wysyła zlecenia
scripts/      m0.ts (referencja), trace.ts (jedna partia), strategies.ts, lab/ (balans), e2e.sh
tests/        unit, integration, e2e, fixtures
```

## Wersje balansu

Silnik nie ma globalnych parametrów: funkcje dostają `Balance`, a stan gry pamięta `balanceVersion`.
Laboratorium rejestruje własne konfiguracje w locie. Zapis w schemacie 1 (gra 0.1.0) jest migrowany do 2 i gra
dalej na `0.1.0`; test dowodzi, że przebieg jest identyczny co do centa.

## Przepływ

`createGame({ seed, turns: null })` → `resolveTurn(stan, zlecenia, { expectedTurn })` → nowy stan. Wejściowy stan nie jest
modyfikowany. UI trzyma `{ state, pending }`, waliduje zlecenia tą samą funkcją co silnik i zapisuje sesję po każdej zmianie.

## Gwarancje

- **Determinizm:** ten sam seed i zlecenia → ten sam `hashState`.
- **Izolacja AI:** `decide(PublicView, …)`; test zmienia przyszłe wydarzenie i sprawdza, że decyzje się nie zmieniają.
- **Brak podwójnego rozliczenia:** `expectedTurn` + blokada w UI + modal raportu.
- **Zapis:** wersja schematu i balansu, suma kontrolna, niezmienniki przy wczytaniu.

## Granice i długi techniczne

- Kariera ma stały rozmiar: 52 tygodnie szczegółów, ok. 1,6 MB zapisu i 35–50 ms na turę przez co najmniej
  1560 tygodni. `resolveTurn` nadal klonuje stan przez JSON.
- Co jest poza oknem historii, przepada (poza saldami i wynikami życiowymi). Archiwum wymagałoby IndexedDB.
- Teksty wiadomości i uzasadnień powstają w silniku po polsku; przed lokalizacją trzeba je zamienić na klucze z parametrami.
- M2 doda `credit`, `contracts`, `bankruptcy`; zaległości (`arrears`) są zalążkiem zobowiązań.
