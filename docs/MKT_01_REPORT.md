# MKT-01 — raport (0.1.3)

Opis mechanizmu: `MARKET_DESIGN.md`. Pomiary: `bash scripts/lab/mkt01-validation.sh` (ok. 10 min), seedy `val-*`,
porównanie `dom01` (0.1.2) z `mkt01`. **Próby są małe na życzenie właściciela — wyniki wskazują kierunek, nie
rozstrzygają balansu.** Nikt jeszcze nie ocenił gry.

## Co powstało
Aukcja tygodniowa z limitami, fundusz jako ograniczony animator, handel gracz–rywale i rywale między sobą, oferty
pakietowe z kontrofertą, przejęcia od innego inwestora, wycena z trwałego zysku, ranking po majątku netto, brak
limitu trzech działań, ekran rynku, negocjacje i raport z przyczynami niewykonania.

## Rynek (gracz pasywny)

| Miara | 52 tyg. (12) | 156 tyg. (12) | 520 tyg. (4) | 1560 tyg. (2) |
|---|---|---|---|---|
| tygodnie bez transakcji (0.1.2 → 0.1.3) | 10% → 0,3% | 5% → 0,7% | 33% → 6% | — → 11% |
| obrót, udziałów / tydz. | 24 → 9 | 34 → 11 | 22 → 14 | 14 |
| udział obrotu bez funduszu | 10% | 18% | 25% | 22% |
| transakcje pakietowe / rok | 2,9 | 5,9 | 2,0 | 0,8 |
| przejęcia kontroli / rok | 1,7 → 1,1 | 4,0 → 2,3 | 2,0 → 4,0 | 3,7 |
| zlecenia bez realizacji | 6% | 26% | **69%** | **74%** |
| średnia różnica ceny i wyceny | 3,8% | 4,2% | 5,8% | 6,0% |
| p90 wieku ostatniej transakcji (tyg.) | 20 | 29 | **244** | **1058** |
| koszt 51% (mediana, tys. $) | 337 | 304 | 305 | 293 |
| udział lidera w majątku rywali | 35% | 36% | **76%** | **80%** |
| bezczynna gotówka rywali / majątek | 13% | 15% | 61% | 64% |
| zapis / tura | 1,7 MB / 60 ms | 1,8 MB / 103 ms | 1,8 MB / 104 ms | 1,8 MB / 83 ms |

Mniejszy obrót wynika częściowo z tego, że fundusz sprzedaje najwyżej 30 udziałów spółki tygodniowo.

## Strategie (mediana zwrotu; 0.1.2 → 0.1.3)

| Strategia | 52 tyg. (24) | 156 tyg. (8) |
|---|---|---|
| zdywersyfikowana | 100% → 84% | 519% → 526% |
| dywidendowa | 108% → 73% | 635% → 412% |
| przejęcie bez ograniczeń | 52% → −9% | 173% → 111% |
| monopolista | 111% → 14% | 772% → 392% |
| analityk | 149% → 70% | 1172% → 468% |
| kupno po naprawie | 19% → 0% | 26% → 73% |
| kontrola: losowa spółka | −1% → 0% | −9% → 32% |
| rywale (Kane / Voss / Crowe) | 93/130/113 → 16/67/70 | 582/739/629 → 133/168/283 |

- **Kupno po naprawie:** w 52 tyg. przewaga zniknęła (mediana 0% wobec 0% w kontroli). W 156 tyg. mediany 73% i
  32%, średnie 81% i 78% — przy 8 grach nie da się stwierdzić przewagi.
- Zwroty są wyraźnie niższe, a analityk mniej dominuje (wygrane 100% → 75% w 156 tyg.).
- Przejęcie za szybkimi zleceniami traci w pierwszym roku: płaci premie.
- Strategie testowe używają szybkich zleceń i najwyżej 3 działań; nie negocjują pakietów.

## Dywidendy (właściciel 60 udziałów, 4 spółki × 4 seedy, 52 tyg., wzrost majątku netto)

| | zatrzymuj | maksimum | przewaga maksimum |
|---|---|---|---|
| 0.1.2 | 55% | 76% | 22 pkt |
| 0.1.3 | 61% | 70% | 9 pkt |

Ok. 60% przewagi zniknęło wraz z dyskontem pakietów. Reszta: gotówka w spółce nie pracuje, a u inwestora można ją
zainwestować (CORP-01).

## Błędy znalezione i naprawione w trakcie
Kurs odniesienia spadał do zera przez odejmowanie dywidend bez transakcji; rywale gromadzili gotówkę; kontroferta
bez pokrycia znikała bez wyjaśnienia.

## Ograniczenia i problemy
1. **Długa kariera zamiera własnościowo:** po wielu latach udziały są u rywali, którzy ich nie chcą sprzedać;
   część spółek nie ma transakcji latami, większość zleceń kupna przepada, lider skupia ok. 80% majątku rywali.
2. Rywale po latach trzymają dużo gotówki (próg daniny 1 mln $) — dług ECO-13.
3. Ranking liczy po pełnej wycenie także pakiety bez nabywcy (płynność pokazana obok).
4. Rywal może przyjąć ofertę, a transakcja przepada, bo gotówkę blokują jego własne zlecenia.
5. Rywale oferują sobie i graczowi tylko kupno; sami nie proponują sprzedaży pakietów.
6. Kontroferty mogą być wyłącznie jednorazowe i tygodniowe.
7. Monopol na rudzie i danina bez zmian (CORP-01, ECO-13).

## Decyzje do analizy
D-18 płynność w długiej karierze (zlecenia wielotygodniowe, wezwania, presja na gotówkę rywali) ·
D-19 czy fundusz ma sprzedawać więcej niż 30 udziałów tygodniowo · D-20 dyskonto płynności w rankingu ·
D-21 trudność przejęć.
