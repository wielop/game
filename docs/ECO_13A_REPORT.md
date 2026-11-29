# ECO-13A — silnik gospodarki: popyt inwestycyjny (0.1.6)

## Wniosek w trzech zdaniach

Łańcuch działa: projekt spółki zamawia towary, krajowi producenci je wytwarzają i dostają przychód, a niedobory
potrafią opóźnić inwestycję. **W pierwszym roku** gospodarka jest wyraźnie żywsza niż w 0.1.5. **W długim okresie
przewaga znika i stagnacja zostaje**, bo fala inwestycji się kończy, automatyzacja obniża płace, a dochody z
kapitału nie trafiają do gospodarstw.

## Co powstało

- Receptury inwestycyjne, zamówienia z harmonogramem, płatność przy odbiorze, import zastępczy i sprzęt zagraniczny z
  limitami, budżet z rezerwą i zgodą na więcej, trzy rodzaje postępu, anulowanie z odzyskiem materiałów
  (`INVESTMENT_DEMAND_DESIGN.md`, `ORDER_BACKLOG_SYSTEM.md`).
- Zarządy patrzą na kolejki dostawców i moce budowane przez konkurentów; rywale widzą zamówienia w prognozie i mają
  listy obserwowanych spółek.
- Ekran **Gospodarka**, sekcja „Zamówienia i popyt” w spółce, nowe widoki projektu i ryzyka dostaw, wiadomości z
  pomiarów.
- Tygodniowy zapis gospodarki: indeks cen koszyka, realna konsumpcja, przepływy i salda.
- Konfiguracja `eco13`, schemat zapisu 7; kariery 0.1.0–0.1.5 grają dalej na swoich zasadach.

## Przykładowy rzeczywisty projekt (seed `przyklad`)

Harvest Foods, automatyzacja zlecona przez zarząd w tygodniu 2: wycena 82 368 $, budżet 94 723 $, plan 8 tygodni.
Zamówienia: budownictwo 0,68 jedn., stal 1,27, elektronika 5,15, sprzęt zagraniczny 24,71.

- W tygodniach 6–9 spółka płaciła co tydzień czterem hutom, czterem firmom budowlanym i czterem producentom
  elektroniki (np. Quantum Electronics ok. 2,3–2,9 tys. $ tygodniowo) oraz 3,5 tys. $ za granicę.
- Zapłacono 84 498 $ (102,6% wyceny, w granicach budżetu); ukończenie w tygodniu 11.
- Płaca na jednostkę spadła z 780 $ do 702 $.

## Przed i po — pierwszy rok (52 tygodnie, 2 światy)

Indeksy: średnia z ostatnich 26 tygodni wobec tygodni 2–9 (100 = bez zmian).

| Miara | `world01` (0.1.5) | Połowa krajowa | `eco13` | Szybkie dostawy | Wolne dostawy |
|---|---|---|---|---|---|
| Realna konsumpcja | 93,6 | 100,3 | 102,5 | 102,5 | 108,3 |
| Płace | 86,9 | 90,7 | 93,2 | 92,4 | 102,4 |
| Produkcja w cenach bazowych | 94,9 | 97,3 | 98,3 | 98,2 | 101,6 |
| Wykorzystanie mocy | 84,8% | 88,1% | 89,7% | 89,6% | 91,8% |
| Inwestycje krajowe / tydz. | 0 | 47 tys. $ | 89 tys. $ | 105 tys. $ | 38 tys. $ |
| Inwestycje za granicę / tydz. | 125 tys. $ | 84 tys. $ | 31 tys. $ | 37 tys. $ | 16 tys. $ |
| Projekty rozpoczęte / ukończone | 109 / 108 | 111 / 109 | 109 / 100 | 120 / 113 | 50 / 9 |
| Projekty z opóźnieniem | 0% | 1,3% | 1,4% | 1,3% | 4,0% |
| Czas wobec planu | 101% | 102% | 106% | 101% | 211% |
| Koszt wobec wyceny | 100% | 100% | 102% | 102% | 101% |
| Sektorotygodnie z niedoborem | 1,9% | 5,4% | 9,7% | 9,9% | 8,3% |
| Średnia zmiana ceny / tydz. | 0,12% | 0,27% | 0,56% | 0,67% | 0,43% |
| Spółki pod kontrolą rywali | 2,5 | 4,5 | 5,5 | 4,5 | 6 |

