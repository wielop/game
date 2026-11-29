# Sektory i spółki (balans `world01`)

Tabele wygenerowane z konfiguracji (`config/world01.ts`, `config/world48.ts`). Jednostki są inne w każdym sektorze —
porównuje się je tylko po wycenie w cenach bazowych.

## Parametry sektorów

| Sektor | Cena bazowa | Płaca / jedn. | Wielkość (jedn./tydz.) | Koszty stałe (% typowego przychodu) | Receptura (jedn. wsadu na jedn.) | Magazyn | Import (jedn./tydz., narzut) | Budowa mocy (× koszt) | Serwis (× koszt) |
|---|---|---|---|---|---|---|---|---|---|
| Energetyka | 1000 $ | 580 $ | 409 | 13% | brak | nie | — | 4 | 2.4 |
| Ropa i gaz | 1800 $ | 600 $ | 94.5 | 13% | Energetyka 0.5 | tak | 12, ×1.35 | 4 | 2 |
| Paliwa | 2200 $ | 260 $ | 79.7 | 9% | Ropa i gaz 0.6, Energetyka 0.2 | tak | — | 3 | 1.5 |
| Logistyka | 1800 $ | 630 $ | 140 | 9% | Energetyka 0.15, Paliwa 0.2 | nie | — | 3.5 | 1.5 |
| Wydobycie | 2400 $ | 650 $ | 57.8 | 9% | Energetyka 1 | tak | 9, ×1.35 | 3.5 | 1.5 |
| Hutnictwo | 6500 $ | 900 $ | 57.7 | 9% | Wydobycie 0.8, Energetyka 1, Logistyka 0.4 | tak | 6, ×1.3 | 2.5 | 1.45 |
| Żywność | 2500 $ | 780 $ | 97.6 | 9% | Energetyka 0.4, Logistyka 0.3 | tak | — | 2.5 | 1.45 |
| Budownictwo | 12 000 $ | 2400 $ | 29.1 | 9% | Hutnictwo 0.6, Energetyka 0.5, Logistyka 0.8 | nie | — | 1.8 | 1.2 |
| Elektronika | 8000 $ | 2240 $ | 33.9 | 9% | Hutnictwo 0.25, Energetyka 1, Logistyka 0.3 | tak | 4, ×1.3 | 3 | 1.6 |
| Motoryzacja | 20 000 $ | 2000 $ | 16.7 | 9% | Hutnictwo 1, Elektronika 0.5, Energetyka 1, Logistyka 0.5 | tak | — | 2 | 1.2 |
| Handel detaliczny | 1500 $ | 400 $ | 110.7 | 9% | Logistyka 0.25, Energetyka 0.2 | nie | — | 2 | 1.3 |
| Nieruchomości | 3000 $ | 660 $ | 45.8 | 13% | Energetyka 0.4, Budownictwo 0.05 | nie | — | 4 | 2.2 |

## Popyt końcowy i ryzyka

| Sektor | Gospodarstwa (jedn.) | Rynek zewnętrzny (jedn.) | Elastyczność cenowa G / Z | Dochodowa | Wahania popytu | Ryzyko awarii | Zdarzenia sektorowe |
|---|---|---|---|---|---|---|---|
| Energetyka | 65 | — | 0.15 / — | 0.2 | ×1 | 1.2 | Ograniczenia techniczne w energetyce |
| Ropa i gaz | — | 46.6 | — / 0.6 | — | ×1 | 1.3 | Kryzys w całej gospodarce, Ograniczenia wydobycia ropy i gazu |
| Paliwa | 26.3 | 25.5 | 0.3 / 0.5 | 0.5 | ×1 | 1.3 | Problemy rafinerii |
| Logistyka | 18.1 | — | — / — | 0.5 | ×1 | 0.9 | Ograniczenia w transporcie, Wzrost konsumpcji, Spadek konsumpcji |
| Wydobycie | — | 11.6 | — / 0.5 | — | ×1 | 1.3 | Problemy eksploatacyjne w kopalni |
| Hutnictwo | — | 15.1 | — / 0.8 | — | ×1 | 1.2 | Wzrost eksportu stali, Spadek eksportu stali, Kryzys w całej gospodarce |
| Żywność | 75.2 | 22.4 | 0.25 / 0.4 | 0.25 | ×1 | 0.8 | Słabsza produkcja rolna, Obfite zbiory, Wzrost konsumpcji, Spadek konsumpcji |
| Budownictwo | — | 26.9 | — / 0.9 | — | ×1.5 | 0.7 | Wzrost zamówień budowlanych, Załamanie zamówień budowlanych, Kryzys w całej gospodarce |
| Elektronika | 8.1 | 17.5 | 0.8 / 0.8 | 1.3 | ×2.2 | 0.9 | Wzrost konsumpcji, Spadek konsumpcji, Kryzys w całej gospodarce, Niedobór komponentów elektronicznych |
| Motoryzacja | 4.8 | 11.9 | 1.1 / 0.9 | 1.5 | ×3 | 0.9 | Kryzys w całej gospodarce, Wzrost popytu na samochody, Spadek popytu na samochody |
| Handel detaliczny | 110.7 | — | 0.5 / — | 0.9 | ×1 | 0.5 | Wzrost konsumpcji, Spadek konsumpcji, Kryzys w całej gospodarce, Spadek sprzedaży detalicznej |
| Nieruchomości | 45.8 | — | 0.3 / — | 0.6 | ×1 | 0.4 | Wzrost popytu na powierzchnie, Spadek popytu na powierzchnie |

