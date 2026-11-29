# Stan prac — wersja 0.1.7

**M0, M1, BAL-01, DOM-01, MKT-01, CORP-01, WORLD-01, ECO-13A i CORP-02 gotowe.** WORLD-02, ECO-13B, M2 i M3
nierozpoczęte.

## Testy 0.1.7
`typecheck` i build bez błędów; Vitest 296/296; Playwright 18/18 (Chromium); kariery 0.1.0–0.1.6 identyczne jak w
tamtych wydaniach. Symulacje na 1–3 światach (`CORP_02_REPORT.md`).

## Znane problemy
- Strategie przejęciowe przegrywają z rywalami (D-31); przejęta spółka bez delegowania nie inwestuje (D-32);
  fundusz rzadko ma pakiet 51 udziałów (D-33).
- Długookresowo gospodarka nadal poniżej startu (lepiej niż w 0.1.6).
- Tura ok. 0,3 s (p95 0,45 s) — mały zapas przed rozbudową świata.
- Brak oceny przyjemności z gry; tylko Chromium.

## Następny krok
Playtest właściciela, potem WORLD-02 na jego polecenie.