„Wolne dostawy” wyglądają najlepiej tylko dlatego, że w rok skończyło się 9 z 50 projektów: mniej automatyzacji to
wyższe płace. To ten sam mechanizm, który działa w długim okresie.

## Długi okres

| Miara | 156 tyg., 2 światy: `world01` → `eco13` | 520 tyg., 1 świat: `world01` → `eco13` |
|---|---|---|
| Realna konsumpcja (indeks) | 81,2 → 81,8 | 78,2 → 78,9 |
| Płace (indeks) | 78,4 → 76,5 | 74,2 → 71,3 |
| Realna aktywność końcowa (indeks) | 90,5 → 88,7 | 89,5 → 85,2 |
| Produkcja (indeks) | 86,9 → 85,5 | 85,0 → 81,4 |
| Wykorzystanie mocy | 78,3% → 81,0% | 77,8% → 79,0% |
| Moce wobec startu | 103% → 103% | 119% → 119% |
| Projekty ukończone / w tym rozbudowy | 133/13 → 152/14 | 260/93 → 253/92 |
| Spółki pod kontrolą rywali | 22,5 → 27,5 | 45 → 46 |
| Straty / zaległości (spółki) | 0/0 → 0/0 | 1/1 → 2/0 |

Realna aktywność obejmuje krajowe inwestycje, więc gdy zamówienia wygasają (portfel w 520. tygodniu: 0), `eco13`
wygląda gorzej. Próby: po 1–2 światy.

## Dlaczego stagnacja zostaje

1. **Inwestycje są skończone.** Automatyzacja i efektywność mają po trzy poziomy; po ich wyczerpaniu zamówienia
   spadają. Rozbudowy są rzadkie w pierwszych latach (14 w 3 lata), bo wykorzystanie mocy rzadko przekracza próg.
2. **Automatyzacja obniża dochód gospodarstw**, a nic go nie zastępuje.
3. **Dochody z kapitału nie wracają do konsumpcji.** Fundusz trzyma większość udziałów, bierze dywidendy i
   nadwyżkę ponad 14 mln $ przekazuje na rynek zewnętrzny: 0,36–0,40 mln $ tygodniowo w latach 1–3, przy płacach
   rzędu 0,6–0,9 mln $. W 10. roku podobną rolę przejmuje danina od inwestorów (ok. 0,36 mln $). Rynek zewnętrzny
   zamawia eksport niezależnie od tego, ile dostaje, a gospodarstwa nie mają żadnych dochodów z kapitału.
4. **Ograniczenia popytu nie są przyczyną.** Mnożniki gospodarstw [0,75; 1,30] w pierwszym roku nie zadziałały ani
   razu, w 3 latach w ok. 4% tygodni (`world01`: 9%), w 10 latach w 15% (18%); trend eksportu nie dotknął granic.
   Poluzowanie ich (wariant `wide`) nic nie zmieniło w roku i prawie nic w 3 latach.

Kierunek: ECO-13B (dochody kapitałowe wracające do gospodarki zamiast odpływu nadwyżek) i nowe powody do
inwestowania (CORP-02: konkurencja, nowe technologie; WORLD-02: nowe spółki). Wniosek o przyczynie 3 wynika z
przepływów; nie sprawdzono go osobnym wariantem.

## Danina i obieg pieniądza

- Danina inwestorów i spółek **jest aktywna** w `world01` i `eco13` (odziedziczona). Raport WORLD-01 pokazał „0”,
  bo mierzył tylko daninę spółek; progi inwestorów (1 mln $) nie były wtedy osiągane.
- Drugi automatyczny transfer to nadwyżka funduszu (i gospodarstw ponad 25 mln $) na rynek zewnętrzny — duży i stale
  aktywny.
