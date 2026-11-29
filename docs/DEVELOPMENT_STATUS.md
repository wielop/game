# Stan prac — wersja 0.1.8

**M0, M1, BAL-01, DOM-01, MKT-01, CORP-01, WORLD-01, ECO-13A, CORP-02 i WORLD-02 gotowe.** ECO-13B, M2 i M3
nierozpoczęte.

## Testy 0.1.8
Vitest 313; build bez błędów; Playwright 20 scenariuszy przed ostatnimi drobnymi poprawkami (potem nie powtórzono);
kariery 0.1.0–0.1.7 zgodne. Symulacje bardzo krótkie (`WORLD_02_REPORT.md`).

## Znane problemy
- Przejęcia i zakładanie firm przegrywają w automatach z rywalami (D-34).
- Brak bankructw; limit 24 nowych spółek (D-35).
- Wydajność powyżej 75 spółek (D-36); tylko Chromium.
- Gospodarka długookresowo poniżej startu (ECO-13B).

## Następny krok
Playtest właściciela, potem ECO-13B na jego polecenie.
