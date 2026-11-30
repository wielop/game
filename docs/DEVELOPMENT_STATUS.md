# Stan prac — wersja 0.2.0

**M0, M1, BAL-01, DOM-01, MKT-01, CORP-01, WORLD-01, ECO-13A, CORP-02, WORLD-02, ECO-13B i FIN-01 gotowe.** TIME-01,
M2 (reszta) i M3 nierozpoczęte. **Dalsza rozbudowa zatrzymana do decyzji właściciela.**

## Testy 0.2.0
Vitest 369/369; Playwright 26/26; `typecheck` i build bez błędów; kariery 0.1.0–0.1.9 zgodne. Symulacje: 2 światy na
wariant (`FIN_01_REPORT.md`).

## Znane problemy
- Danina od gotówki inwestorów nadal potrzebna: banki nie dają ujścia oszczędnościom (D-37).
- Wczesny kredyt może być zbyt tani wobec wzrostu udziałów (D-39).
- Spółki rzadko korzystają z kredytu.
- Brak bankructw; limit 24 nowych spółek (D-35).
- Wydajność powyżej 75 spółek (D-36); tylko Chromium.

## Następny krok
Playtest właściciela; potem TIME-01 na polecenie.