- Bez obu mechanizmów (rok, 2 światy, rozgrywka o stałej długości, bo gra nie pozwala na karierę bez nich):
  produkcja, płace i konsumpcja **identyczne**; fundusz kończy z 32,5 mln $ zamiast 14, a rynek zewnętrzny z
  26,2 mln $ zamiast 44,9 (start 50). Te transfery to dziś droga powrotna pieniądza do eksportu: bez nich rynek
  zewnętrzny wyczerpałby się po ok. dwóch latach (**ekstrapolacja** — próba 156 tygodni nie zmieściła się w limicie
  czasu). Daniny nie wolno po prostu usunąć.
- Głównej konfiguracji nie zmieniono.

## Strategie inwestora

Proste automaty (`scripts/lab/takeover.ts`), nie miara dobrego gracza.

78 tygodni, 2 światy (miejsce z 16; mediana rywali ok. 590–680 tys. $):

| Strategia | Majątek | Miejsce | Przejęte |
|---|---|---|---|
| A pasywny portfel | 536 / 590 tys. | 14 / 14 | 2 / 1 |
| B tanie przejęcia + modernizacja | 442 / 498 | 16 / 16 | 3 / 4 |
| C przejęcia wg portfela zamówień | 232 / 241 | 16 / 16 | 1 / 1 |
| D kupno w recesji, sprzedaż po poprawie | 527 / 249 | 14 / 16 | 2 / 0 |
| E przejęcia + maks. dywidendy | 401 / 467 | 16 / 16 | 4 / 4 |
| F przejęcia + reinwestowanie | 347 / 521 | 16 / 16 | 2 / 2 |
| G czeka na tanie przejęcia | 520 / 563 | 14 / 16 | 0 / 0 |

520 tygodni, 1 świat: pasywny 8,2 mln $ (1. miejsce), tanie przejęcia + modernizacja 4,1 mln $ (7. miejsce), mediana
rywali 3,2–3,5 mln $.

**Przejęcia nadal przegrywają z portfelem.** Nie znaleziono warunków, w których automat zarządzający spółkami
wygrywa. Prawdopodobne przyczyny: premia ok. 20% za pakiet, wycena uznająca 50% nakładów w toku, kontrola dająca
mało ponad dywidendy (te dostają wszyscy), bezczynna gotówka przed kolejnym przejęciem. Automaty nie dochodzą do
tanich przejęć od inwestorów w potrzebie ani nie sprzedają firm po poprawie. To temat CORP-02.

## Rywale

W pierwszych 4 tygodniach (2 światy) kupna rozkładają się na 14,5 spółek wobec 10 przy tych samych zasadach bez list
obserwowanych; 5 najpopularniejszych zbiera 66% zleceń zamiast 75%. W `world01` było 19 spółek — skupienie nadal
jest duże.

## Testy i wydajność

`typecheck` i build bez błędów; Vitest 285/285 (w tym 11 testów zamówień: harmonogram, priorytety, brak dostaw,
budżet, płynność, anulowanie, zmiana właściciela, zapis, księgowość, determinizm); Playwright 17/17, w tym pełny
łańcuch w przeglądarce (przejęcie → projekt → zamówienia → dostawy → ukończenie → zmiana spółki). Kariery
0.1.0–0.1.5 odtwarzają się identycznie.

Wydajność (48 spółek, 52 tygodnie): mediana 175 ms wobec 198 ms w `world01`, p95 285 / 261 ms, zapis 4,8 / 4,5 MB.
Szczegóły: `PERFORMANCE_REPORT.md`.

## Nie zrobiono / ograniczenia

- Trwały wzrost gospodarki (D-30) i przewaga właściciela (D-31).
- Zaliczki — świadomie brak (płatność przy odbiorze).
- Pojazdy w recepturze logistyki jako jedyny dodatkowy dostawca; brak zakupów zastępczych z wyboru gracza.
- Zamówienia na poziomie sektora, bez kontraktów z konkretną firmą (FIN-05).
- Wiadomość o przekroczeniu budżetu w praktyce rzadka: ceny ruszają się za mało, by wyczerpać 15% rezerwy.
- 520 tygodni tylko na jednym świecie; przebieg z aktywnym graczem: jeden świat, dwie strategie.
- Nikt nie ocenił przyjemności z gry; tylko Chromium.

## Następny krok

Playtest właściciela. Potem CORP-02 (na polecenie); przed WORLD-02 warto rozstrzygnąć D-29/D-30.
