# Diagnostyka rywali (playtest 002)

`npx tsx scripts/lab/rival-diag.ts 156 <seed>` — kariera **bez gracza**, balans `fin07`, 156 tygodni, średnia z 2
światów (`ai-1`, `ai-2`). To pomiar obecnego zachowania; niczego nie zmieniono. Dwa światy to mało na wnioski o
pojedynczym rywalu, wystarczająco na obraz całości.

## Decyzje inwestora a działania zarządów (15 rywali razem, 3 lata)

| Decyzja **inwestora** | Wielkość | Działanie **zarządu** (autonomiczne) | Wielkość |
|---|---|---|---|
| Zakupy udziałów na rynku wtórnym | 46,4 mln $ (ok. 2600 transakcji kupna) | Rozpoczęte inwestycje w kontrolowanych spółkach | 81 projektów |
| Wpłaty w nowe spółki | 6,8 mln $ (26 założonych) | Inwestycje właściciela (polecenie rywala) | **0** |
| Emisje działających spółek | 0,9 mln $ | Wydatki inwestycyjne kontrolowanych spółek | 2,4 mln $ |
| Przejęcia kontroli (utracone) | 43 (24) | Nowe umowy spółek kontrolowanych | 146 |
| Polecenia dla zarządów (polityka) | 190 | Własne propozycje kontraktów rywali | 0 |

- **Kapitał rywali idzie w rynek wtórny:** ok. 86% (46,4 mln $) wobec 14% w nowe spółki i emisje (7,7 mln $). Całe
  inwestycje kontrolowanych spółek to ok. 5% obrotu na rynku wtórnym.
- **Rozbudowę robią zarządy, nie rywale.** Rywal deleguje i handluje; żaden nie zleca projektu sam.
- **Dochód to dywidendy** (35,6 mln $) i zyski ze sprzedaży (6,6 mln $); odsetki i długi 0,35 mln $.
- Moce spółek kontrolowanych przez rywali: 325 → 378 jednostek (+16% w 3 lata; część to przejęcia z rozbudowami).
- Średni okres trzymania sprzedanego udziału: 22–39 tygodni.

## Rywale

„Specjalizacja” = udział portfela udziałów w deklarowanych branżach; „—” = brak deklaracji.

| Rywal | Kupna / sprzedaże | Rynek wtórny: kupił, tys. $ | Trzymanie, tyg. | Emisje · nowe spółki, tys. $ | Przejęcia (utracone) | Założone | Projekty (zarząd / sam) | Capex spółek, tys. $ | Moce (start → dziś) | Nowe umowy | Dywidendy · zysk ze sprzedaży · odsetki i długi, tys. $ | Specjalizacja |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Kane | 186 / 137 | 1 823 | 30 | 62 · 859 | 3 (1) | 2,5 | 17 / 0 | 403 | 74 → 87 | 37 | 2 643 · 198 · 8 | 95% |
| Voss | 228 / 262 | 4 846 | 29 | 33 · 254 | 0 (0) | 0 | 0 / 0 | 0 | 0 → 0 | 0 | 2 440 · 537 · 24 | — |
| Crowe | 166 / 373 | 5 428 | 32 | 38 · 517 | 0 (1,5) | 2 | 2,5 / 0 | 38 | 2 → 2 | 2 | 2 661 · 949 · 24 | 76% |
| Hale | 210 / 131 | 2 905 | 30 | 121 · 779 | 2,5 (1) | 2 | 10 / 0 | 215 | 10 → 13 | 16 | 2 804 · 198 · 1 | 92% |
| Mercer | 102 / 145 | 901 | 34 | 38 · 436 | 8,5 (6,5) | 4 | 5,5 / 0 | 124 | 25 → 27 | 14 | 1 727 · 234 · 36 | 74% |
| Sterling | 99 / 160 | 940 | 31 | 35 · 164 | 0 (0) | 0 | 0 / 0 | 0 | 0 → 0 | 0 | 620 · 255 · 121 | 71% |
| Wolfe | 359 / 456 | 10 146 | 22 | 46 · 275 | 2 (1,5) | 0 | 0,5 / 0 | 52 | 2 → 2 | 2 | 3 895 · 1 252 · 1 | — |
| Cross | 206 / 320 | 3 882 | 32 | 75 · 365 | 9 (5,5) | 0 | 5,5 / 0 | 205 | 69 → 77 | 8 | 2 751 · 214 · 0 | — |
| Brandt | 116 / 126 | 1 225 | 32 | 62 · 191 | 1 (0) | 0 | 0 / 0 | 0 | 23 → 23 | 1 | 1 210 · 283 · 57 | 94% |
| Lindqvist | 165 / 308 | 4 897 | 30 | 25 · 123 | 0 (0) | 0 | 0 / 0 | 0 | 0 → 0 | 0 | 2 591 · 973 · 56 | 41% |
| Raman | 155 / 178 | 2 135 | 32 | 45 · 680 | 4 (1,5) | 5,5 | 13 / 0 | 635 | 12 → 17 | 28 | 2 795 · 326 · 2 | 96% |
| Reyes | 149 / 173 | 1 606 | 32 | 73 · 709 | 6 (2) | 2 | 14,5 / 0 | 470 | 58 → 70 | 19 | 2 660 · 267 · 0 | 99% |
| Falk | 133 / 137 | 1 668 | 39 | 72 · 174 | 0,5 (0) | 0 | 0 / 0 | 0 | 13 → 14 | 2 | 1 829 · 221 · 15 | 90% |
| Zieliński | 188 / 168 | 2 071 | 37 | 55 · 518 | 2,5 (1) | 3,5 | 7,5 / 0 | 115 | 23 → 29 | 9 | 2 295 · 543 · 3 | 87% |
| Duval | 144 / 149 | 1 939 | 31 | 79 · 760 | 4 (2) | 5 | 5 / 0 | 134 | 15 → 18 | 7 | 2 669 · 151 · 2 | 94% |

## Wnioski

1. Obserwacja gracza o handlu jest **potwierdzona liczbami**: handel udziałami dominuje nad budowaniem gospodarki.
2. Specjalizacja widać w portfelu (przeważnie 70–99%), ale nie w działaniu: trzymanie branży to nie budowanie jej.
3. Przejęcia często się odwracają (Mercer 8,5 / 6,5, Cross 9 / 5,5) — brak trwałego celu.
4. Przyczyna ekonomiczna (D-39): dywidendy i niskie wyceny startowe płacą za trzymanie i obracanie udziałami lepiej
   niż budowa. Bez korekty ekonomii zmiana samych charakterów wymusiłaby nierentowne inwestycje.
5. „Lepsze możliwości analityczne”: każdy rywal przegląda co tydzień cały swój zakres (lista obserwowana jedynie
   obniża zainteresowanie), a gracz nie ma skanera ani delegata.
6. Gracz-automat w tych samych światach (pięć najlepszych spółek, bez przejęć) kończy po 3 latach na miejscach
   14–16 z 16 (`FIN_07_REPORT.md`) — prosta strategia nie ma szans z rywalami.
