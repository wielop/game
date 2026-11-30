# FIN-01 — siła finansowa (0.2.0)

## Wniosek

**Warstwa finansowa działa: banki, lokaty, kredyty, pożyczki prywatne, zastawy, niewykonanie, ranking perspektyw.**
**Daniny inwestorów nadal nie da się usunąć** — bankowość niemal nie zmienia przebiegu gospodarki, bo po pierwszym
roku nikt nie potrzebuje tyle kredytu, ile pieniędzy leży bezczynnie. `fin01` zachowuje daninę i jest domyślna w nowych
karierach.

## Co powstało

Opis: `FINANCIAL_SYSTEM_DESIGN.md`, `CREDIT_AND_COLLATERAL_DESIGN.md`.

- Union Bank i Sterling Capital na swoich dotychczasowych 750 tys. $; różne wymagania i ceny.
- Lokaty 13/26/52 tygodnie, z kolejką wypłat, gdy bankowi brakuje gotówki, i niewypłacalnością bez ratunku.
- Kredyty spółek (inwestycje, kapitał obrotowy, płynność), budów i inwestorów; jedna ocena dla gracza i rywali z
  podanymi powodami odmowy.
- Pożyczki prywatne: wniosek → oferta → przyjęcie; zarządy spółek bez właściciela proszą o pieniądze same.
- Zastawy na udziałach, egzekucja zmieniająca własność, rezerwy na straty, covenant dywidendowy.
- Dług w wycenie, kapitale księgowym, rankingu i rozbiciu majątku. Rywale z profilami finansowania.
- Ekrany Finansowanie i Perspektywy; zadłużenie w „Moje imperium”, Finansach i spółce. Zapis 11.

## Przykładowe kredyty (kariera bez gracza, seed `loans-1`, 156 tyg.: 17 umów, żadnej niewykonanej)

| Umowa | Kto → komu | Cel | Kwota · stopa · okres | Przebieg |
|---|---|---|---|---|
| L10-22 | Victor Crowe → Richard Hale | udziały (pożyczka prywatna) | 20 221 $ · 53,5% · 104 tyg. | spłacona, odsetki 10 922 $ |
| L15-28 | Union Bank → Camille Duval | udziały | 90 100 $ · 33% · 104 | spłacona, odsetki 18 583 $ |
| L49-73 | Union Bank → Apex Utilities | inwestycja spółki | 11 718 $ · 32,5% · 52 | spłacona, odsetki 2 234 $ |
| L63-100 | Union Bank → Camille Duval | udziały | 183 300 $ · 32,5% · 104 | spłacona, odsetki 50 198 $ |
| L110-220 | Sterling Capital → Richard Hale | udziały, zastaw m.in. 19 ud. Forge Industries | 134 900 $ · 55,5% · 104 | spłacane: 59 668 $ kapitału, 51 902 $ odsetek |

`npx tsx scripts/lab/loans.ts 156 1`.

## Eksperyment daniny

Warianty: A `eco13b`, B `fin01` (finanse + danina), C `fin01+noInvestors` (finanse bez daniny). Po 2 światy, te same
seedy, bez zleceń gracza. Indeksy: ostatnie 26 tygodni wobec tygodni 2–9; średnie z 2 światów.

| Miara | 52 tyg. A / B / C | 156 tyg. A / B / C | 520 tyg. A / B / C |
|---|---|---|---|
| Realna konsumpcja | 132 / 131 / 131 | 152 / 156 / 155 | 155 / 149 / **56** |
| w tym krajowa | 105 / 104 / 104 | 121 / 124 / 124 | 122 / 119 / **63** |
| Płace | 100 / 100 / 100 | 102 / 103 / 102 | 109 / 104 / **34** |
| Produkcja | 104 / 104 / 104 | 118 / 120 / 118 | 133 / 127 / **36** |
| Wykorzystanie mocy | 89 / 89 / 89% | 78 / 77 / 75% | 76 / 75 / **40%** |
| Udziały obracane / tydz. | 43 / 42 / 42 | 58 / 57 / 57 | 36 / 34 / 29 |

Po 10 latach, osobno dla obu światów:

