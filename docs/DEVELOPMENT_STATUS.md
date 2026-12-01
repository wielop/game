# Stan prac — wersja 0.2.2

**M0, M1, BAL-01, DOM-01, MKT-01, CORP-01, WORLD-01, ECO-13A, CORP-02, WORLD-02, ECO-13B, FIN-01, FIN-05 i FIN-07
gotowe.** AI-01A, balans CORE, FIN-13, TIME-01 i M3 nierozpoczęte. **Dalsza rozbudowa zatrzymana do decyzji
właściciela.**

## Testy 0.2.2
Vitest 428/428; Playwright 37/37; `typecheck` i build bez błędów; kariery 0.1.0–0.2.1 zgodne. Symulacje: 4 światy na
wariant, długi przebieg 1 świat (`FIN_07_REPORT.md`).

## Znane problemy
Pełna lista: `KNOWN_ISSUES.md`.
- **Wysoki priorytet:** rywale grają głównie giełdą i mają przewagę analizy (playtest 002, AI-01A).
- Wyceny startowe za niskie, dywidendy ponad koszt finansowania (D-39).
- Danina od gotówki inwestorów nadal potrzebna (D-37).
- Rynek wierzytelności mały, faktoring w zwykłej karierze prawie nieużywany (D-43).
- Brak bankructw; limit 24 nowych spółek (D-35).
- Wydajność powyżej 75 spółek (D-36); tylko Chromium.

## Następny krok
Playtest właściciela; potem AI-01A albo FIN-13 na polecenie.
