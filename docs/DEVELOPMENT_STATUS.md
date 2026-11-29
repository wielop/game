# Stan prac — 2026-11-29

**M0 i M1 gotowe. M2 i M3 nierozpoczęte** — czekają na ocenę gameplayu przez właściciela.

## Co jest zaimplementowane

**M0:** niezależny silnik, 12 spółek, 6 sektorów, receptury, popyt, księga transakcji, ceny, deterministyczne tury,
niezmienniki co turę.

**M1:** giełda udziałów, wyceny, portfel, 3 rywali AI z uzasadnieniami, raporty spółek, mapa zależności z
symulatorem wstrząsu, kryzys energetyczny w 12 tygodni, ranking, kontrola spółek (dywidendy i limit produkcji),
zapis i wznowienie, restart, podsumowanie, interfejs po polsku.

## Kryteria akceptacji pierwszej wersji

| # | Kryterium | Stan |
|---|---|---|
| 1 | Nowa gra | ✅ |
| 2 | Analiza działających spółek | ✅ |
| 3 | Kupno i sprzedaż udziałów | ✅ |
| 4 | Rywalizacja z AI | ✅ (rywale nierówni, F-08) |
| 5 | Reakcje łańcuchowe | ✅ |
| 6 | Przejęcie kontroli | ✅ działa, ale się nie opłaca (F-04) |
| 7 | Kontrakty i finansowanie | ❌ M2 |
| 8 | Decyzje z ryzykiem | ⚠️ częściowo: termin, koncentracja, płynność |
| 9 | Realne straty lub bankructwo | ❌ straty tylko przejściowe (F-01); bankructwa w M2 |
| 10 | Koniec partii i wynik | ✅ |
| 11 | Kolejna partia | ✅ |
| 12 | Zapis i wznowienie | ✅ |
| — | Spójny system | ✅ |

## Wyniki testów

| Zestaw | Wynik |
|---|---|
| `npm run typecheck` (strict; silnik bez DOM) | bez błędów |
| Testy jednostkowe | 68 / 68 |
| Testy integracyjne | 40 / 40 |
| Przeglądarka (Playwright, Chromium) | 5 / 5 |
| `npm run sim:m0` vs `stress_test_results.csv` | odchylenie maks. 0,00005 |
| Symulacje balansu | 1000 gier (10 strategii × 100 seedów), bez błędów silnika |

Test przeglądarkowy rozgrywa pełne 12 tygodni skryptem: handel, usunięcie zlecenia, przejęcie, zarząd, symulator,
podwójne kliknięcie, przeładowanie i wznowienie, podsumowanie, restart; sprawdza też determinizm w UI, uszkodzony
zapis i układ na telefonie oraz laptopie. Wygląd przejrzano na zrzutach ekranu.

Przypadki skrajne z testami: zerowa produkcja energii, zerowy popyt, brak gotówki kupującego, brak udziałów,
równoczesny zakup, brak gotówki funduszu, awaria kluczowego dostawcy, zaległości płatnicze.
Bez testów, bo mechaniki nie istnieją: niewypłacalność inwestora, płynność banku, niewykonany kontrakt, wymuszona sprzedaż.

## Niezweryfikowane

- Żaden człowiek nie przeszedł jeszcze partii: przyjemność, trudność i czas do pierwszej decyzji (cel 60 s).
- Firefox i Safari (testowany tylko Chromium).
- Czytnik ekranu (są etykiety i obsługa klawiatury, bez audytu).

## Znane problemy

- Ekonomiczne: `BALANCE_REPORT.md`, F-01…F-09.
- Jeden slot zapisu; zmiana wersji balansu unieważnia zapisy.
- Rationing udziałów: zlecenie może zostać zrealizowane częściowo, co gracz widzi dopiero po turze.
- Na telefonie tabela rynku pokazuje tylko nazwę, kurs i przycisk handlu.
- Brak wdrożenia online (nie było skonfigurowanego środowiska).

## Niezrealizowane z promptu głównego

Kredyty, kontrakty dostaw, wierzytelności, bankructwa, aukcje (M2). Pięciu rywali, 32 tygodnie, kolejne
scenariusze (M3). Polityka cenowa, konserwacja, rozbudowa mocy, gromadzenie zapasów, stan techniczny
infrastruktury, poziomy trudności, wpływ wcześniejszych decyzji na wydarzenia.

## Proponowana kolejność

1. Zagrać 2–3 partie i spisać wrażenia.
2. Rozstrzygnąć D-01…D-04 (ekonomia) — przed kredytami.
3. M2: jeden typ kredytu, kontrakt dostaw, zagrożona wierzytelność, upadłość z aukcją.