| | A | B | C |
|---|---|---|---|
| Spółkotygodnie z zaległościami (całe 10 lat) | 0,1 / 2,2% | 1,6 / 6,2% | 32 / 22% |
| Spółki z zaległościami na końcu | 0 / 2 | 2 / 5 | 53 / 54 |
| Gotówka inwestorów | 25 / 26 mln $ | 24 / 27 | **59 / 55** |
| Gotówka zagranicy | 19 / 15 mln $ | 17 / 15 | **0,4 / 0,2** |

B nie jest lepszy od A: po 10 latach wypada w obu światach nieco słabiej w zaległościach, a różnice pozostałych miar
są w granicach rozrzutu seedów. Dwa światy nie dowodzą trwałej stabilności.

### Odpowiedzi na pytania zadania (warianty B i C)

| Pytanie | Wynik |
|---|---|
| Ile inwestorzy dobrowolnie lokują | 0,5–0,9 mln $ naraz; ogranicza to pojemność banków |
| Ile instytucje i inwestorzy pożyczają | B: 3,3 i 1,8 mln $ przez 10 lat; dług inwestorów najwyżej ok. 0,5 mln $ (1. rok), pod koniec 0–0,1 mln $ |
| Na co | **94–98% na zakup udziałów**; spółki i budowy 69 i 99 tys. $ (2–6%) |
| Czy pieniądze wracają do gospodarki produktowej | prawie nie: krajowe zakupy inwestycyjne ok. 48 tys. $ tygodniowo, nie więcej niż w A |
| Nowa kumulacja w bankach | nie: banki trzymają ok. 1,9–2,2 mln $ (start 1,5 mln $ własnych) |
| Nadmierne zadłużenie | nie: 0 niewykonanych kredytów w próbach |
| Zagranica finansuje eksport | B: tak (15–17 mln $); C: nie |
| Rezerwy i wypłaty lokat | wykonalne: żadna lokata nie czekała; kapitał banków po 10 latach 625–903 tys. $ |
| Lokaty a danina (B) | zmniejszyły pobraną daninę o ok. 6–7% (10,5 i 8,7 mln $ przez 10 lat wobec 153 i 116 mln $ zapłaconych — te same pieniądze płacone wielokrotnie) |

### Blocker

Bez daniny (C) w obu światach jak w ECO-13B: inwestorzy zbierają 55–59 z ok. 74 mln $, zagranica zostaje bez
pieniędzy, 53–54 spółki z zaległościami. **Przyczyna: brak popytu na kredyt.** Ci, którzy trzymają pieniądze, nie
muszą pożyczać; spółki finansują inwestycje z własnej gotówki; bank przyjmuje tylko tyle lokat, ile ma komu pożyczyć.
Pośrednictwo przy stałej ilości pieniądza nie tworzy ujścia dla oszczędności. Kreacji pieniądza, podatku ani
przymusowych wydatków nie wprowadzono. Możliwe kierunki (decyzja właściciela, D-37): trwały popyt na kredyt
(konsumencki, kontrakty, obligacje spółek na duże inwestycje), wydatki prywatne wszystkich inwestorów, podatek od
dochodu wydawany przez sektor publiczny.

## Strategie inwestora (156 tyg., 2 światy; majątek w tys. $ · miejsce z 16)

| Strategia | Świat 1 | Świat 2 | Wynik z finansowania | Przejęte |
|---|---|---|---|---|
| funkcja decyzyjna rywala (Voss) | 2227 · 7 | 3463 · 4 | +7 / +5 | 0 |
| pasywny portfel bez długu | 1688 · 13 | 1633 · 11 | 0 | 0 |
| agresywna dźwignia (maks. kredyt co kwartał) | 1694 · 12 | 1773 · 10 | −392 / −382 | 3 / 0 |
| finansowane przejęcia | 1845 · 13 | 1871 · 10 | −298 / −311 | 2 / 3 |
| budowa spółek z kredytem | 1212 · 13 | 1834 · 13 | −316 / −281 | 0 / 1 |
| pożyczkodawca (lokaty i pożyczki) | 1099 · 16 | 1225 · 15 | +31 / +19 | 1 / 0 |

Mediana rywali ok. 1,8–2,7 mln $. Automaty nie miały niewykonanych kredytów.

- **Kredyt nie poprawia wyniku sam z siebie.** Dźwignia daje o ok. 30–45% więcej dywidend niż portfel bez długu, ale
  odsetki i zakupy bez wyboru zjadają prawie całą różnicę.
