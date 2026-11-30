# Stan prac — wersja 0.1.9

**M0, M1, BAL-01, DOM-01, MKT-01, CORP-01, WORLD-01, ECO-13A, CORP-02, WORLD-02 i ECO-13B gotowe** (ECO-13B: cele
funkcjonalne tak, cel ekonomiczny częściowo). M2 i M3 nierozpoczęte. **Dalsza rozbudowa zatrzymana do decyzji
właściciela.**

## Testy 0.1.9
Vitest 341/341; Playwright 21/21 (pełny przebieg po ostatniej poprawce kodu); `typecheck` i build bez błędów; kariery
0.1.0–0.1.8 zgodne. Symulacje: 1–2 światy na wariant (`ECO_13B_REPORT.md`).

## Znane problemy
- Danina od gotówki inwestorów nadal potrzebna (D-37).
- Proste automaty gracza przegrywają z rywalami; to strategia, nie uprawnienia (`AI_PARITY_AUDIT.md`).
- Brak bankructw; limit 24 nowych spółek (D-35).
- Wydajność powyżej 75 spółek (D-36); tylko Chromium.

## Następny krok
Playtest i decyzje właściciela (D-37, D-38); FIN-01 dopiero na polecenie.
