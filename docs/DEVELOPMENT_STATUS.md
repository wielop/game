# Stan prac — wersja 0.2.1

**M0, M1, BAL-01, DOM-01, MKT-01, CORP-01, WORLD-01, ECO-13A, CORP-02, WORLD-02, ECO-13B, FIN-01 i FIN-05 gotowe.**
FIN-07, M2 (reszta), TIME-01 i M3 nierozpoczęte. **Dalsza rozbudowa zatrzymana do decyzji właściciela.**

## Testy 0.2.1
Vitest 401/401; Playwright 32/32; `typecheck` i build bez błędów; kariery 0.1.0–0.2.0 zgodne. Symulacje:
2–4 światy na wariant (`FIN_05_REPORT.md`).

## Znane problemy
- Danina od gotówki inwestorów nadal potrzebna (D-37).
- Wyceny startowe za niskie, kredyt tani wobec dywidend (D-39).
- Kontrakty mało zmieniają przebieg gry (D-40); budowy ich nie zawierają.
- Spółki rzadko korzystają z kredytu.
- Brak bankructw; limit 24 nowych spółek (D-35).
- Wydajność powyżej 75 spółek (D-36); tylko Chromium.

## Następny krok
Playtest właściciela; potem FIN-07 na polecenie.
