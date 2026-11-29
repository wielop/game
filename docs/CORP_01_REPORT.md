# CORP-01 — raport (0.1.4)

Opis: `CORPORATE_MANAGEMENT.md`. Pomiary: `scripts/lab/corp.ts`, seedy `val-*`, `mkt01` (0.1.3) wobec `corp01`.
**Małe próby (3–8 seedów) na życzenie właściciela: kierunek, nie rozstrzygnięcie.** Nikt jeszcze nie ocenił gry.

## Co powstało
Zmienne parametry spółek, siedem rodzajów projektów z płatnościami etapowymi i majątkiem w budowie, magazyny i
zapasy, import rudy, autonomiczne zarządy i strategie, delegacja, analiza trzech scenariuszy, „Moje imperium”,
pewne oferty pakietowe, sprzedaż pakietów przez rywali, negocjacje z funduszem.

## Co robi właściciel z pakietem 60% (wzrost majątku netto)

| Strategia | 52 tyg. (5 spółek × 4) | 156 tyg. (5 × 3) | moce po 156 |
|---|---|---|---|
| maksymalne dywidendy | 76% | 166% | 100% |
| rezerwy (bez wypłat i inwestycji) | 69% | 110% | 100% |
| zarząd: rentowność | 91% | 225% | 105% |
| zarząd: wzrost | 88% | 241% | 105% |
| ręcznie: automatyzacja i efektywność | 76% | 248% | 100% |
| ręcznie: ciągła rozbudowa | 20% | 45% | 184% |
| zużyta spółka, same dywidendy | −18% | −22% | 100% |
| zużyta spółka, remont i automatyzacja | 46% | 149% | 100% |

- Maksymalne dywidendy przestały być jedynym rozsądnym użyciem kapitału; modernizacja wygrywa, a naprawa zużytej
  spółki daje duży zwrot z kontroli.
- **Rozbudowa „na ślepo” niszczy wartość** (popyt nie rośnie). Opłacalnych rozbudów jest mało — otwarty problem.
- Terra (mała kopalnia) zyskuje mało przy każdej strategii.
- Efekt dotyczy właściciela utrzymującego kontrolę; koszt jej zdobycia nie jest tu liczony.

## Monopol na rudzie (obie kopalnie, 104 tyg., 6 seedów, produkcja 100% → 50%)

| Import / tydz. | cena rudy przy dławieniu | produkcja stali (pełna ≈ 26) | zysk właściciela: dławienie / pełna |
|---|---|---|---|
| brak (jak 0.1.3) | 4176 $ | 16,6 | 638% / 145% |
| 4 | 3531 $ | 19,8 | 390% / 104% |
| 6 | 3208 $ | 21,7 | 291% / 99% |
| **8 (wybrane)** | 2838 $ | 23,2 | 119% / 95% |
| 12 | 2565 $ | 25,2 | 4% / 92% |

Przy 8 jednostkach dławienie nadal się opłaca, ale tylko trochę; przy 12 import znosił monopol całkowicie.
Strategii Kane'a nie ograniczono.

## Gospodarka (gracz pasywny)

| Miara | 156 tyg. (8 gier): 0.1.3 → 0.1.4 | 520 tyg. (4 gry) |
|---|---|---|
| sektory z niedoborem / tydz. | 0,93 → 0,39 | 1,49 → 0,52 |
| produkcja / tydz. | 289 → 272 (−6%) | 269 → 252 (−6%) |
| spółko-tygodnie z mocami < 70% | 16% → 28% | 19% → 39% |
| import rudy / tydz. | 0 → 0,4 | 0 → 0,3 |
| rozpoczęte projekty / rok | 0 → 9,6 | 0 → 4,5 |
| nakłady łącznie (tys. $) | 2173 | 3295 |
| moce / bazowe | 104% | 110% |
| płaca na jednostkę / bazowa | 91% | 90% |
| płace w gospodarce / tydz. (tys. $) | 163 → 138 | 153 → 119 |
| **gotówka gospodarstw (tys. $)** | **582 → 176** | **593 → 129** |
| gotówka spółek / rywali (tys. $) | 1869 / 725 | 1751 / 4410 |
| pobrana danina / tydz. (tys. $) | 109 → 100 | 111 → 99 |
| przejęcia / rok | 2,3 → 1,9 | 4,0 → 4,0 |
| udział lidera rywali | 36% → 38% | 76% → 68% |
| trwałe załamanie | 0 | 0 |
| zapis / tura | 1,9 MB / 111 ms | 1,9 MB / 192 ms |

Niższe płace to najważniejszy skutek uboczny: gospodarstwa mają dużo mniej pieniędzy, a produkcja spada o ok. 6%.

Tabela świata, tabela monopolu i kolumny 156 tyg. powstały przed ostatnią poprawką (raty nie mogą naruszać
kosztów bieżącego tygodnia); powtórzona po niej próba 52 tyg. różni się najwyżej o 1 pkt.

## Błędy znalezione i naprawione w trakcie
Rozbudowane moce nie trafiały do produkcji; raty inwestycji potrafiły zostawić spółkę bez pieniędzy na koszty stałe
i wpędzić ją w zaległości.

## Znane problemy
1. Popyt końcowy nie rośnie wraz z gospodarką, więc rozbudowa rzadko się opłaca (WORLD-01).
2. Automatyzacje obniżają płace: gotówka gospodarstw spada o 70–80%, produkcja o ok. 6% — pilne przed ECO-13.
3. Zarządy po wyczerpaniu opłacalnych modernizacji prawie przestają inwestować; gotówka znów leży.
4. Danina od gotówki nadal potrzebna: pobrania spadły tylko nieznacznie.
5. Długa kariera: koncentracja i zamieranie rynku z MKT-01 w dużej mierze bez zmian.
6. Rywale nie planują rozbudowy przeciw konkurentom ani importowi.
7. Analiza projektu obejmuje 6 tygodni i nie pokazuje wpływu na cenę udziału; magazyn bez szacunku zwrotu, gdy
   brak niedoborów.
8. Wyniki na 3–8 seedach; 1560 tygodni nie uruchamiano. Tura w długiej karierze zwolniła do ok. 190 ms.

## Do decyzji
D-22 siła importu · D-23 czy popyt ma rosnąć z gospodarką · D-24 czy podnieść koszt dławienia lub dodać inne
przeciwwagi · D-25 koszty projektów (automatyzacja jest dziś najpewniejszym zyskiem).
