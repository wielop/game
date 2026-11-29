# Architektura

```
src/engine/   czysty TypeScript (strict), bez React, DOM, I/O i Math.random
  config/       balans i scenariusze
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
  turn.ts       jedyne miejsce zmieniające stan gry
src/ui/       React; czyta stan, wysyła zlecenia
scripts/      m0.ts (referencja), trace.ts (jedna partia), balance.ts + strategies.ts, e2e.sh
tests/        unit, integration, e2e, fixtures
```

## Przepływ

`createGame(seed)` → `resolveTurn(stan, zlecenia, { expectedTurn })` → nowy stan. Wejściowy stan nie jest
modyfikowany. UI trzyma `{ state, pending }`, waliduje zlecenia tą samą funkcją co silnik i zapisuje sesję po każdej zmianie.

## Gwarancje

- **Determinizm:** ten sam seed i zlecenia → ten sam `hashState`.
- **Izolacja AI:** `decide(PublicView, …)`; test zmienia przyszłe wydarzenie i sprawdza, że decyzje się nie zmieniają.
- **Brak podwójnego rozliczenia:** `expectedTurn` + blokada w UI + modal raportu.
- **Zapis:** wersja schematu i balansu, suma kontrolna, niezmienniki przy wczytaniu.

## Granice i długi techniczne

- `resolveTurn` klonuje stan przez JSON; historia i księga rosną liniowo. 12 tygodni: ~1300 transakcji,
  zapis ~330 KB, ~15 ms na turę w Node. Dla 32 tygodni (szacunkowo ~1 MB) mieści się w LocalStorage; dalej
  warto przejść na IndexedDB albo zapis seed + zlecenia.
- Zmiana balansu unieważnia zapisy (`balanceVersion`). Nie ma migracji — trzeba ją dodać, zanim ktoś zacznie
  zależeć od zapisów.
- Teksty wiadomości i uzasadnień powstają w silniku po polsku; przed lokalizacją trzeba je zamienić na klucze z parametrami.
- M2 doda `credit`, `contracts`, `bankruptcy`; zaległości (`arrears`) są zalążkiem zobowiązań.
