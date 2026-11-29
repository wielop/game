# Plan WORLD-01 — większy świat

> **Zrealizowane w 0.1.5** (`WORLD_01_REPORT.md`). Poniżej plan sprzed prac, dla historii. Następne: WORLD-02 —
> spółki jako część stanu (powstawanie i znikanie), rynek pierwotny, ewolucja świata; wydajność powyżej 100 spółek
> (klonowanie stanu, prognozy) i Web Worker.

Cel: ok. 40–50 spółek, 12 sektorów, 8 rywali; docelowo silnik na ponad 200 spółek i kilkudziesięciu inwestorów.
Dokument powstał przy CORP-01 z audytu kodu.

## Co dziś ogranicza skalę

| Ograniczenie | Gdzie | Co trzeba zrobić |
|---|---|---|
| Globalna lista `FIRMS` (95 użyć, 27 plików) | `config/world.ts` | świat jako wersjonowana konfiguracja (`WorldDefinition`) wskazywana przez balans/zapis; funkcje dostają listę firm ze świata |
| Sektory jako typ i stała `SECTOR_IDS` (60 użyć, 20 plików), `BySector` (73 użycia) | `types.ts`, solver, popyt, UI | sektor jako identyfikator tekstowy; rekordy po liście sektorów świata |
| Ręczna kolejność `PRODUCTION_ORDER`, `ESSENTIAL_SECTORS` | solver | wyliczać sortowaniem topologicznym grafu receptur; test braku cykli |
| Inwestorzy jako typ `INVESTOR_IDS` (4) i trzy osobowości | `types.ts`, `ownership.ts`, ranking, UI | lista inwestorów w scenariuszu; osobowość jako dane (szablon + losowe odchylenia z seeda) |
| Ręczne pozycje węzłów mapy | `EconomicNetwork.tsx` | układ z grafu sektorów, grupowanie i filtr |
| Kolory sektorów i inwestorów wpisane na sztywno (6 i 4) | `format.ts` | paleta + grupy; przy 12 sektorach etykiety, nie sam kolor |
| Budżet funduszu `/ FIRMS.length`, limit 40 zleceń, 30 udziałów/tydz. | `fund.ts`, `mkt01` | budżet i limit zależne od liczby spółek |
| Zdarzenia: stałe częstości na cel, `maxConcurrent` 3 | `dynamics.ts` | częstości i limit skalowane liczbą celów, żeby gracz nie tonął w zdarzeniach |
| Stały domyślny wybór spółki `'nord'` i scenariusze referencyjne | `App.tsx`, `scenarios.ts` | pierwsza spółka świata; stare scenariusze zostają ze starym światem |

Nowe moduły CORP-01 (`corp/`) liczą wszystko przez `profile()` i nie zakładają liczby sektorów ani spółek poza
iteracją po `FIRMS` i `SECTOR_IDS`. Receptury, płace, moce i wartość majątku są już **per spółka**, więc spółki
jednego sektora mogą się różnić.

## Wydajność (dziś ok. 55–110 ms na turę przy 12 spółkach i 3 rywalach)

- Najdroższe są prognozy AI: każdy rywal liczy kilka przebiegów całej gospodarki, a każdy przebieg rośnie ze spółkami.
  Przy 50 spółkach i 8 rywalach to rząd 10–20× więcej pracy — **główne ryzyko WORLD-01**.
- Kierunek: jedna wspólna prognoza bazowa i scenariusze na turę (informacje są publiczne), osobowość tylko waży
  wyniki; prognoza przyrostowa dla dotkniętych sektorów; rywale decydują o podzbiorze spółek (obserwowane).
- Aukcja jest tania (liniowo w liczbie zleceń); solver liniowy w spółkach × sektorach.
- `resolveTurn` klonuje stan przez JSON, a zapis rośnie liniowo: ok. 1,8 MB przy 12 spółkach → ok. 8 MB przy 50,
  ponad limit LocalStorage (ok. 5 MB). Potrzebne: krótsze okno historii, kompresja lub IndexedDB.

## Determinizm

Strumienie `rngFor(seed, cel, tydzień, identyfikator)` nie zależą od kolejności ani liczby podmiotów, więc dodanie
spółki nie przesuwa losów pozostałych. Zachować: iteracja w kolejności z definicji świata, remisy po
identyfikatorze, żadnych `Object.keys` jako źródła kolejności w nowych miejscach.

## Dynamiczna lista spółek

Stan już trzyma spółki, udziały i konta w słownikach po identyfikatorze. Do zmiany: `firmConfig()` czyta ze świata
gry; zapis przechowuje wersję świata; niezmienniki liczą udziały dla spółek ze stanu. Zakładanie i upadłość spółek
(poza zakresem) wymagają, by żaden moduł nie zakładał stałej listy w czasie gry.

## Bez sztucznej przewagi inwestorów

Więcej spółek i inwestorów oznacza więcej kapitału i okazji. Kapitał startowy, gotówkę funduszu, rynek zewnętrzny i
popyt końcowy skalować razem; limity (zlecenia, oferty, podaż funduszu) takie same dla gracza i AI; rywale nie mogą
dostać informacji, których gracz nie ma, ani większej liczby działań.

## Kolejność prac

1. `WorldDefinition` i przekazywanie jej przez silnik przy dzisiejszych 12 spółkach (testy zgodności bez zmian).
2. Sektory dynamiczne i sortowanie topologiczne.
3. Wspólna prognoza AI i pomiar wydajności na sztucznym świecie 200 spółek.
4. Zapis: IndexedDB/kompresja.
5. Nowa zawartość: sektory, spółki, rywale; układ mapy i listy z filtrami.
