# WORLD-02 — stwórz swoje imperium (0.1.8)

## Wniosek

Świat rośnie: gracz i rywale zakładają spółki z prawdziwą budową, emitują udziały, debiutują na giełdzie i ogłaszają
wezwania. **Proste strategie przejęć i zakładania firm nadal przegrywają z rywalami.**

## Co powstało

- **Przejęcia:** wezwania z depozytem i warunkami, premia funduszu zależna od sytuacji, po przejęciu zarząd działa
  dalej (właściciel zabiera wybrane obszary).
- **Nowe spółki:** kreator, rundy założycielskie, budowa z zamówień ECO-13A, start jako spółka prywatna, świat o
  zmiennej liczbie firm (`COMPANY_FOUNDATION_DESIGN.md`).
- **Udziały:** zmienna liczba, emisje z pierwszeństwem, debiuty (`PRIMARY_MARKET_DESIGN.md`).
- **Rywale:** zakładają spółki, dołączają do rund, zapisują się na emisje, debiutują, ogłaszają wezwania.
- Interfejs: „Rozwój biznesu”, wezwania i emisje na rynku, spółki w budowie i prywatne, nowi producenci w
  „Konkurencji”. Balans `world02`, schemat 9; kariery 0.1.0–0.1.7 identyczne jak wcześniej.

Poprawka po playteście: „brak surowców” miało co tydzień 92% spółek (w 4 na 5 przypadków brak < 1% planu z
zaokrągleń przy podziale dostaw; widziały to też zarządy). W `world02` liczy się brak od 2% planu (zostaje ok. 16%
spółkotygodni, mediana braku ok. 10%), a komunikat podaje towar i skalę.

## Przykład nowej spółki (seed `found`)

„Polna Spiżarnia”, mała spółka spożywcza, 161 200 $ od jednego założyciela. Budowa 8 tygodni z dostawami od
krajowych producentów i sprzętem z zagranicy, start w 10. tygodniu; ok. 5,5 jedn./tydz., udział w rynku 5,7%, zysk
operacyjny ok. 1,8 tys. $ tygodniowo (plan szacował 2,5 tys.). W tym samym badaniu spółka budowlana rywala za ok.
198 tys. $ była po roku warta ok. 400 tys. $ — opłacalność mocno zależy od sektora i chwili.

## Gospodarka: `corp02` → `world02`

| Miara | 52 tyg. (po 2 światy) | 156 tyg. (`corp02` 2, `world02` **1** świat) |
|---|---|---|
| Realna konsumpcja (indeks) | 103,4 → 101,3 | 94,1 → 94,3 |
| Płace | 95,7 → 93,7 | 85,4 → 82,7 |
| Wykorzystanie mocy | 89,6 → 88,4% | 85,6 → 80,9% |
| Moce wobec startu (48 firm) | 100,5 → 103,9% | 107,0 → 109,6% |
| Spółki w gospodarce | 48 → 50 | 48 → 56 |
| Założone / porzucone | 2 / 1 | 8 / 0 |
| Nowe spółki ze stratą | 0 | 2 |
| Średni czas od założenia do startu | 4,5 tyg.* | 10,7 tyg. |
| Udane wezwania | 6 | 43 |
| Udane emisje / pozyskany kapitał | 1 / 20 tys. $ | 6 / 127 tys. $ |
| Spółki kontrolowane przez rywali | 6 → 4 | 25,5 → 28 |
| Spółki z zaległościami | 0,5 → 0 | 0,5 → 1 |

\* Zaniżone: skrypt uśrednia także świat, w którym nic nie uruchomiono (jako 0). Mała budowa trwa co najmniej
8 tygodni. Miary makro liczone dla 48 spółek startowych. Próby są bardzo
małe; przebiegu dziesięcioletniego nie wykonano.

## Strategie inwestora (automaty; liczone przed poprawką o brakach surowców)

Majątek w tys. $ · miejsce z 16.

| Strategia | 52 tyg., 3 światy | 156 tyg., 2 światy |
|---|---|---|
| Pasywny portfel (`world02`) | 295 / 484 / 674 · 13, 16, 15 | 2231 / 1496 · 8, 16 |
| Przejęcia pakietem, 0.1.7 (`corp02`) | 159 / 433 / 606 · 16, 16, 16 | 887 / 1257 · 16, 16 |
| Przejęcia pakietem, domyślny zarząd (`world02`) | 231 / 433 / 628 · 16, 16, 16 | 1495 / 1201 · 15, 16 |
| Przejęcia wezwaniami | 167 / 468 / 667 · 16, 16, 15 | 725 / 960 · 16, 16 |
| Zakładanie spółek | 197 / 582 / 619 · 16, 16, 15 | 778 / 933 · 16, 16 |
| Wezwania i zakładanie | 296 / 433 / 580 · 13, 16, 16 | 752 / 466 · 16, 16 |

Mediana rywali po 3 latach: 2,1–2,9 mln $.

- Domyślny zarząd pomaga przejęciom trochę, nie zawsze (nie rozdzielono tego wpływu od nowej premii funduszu).
- Wezwanie daje kontrolę od 2. tygodnia, ale automat płaci 18% premii i na tym traci.
- Automat zakładający spółki bierze 100% udziałów, nie debiutuje i nie sprzedaje; kapitał leży w budowie bez zysku.
- Żadna strategia nie gwarantuje przewagi; przyczyn nie sprawdzono osobnymi wariantami (D-34).

## Wydajność

48 spółek: mediana 276 ms, p95 377 ms (cel ≤ 300 / < 500 spełniony). `PERFORMANCE_REPORT.md`.

## Testy

`typecheck` i build; Vitest 313 testów (312 przeszło w pełnym przebiegu; jeden o tempie przejęć rywali dostosowany
do nowych zasad i powtórzony). Playwright: 20 scenariuszy przeszło przed ostatnimi poprawkami (alarm o surowcach,
zapis gospodarki w tygodniu startu spółki); **po nich pełnego przebiegu nie powtórzono** na życzenie właściciela.

## Ograniczenia

- Limit techniczny 24 nowych spółek i 2 przedsięwzięć na założyciela.
- Bez bankructw: nierentowne nowe spółki zostają; status „nieaktywna” nie istnieje.
- Dopłata do budowy tylko od kontrolującego lub założyciela; jedna emisja i jedno wezwanie na spółkę naraz.
- Po wydaniu zapisy z roboczych wersji 0.1.8 mogą zachowywać się inaczej.
- Wydajność przy 100 spółkach: mediana 0,63 s, p95 0,89 s (Web Worker nie wdrożony).
- Gospodarka nadal długookresowo poniżej startu (ECO-13B).

## Następny krok

Playtest, potem ECO-13B na polecenie właściciela.
