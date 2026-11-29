# CAPITAL WARS — zasady dalszego rozwoju

Nadrzędny dokument: `CODEX_SPEC.md`. Stan: M0 i M1 gotowe, M2 nie rozpoczęte — **najpierw ocena
gameplayu przez właściciela** (`docs/DEVELOPMENT_STATUS.md`, otwarte decyzje w `docs/DECISION_LOG.md`).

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
npm run sim:trace -- <seed>      # przebieg jednej partii z decyzjami AI
npm run sim:balance -- 100 [strategie,po,przecinku]
```

Zrzuty ekranów z e2e: `SHOTS_DIR=/katalog npm run test:e2e`.

## Niezmienniki (sprawdza `engine/invariants.ts` co turę)

1. Suma pieniędzy stała; salda ≥ 0, całkowite centy; księga odtwarza każde saldo.
2. Każda spółka ma dokładnie 100 udziałów, każdy z jednym właścicielem.
3. Zapasy i zobowiązania ≥ 0; sprzedaż ≤ oferta; produkcja ≤ moce.
4. Δ kapitału spółki = wynik netto − dywidendy.
5. Brak NaN i Infinity.

## Reguły kodu

- `src/engine` nie importuje React, DOM ani Node. Bez `Math.random`, `Date`, `Math.exp/pow/log` (użyj `math.ts`).
- Pieniądze wyłącznie przez `ledger.transfer`; stan gry zmienia tylko `turn.ts` (i `exchange.settleTrades`).
- AI i narzędzia analizy dostają tylko `PublicView`. Żadnej wiedzy o przyszłości.
- Gracz i AI przez tę samą `checkOrders`.
- Parametry w `engine/config`. Każda zmiana: nowa `version`, wpis w DECISION_LOG z porównaniem przed/po
  (`sim:balance`), aktualizacja BALANCE_REPORT. Zmiana wersji unieważnia zapisy — rozważ migrację.
- Zdarzenia zmieniają parametry gospodarki, nigdy ceny udziałów.
- Interfejs po polsku, kod po angielsku. Żadnych martwych przycisków.
- Nie modyfikuj plików referencyjnych w katalogu głównym; `stress_test.py` uruchamiaj tylko z kopii.
- Nie wyłączaj testów, żeby przeszły.
- Bez multiplayera, logowania, płatności, zewnętrznych API i nowych sektorów przed akceptacją.