- Sam pożyczkodawca zarabia mało: popyt na prywatne pożyczki jest mały, a gotówka w lokatach pracuje słabiej niż
  udziały.
- Automaty są proste; to nie miara dobrego gracza.

## Perspektywy (D-38): czy prognoza coś mówi

Jedna kariera (`scripts/lab/prospect-check.ts`), zmiana w 8 tygodni (cena i dywidendy):

| Tydzień | 10 najlepszych: prognoza → faktycznie | 10 najgorszych faktycznie | Mediana wszystkich faktycznie |
|---|---|---|---|
| 4 | 59% → 79% | 18% | 31% |
| 15 | 78% → 78% | 21% | 35% |
| 40 | 27% → 30% | −1% | 17% |
| 80 | 19% → 13% | −7% | 8% |
| 130 | 24% → 26% | −17% | 2% |

Ranking oddziela lepsze spółki od gorszych w tej próbie. Pokazuje też, że **w pierwszym roku udziały rosną bardzo
szybko** — znacznie szybciej niż kosztuje kredyt (31–56% rocznie). Wczesny kredyt pod dobre spółki może być zbyt
mocną strategią; ogranicza ją dziś głównie wymóg dochodu z dywidend. Do playtestu (D-39).

## Błędy znalezione w testach i naprawione

- Ekran Bilans wywracał grę, gdy w karierze był rozkaz bez spółki (lokata).
- **Od 0.1.8:** rywal mógł w tym samym tygodniu wystawić udziały w emisji i sprzedać je pakietem; następny tydzień nie
  dawał się rozliczyć. Podobnie rata kredytu mogła zabrać gotówkę obiecaną w ofercie. Teraz takie sprzedaże są
  odrzucane, a oferty bez pokrycia wycofywane. Starsze kariery bez tej sytuacji liczą się identycznie.
- Zastaw mógł objąć udziały z kontroferty powstałej w tym samym tygodniu.
- Banki traciły kapitał na lokatach bez kredytów (Sterling 710 → 123 tys. $ w 10 lat bez żadnej straty kredytowej).
  Lokaty idą teraz za kredytami, ich stopa za wykorzystaniem, koszty banku za portfelem. Wszystkie pomiary powyżej są
  po tej poprawce.

## Testy i wydajność

- `typecheck` i build bez błędów. **Vitest 369/369**, w tym 25 testów FIN-01 i 3 testy zgodności 0.1.9.
- **Playwright 26/26**, w tym 5 wymaganych ścieżek: kredyt inwestycyjny do spłaty, kredyt na udziały, udzielona
  pożyczka, lokata do zapadalności, niewykonanie z egzekucją.
- Jedna pełna regresja po ostatniej zmianie kodu silnika i interfejsu.
- Zmienione oczekiwania starych testów: domyślny balans `fin01`, schemat 11.
- Konfiguracja Playwrighta ma `--bypass-lock`, żeby testy nie wymagały zamknięcia gry na 4190.
- Wydajność (48 spółek, 52 tyg., jeden wątek): mediana 219 ms, p95 306 ms (`eco13b` w tym pomiarze 244 / 342 ms);
  zapis 6,0 MB (5,9 MB).

## Ograniczenia

- Każdy wariant to 1–2 światy; strategie tylko na 156 tygodni.
- Parametry banków (stopy, pokrycia, limity) przyjęte, strojone tylko w punkcie lokat; nie kalibrowano ich do
  rentowności.
- Brak zastawu gotówkowego i na majątku trwałym; zastaw tylko na udziałach.
- Spółki rzadko biorą kredyt, więc ścieżka „kredyt → popyt inwestycyjny” działa, ale ma mały wpływ.
- Rywale pożyczają głównie w pierwszych latach.
- Odsetki od kwoty czekającej w niewypłacającym banku nie rosną; upadłość banku i restrukturyzacja to FIN-13.
- Pożyczkodawca prywatny przejmujący zastaw może zdobyć kontrolę — celowo.
- Prognoza dźwigni rywali nie liczy ryzyka spadku cen.
- Nikt nie ocenił przyjemności z gry; tylko Chromium.

## Następny krok

Playtest właściciela. Dalsza rozbudowa zatrzymana (następne w kolejce: TIME-01).
