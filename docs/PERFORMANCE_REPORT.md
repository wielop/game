# Wydajność — WORLD-01 (0.1.5)

`npx tsx scripts/lab/perf.ts <12|24|48|100|200> [tygodnie]`, Node 22, jeden wątek, WSL2, seed `perf`, bez zleceń
gracza. Jeden przebieg na rozmiar — liczby orientacyjne (±20%).

| Spółki | Inwestorzy | Tygodnie | Tura średnio | Mediana | p95 | Sterta | Zapis | Zapisywanie* | Wczytanie* |
|---|---|---|---|---|---|---|---|---|---|
| 12 (`corp01`) | 4 | 52 | 31 ms | 26 ms | 50 ms | 58 MB | 1,7 MB | 82 ms | 76 ms |
| 24 (syntetyczny) | 16 | 52 | 49 ms | 48 ms | 61 ms | 57 MB | 2,1 MB | 93 ms | 93 ms |
| **48 (`world01`)** | 16 | 52 | 184 ms | **196 ms** | 253 ms | 69 MB | 4,5 MB | 189 ms | 206 ms |
| 100 (syntetyczny) | 16 | 26 | 435 ms | 433 ms | 553 ms | 76 MB | 6,3 MB | 267 ms | 287 ms |
| 200 (syntetyczny) | 16 | 26 | 2238 ms | 2193 ms | 2875 ms | 134 MB | 15,5 MB | 623 ms | 697 ms |

\* serializacja i weryfikacja w silniku, bez zapisu do IndexedDB. Światy 24/100/200 to testy techniczne (te same
spółki, przeskalowane lub powielone), nie światy do gry.

**Cel (mediana < 500 ms przy 48 spółkach) spełniony.** W przeglądarce tydzień trwa dłużej niż w Node (rząd 0,3–0,6 s
z zapisem i rysowaniem); podczas liczenia gra pokazuje komunikat „Rozliczam tydzień…”.

## Najdroższe funkcje (48 spółek, 40 tygodni, czas własny)

| Funkcja | Udział |
|---|---|
| zlecenia i negocjacje AI (`capital/investor.ts`) | 12,7% |
| `profile` (`corp/profile.ts`) | 12,1% |
| rozliczenie tygodnia (`turn.ts`) | 11,8% |
| odśmiecanie pamięci | 6,3% |
| `holding` (`exchange.ts`) | 6,1% |
| niezmienniki liczbowe | 5,6% |
| prognoza (`forecast.ts` + solver produkcji) | ok. 12% |

## Co przyspieszyło

Jedna współdzielona prognoza na tydzień i zestaw wstrząsów, wspólny horyzont, przegląd jednej kontrolowanej spółki
na tydzień, krótsza księga i historia decyzji.

## Granice

- Powyżej ok. 100 spółek koszt rośnie szybciej niż liniowo; 200 spółek to ponad 2 s na turę.
- Następne kroki (WORLD-02): zapamiętywanie `profile` w obrębie tury, zastąpienie klonowania przez JSON,
  Web Worker, rywale decydujący o podzbiorze obserwowanych spółek.
- Pamięć mierzona próbkami sterty po turze, bez szczytów wewnątrz tury.

## ECO-13A (0.1.6)

Ten sam pomiar (48 spółek, 16 inwestorów, 52 tygodnie), oba balanse na kodzie 0.1.6:

| Balans | Średnio | Mediana | p95 | Sterta | Zapis | Zapisywanie | Wczytanie |
|---|---|---|---|---|---|---|---|
| `world01` | 191 ms | 198 ms | 261 ms | 71 MB | 4,5 MB | 210 ms | 207 ms |
| `eco13` | 189 ms | 175 ms | 285 ms | 67 MB | 4,8 MB | 229 ms | 251 ms |

Zamówienia inwestycyjne nie zmieniają istotnie czasu tury; zapis rośnie o ok. 0,3 MB. Czasy tur z równoległych
symulacji ekonomicznych (do 900 ms) pochodzą z obciążonej maszyny i nie są pomiarem wydajności. Tabele wyżej
dotyczą `world01` z 0.1.5. `perf.ts 48` mierzy teraz `eco13` (`BALANCE=world01` dla poprzedniego).

## CORP-02 (0.1.7)

48 spółek, 16 inwestorów, 52 tygodnie, oba balanse na kodzie 0.1.7, jeden przebieg:

| Balans | Średnio | Mediana | p95 | Sterta | Zapis | Zapisywanie | Wczytanie |
|---|---|---|---|---|---|---|---|
| `eco13` | 188 ms | 182 ms | 276 ms | 70 MB | 4,8 MB | 206 ms | 211 ms |
| `corp02` | 287 ms | 300 ms | 447 ms | 68 MB | 4,9 MB | 208 ms | 225 ms |

Konkurencja kosztuje ok. 65% czasu tury (przydział zamówień dla każdego kupującego, także w prognozach AI). Cel
(mediana < 500 ms) spełniony; powyżej 48 spółek trzeba będzie to zoptymalizować przed WORLD-02: pamiętanie wag w
obrębie tury, tańsza prognoza, Web Worker.

## WORLD-02 (0.1.8)

Profilowanie: majątek inwestora liczony raz na widok, profil spółki zapamiętany dla danych poziomów modernizacji,
szybsza kontrola liczb. Bez zmian reguł (starsze kariery identyczne). Po jednym przebiegu:

| Balans / świat | Tygodnie | Mediana | p95 | Zapis |
|---|---|---|---|---|
| `corp02`, 48 (kod 0.1.7) | 52 | 300 ms | 447 ms | 4,9 MB |
| `corp02`, 48 (kod 0.1.8) | 52 | 239 ms | 341 ms | 4,9 MB |
| `world02`, 48 | 52 | 276 ms | 377 ms | 5,1 MB |
| `world02`, 75 (syntetyczny) | 26 | 276 ms | 429 ms | 4,7 MB |
| `world02`, 100 (syntetyczny) | 26 | 631 ms | 894 ms | 7,3 MB |

Pomiary sprzed poprawki o brakach surowców. Cel dla 48 spółek spełniony. Powyżej ok. 75 spółek koszt rośnie szybko
(D-36); 200 spółek nie mierzono.


## ECO-13B (0.1.9)

48 spółek, 52 tygodnie, jeden wątek (`BALANCE=eco13b npx tsx scripts/lab/perf.ts 48 52`): mediana 249 ms, p95 334 ms,
zapis 5,9 MB, wczytanie 255 ms; `world02` w tym samym pomiarze 244 / 373 ms i 5,2 MB.

## FIN-01 (0.2.0)

48 spółek, 52 tygodnie, jeden wątek (`BALANCE=fin01 npx tsx scripts/lab/perf.ts 48 52`): mediana 219 ms, p95 306 ms,
zapis 6,0 MB, wczytanie 248 ms; `eco13b` w tym samym pomiarze 244 / 342 ms i 5,9 MB.

## FIN-05 (0.2.1)

48 spółek, 52 tygodnie, jeden wątek (`BALANCE=fin05 npx tsx scripts/lab/perf.ts 48 52`): mediana 266 ms, p95 400 ms,
zapis 6,3 MB, wczytanie 289 ms; `fin01` w tym samym pomiarze 229 / 329 ms i 6,0 MB.