Projekty (automatyzacja, efektywność, rozbudowa, magazyn, remont) są wspólne dla wszystkich sektorów; różni je koszt
budowy mocy, receptura i płaca, więc opłacalność zależy od spółki.

## Inwestycje jako źródło popytu (`eco13`)

Dostawcy projektów: budownictwo, hutnictwo, elektronika, a dla rozbudowy logistyki także motoryzacja; sprzęt
specjalistyczny z zagranicy. Receptury i limity importu: `INVESTMENT_DEMAND_DESIGN.md`. Parametry sektorów poniżej
są takie same jak w `world01`.

## Uproszczenia

- **Ropa i gaz** to jeden produkt zbiorczy.
- **Handel detaliczny** sprzedaje *usługę* handlu i dystrybucji. Towary (żywność, auta) kupowane są u producentów
  i **nie** przechodzą drugi raz przez sklepy — nic nie jest liczone podwójnie.
- **Nieruchomości** sprzedają najem powierzchni (usługa, bez zapasu); nie ma handlu budynkami.
- **Brak cykli produkcyjnych w tygodniu**: np. energetyka nie kupuje paliw. Kolejność wynika z sortowania
  topologicznego receptur.

## Profile 48 spółek (stan początkowy)

| Spółka | Sektor | Charakter | Moce | Płaca / jedn. | Koszty stałe / tydz. | Gotówka | Stan | Wycena całości | 51% pakietem od funduszu |
|---|---|---|---|---|---|---|---|---|---|
| Nord Energy | Energetyka | Duża, stabilna spółka | 199.7 | 580 $ | 22 326 $ | 309 136 $ | 96% | 2 075 370 $ | 1 272 243 $ |
| Volta Power | Energetyka | Przeciętny zakład | 147.4 | 580 $ | 16 479 $ | 228 175 $ | 93% | 1 505 310 $ | 922 785 $ |
| Helios Energy | Energetyka | Nowoczesny zakład z potencjałem wzrostu | 42.8 | 528 $ | 4881 $ | 66 254 $ | 100% | 523 401 $ | 320 855 $ |
| Apex Utilities | Energetyka | Wymaga restrukturyzacji operacyjnej | 85.6 | 626 $ | 11 006 $ | 132 509 $ | 80% | 201 140 $ | 123 303 $ |
| Blackridge Petroleum | Ropa i gaz | Duża, stabilna spółka | 50.5 | 600 $ | 10 163 $ | 140 713 $ | 96% | 881 470 $ | 540 359 $ |
| Northstar Oil | Ropa i gaz | Przeciętny zakład | 29.7 | 600 $ | 5977 $ | 82 756 $ | 93% | 510 389 $ | 312 879 $ |
| Atlantic Resources | Ropa i gaz | Wymaga restrukturyzacji operacyjnej | 19.8 | 648 $ | 4582 $ | 55 171 $ | 80% | 87 822 $ | 53 837 $ |
| Orion Gas | Ropa i gaz | Mała, efektywna spółka | 9.9 | 558 $ | 1833 $ | 27 585 $ | 98% | 210 434 $ | 129 000 $ |
| PetroCore | Paliwa | Duża, stabilna spółka | 38.9 | 260 $ | 6624 $ | 132 478 $ | 96% | 723 597 $ | 443 580 $ |
| Valence Fuels | Paliwa | Nowoczesny zakład z potencjałem wzrostu | 25.9 | 237 $ | 4498 $ | 88 205 $ | 100% | 489 646 $ | 300 163 $ |
| Crown Refining | Paliwa | Wymaga restrukturyzacji operacyjnej | 18.5 | 281 $ | 3623 $ | 63 004 $ | 80% | 118 395 $ | 72 579 $ |
| Falcon Petroleum | Paliwa | Mała, efektywna spółka | 9.3 | 242 $ | 1457 $ | 31 672 $ | 98% | 210 418 $ | 128 990 $ |
| Global Transport | Logistyka | Duża, stabilna spółka | 61.9 | 630 $ | 8624 $ | 172 478 $ | 96% | 970 371 $ | 594 857 $ |
| Meridian Logistics | Logistyka | Przeciętny zakład | 48.8 | 630 $ | 6799 $ | 135 976 $ | 93% | 755 126 $ | 462 907 $ |
| Continental Freight | Logistyka | Przeciętny zakład | 37.4 | 630 $ | 5211 $ | 104 211 $ | 93% | 578 724 $ | 354 769 $ |
| Vector Cargo | Logistyka | Mała, efektywna spółka | 14.7 | 586 $ | 1884 $ | 40 960 $ | 98% | 283 448 $ | 173 759 $ |
| Titan Mining | Wydobycie | Duża, stabilna spółka | 28.2 | 650 $ | 5238 $ | 104 769 $ | 96% | 640 779 $ | 392 810 $ |
| Terra Resources | Wydobycie | Przeciętny zakład | 11.4 | 650 $ | 2118 $ | 42 353 $ | 93% | 255 960 $ | 156 909 $ |
| Ironstone Mining | Wydobycie | Wymaga restrukturyzacji operacyjnej | 19.5 | 702 $ | 4166 $ | 72 446 $ | 80% | 156 577 $ | 95 985 $ |
| Atlas Minerals | Wydobycie | Mała, efektywna spółka | 8.1 | 605 $ | 1384 $ | 30 093 $ | 98% | 224 383 $ | 137 551 $ |
| Atlas Steel | Hutnictwo | Duża, stabilna spółka | 24.8 | 900 $ | 12 477 $ | 249 538 $ | 96% | 1 426 812 $ | 874 664 $ |
| Nova Metals | Hutnictwo | Przeciętny zakład | 18.8 | 900 $ | 9458 $ | 189 166 $ | 93% | 1 068 325 $ | 654 905 $ |
| Forge Industries | Hutnictwo | Wymaga restrukturyzacji operacyjnej | 16.8 | 972 $ | 9720 $ | 169 042 $ | 80% | 345 829 $ | 212 000 $ |
| Zenith Steel | Hutnictwo | Nowoczesny zakład z potencjałem wzrostu | 6.7 | 819 $ | 3438 $ | 67 415 $ | 100% | 395 744 $ | 242 599 $ |
| Greenfield | Żywność | Duża, stabilna spółka | 38.6 | 780 $ | 7469 $ | 149 382 $ | 96% | 806 000 $ | 494 094 $ |
| Agro United | Żywność | Przeciętny zakład | 30.6 | 780 $ | 5921 $ | 118 422 $ | 93% | 630 634 $ | 386 591 $ |
| Harvest Foods | Żywność | Przeciętny zakład | 35.2 | 780 $ | 6811 $ | 136 224 $ | 93% | 725 434 $ | 444 706 $ |
| Evergreen Agriculture | Żywność | Mała, efektywna spółka | 9.1 | 725 $ | 1620 $ | 35 217 $ | 98% | 234 784 $ | 143 927 $ |
| Metro Construction | Budownictwo | Duża, stabilna spółka | 12.9 | 2400 $ | 11 982 $ | 239 630 $ | 96% | 1 514 641 $ | 928 505 $ |
| Horizon Development | Budownictwo | Przeciętny zakład | 10.2 | 2400 $ | 9474 $ | 189 475 $ | 93% | 1 186 608 $ | 727 415 $ |
| UrbanWorks | Budownictwo | Wymaga restrukturyzacji operacyjnej | 7.8 | 2592 $ | 8331 $ | 144 893 $ | 80% | 363 673 $ | 222 939 $ |
| Keystone Construction | Budownictwo | Mała, efektywna spółka | 3 | 2232 $ | 2563 $ | 55 728 $ | 98% | 421 270 $ | 258 247 $ |
| Quantum Electronics | Elektronika | Nowoczesny zakład z potencjałem wzrostu | 17 | 2038 $ | 10 737 $ | 210 528 $ | 100% | 1 322 604 $ | 810 783 $ |
| Nexus Technologies | Elektronika | Duża, stabilna spółka | 11.4 | 2240 $ | 7059 $ | 141 178 $ | 96% | 817 591 $ | 501 199 $ |
| Silicon Dynamics | Elektronika | Przeciętny zakład | 7.5 | 2240 $ | 4644 $ | 92 880 $ | 93% | 530 689 $ | 325 323 $ |
| Circuit Industries | Elektronika | Wymaga restrukturyzacji operacyjnej | 3.5 | 2419 $ | 2492 $ | 43 344 $ | 80% | 83 855 $ | 51 405 $ |
| Vektor Motors | Motoryzacja | Duża, stabilna spółka | 7.8 | 2000 $ | 12 074 $ | 241 488 $ | 96% | 1 268 917 $ | 777 871 $ |
| Sterling Automotive | Motoryzacja | Przeciętny zakład | 5.8 | 2000 $ | 8978 $ | 179 568 $ | 93% | 933 115 $ | 572 018 $ |
| Apex Motors | Motoryzacja | Wymaga restrukturyzacji operacyjnej | 3.9 | 2160 $ | 6943 $ | 120 744 $ | 80% | 223 700 $ | 137 132 $ |
| Monarch Vehicles | Motoryzacja | Nowoczesny zakład z potencjałem wzrostu | 1.9 | 1820 $ | 3000 $ | 58 824 $ | 100% | 313 562 $ | 192 220 $ |
| Union Retail | Handel detaliczny | Duża, stabilna spółka | 47.6 | 400 $ | 5526 $ | 110 527 $ | 96% | 579 346 $ | 355 151 $ |
| GrandMart | Handel detaliczny | Przeciętny zakład | 42.5 | 400 $ | 4934 $ | 98 685 $ | 93% | 511 057 $ | 313 288 $ |
| CityMarket | Handel detaliczny | Przeciętny zakład | 24.5 | 400 $ | 2844 $ | 56 889 $ | 93% | 294 610 $ | 180 602 $ |
| Prime Retail | Handel detaliczny | Mała, efektywna spółka | 14.2 | 372 $ | 1517 $ | 32 972 $ | 98% | 213 762 $ | 131 040 $ |
| Capital Properties | Nieruchomości | Duża, stabilna spółka | 19.7 | 660 $ | 6607 $ | 91 487 $ | 96% | 714 729 $ | 438 143 $ |
| Metropolitan Estates | Nieruchomości | Przeciętny zakład | 16 | 660 $ | 5366 $ | 74 304 $ | 93% | 572 571 $ | 350 997 $ |
| Crown Realty | Nieruchomości | Wymaga restrukturyzacji operacyjnej | 11.2 | 713 $ | 4320 $ | 52 013 $ | 80% | 140 722 $ | 86 265 $ |
| Summit Properties | Nieruchomości | Mała, efektywna spółka | 6.4 | 614 $ | 1975 $ | 29 722 $ | 98% | 268 192 $ | 164 407 $ |

Wartości rynkowe nie są wpisane ręcznie: wynikają z mocy, kosztów, gotówki i majątku przez ten sam wzór wyceny co
w grze. Wielkość spółki = udział w sektorze × wielkość sektora / 0,86 (docelowe wykorzystanie mocy).

## Kalibracja popytu

Popyt przemysłowy wynika z receptur i planów produkcji; popyt końcowy z tabeli. Wielkości sektorów dobrano tak, by
w zwykłym tygodniu moce były wykorzystane w ok. 85–90%.

## Gotówka początkowa

| Konto | Kwota |
|---|---|
| Każdy z 16 inwestorów (gracz i 15 rywali) | 250 000 $ |
| Gospodarstwa | 4 200 000 $ |
| Rynek zewnętrzny | 50 000 000 $ |
| Fundusz rynku | 8 000 000 $ |
| Spółki razem | 5 440 229 $ |

Nadwyżki gospodarstw ponad 25 000 000 $ i funduszu ponad 14 000 000 $ wracają na rynek zewnętrzny.
