# FIN-07 — rynek wierzytelności (0.2.2)

## Wniosek

**Mechaniki działają i są spójne księgowo**: dług można sprzedać, płatności i zastaw idą za wierzycielem, dostawy
można zapłacić później, fakturę sfinansować, a spółkę w kłopotach ratować pożyczką. **W zwykłej karierze rynek jest
jednak mały, a w gospodarce prawie nic nie zmienia**: spółki mają dużo gotówki, więc nie sprzedają faktur, i prawie
nikt nie przestaje płacić. Inwestor-finansista zarabia, ale wielokrotnie mniej niż właściciel udziałów. Danina
zostaje.

Opis: `DEBT_MARKET_DESIGN.md`, `FACTORING_DESIGN.md`. Uwaga z playtestu o rywalach: `PLAYTEST_002.md`,
`RIVAL_DIAGNOSTICS.md`, `AI_01A_DIRECTION.md` (bez implementacji).

## Co powstało

- Wspólny widok wierzytelności na istniejących `Loan` i `ContractClaim`; nowy rodzaj: faktura.
- Rynek wtórny: oferty sprzedaży, wiążące oferty zakupu z depozytem, kontroferty; sprzedaż kredytów przez banki.
- Księgi kupionych długów (koszt, zwrot kosztu, wynik); ranking liczy je najwyżej po koszcie.
- Odroczone płatności 2/4/8 tygodni z limitami kredytu kupieckiego; faktoring bez regresu (bank od ręki albo oferta).
- Finansowanie ratunkowe z rozpoznaną potrzebą i zapisem, na co poszły pieniądze.
- Egzekucja z dopłatą nadwyżki zabezpieczenia; jawne pierwszeństwo płatności.
- Zarządy i rywale używają nowych poleceń; ekran **Wierzytelności** (9 działów, filtry, trzy scenariusze).
- Balans `fin07` (domyślny), schemat zapisu 13. `fin05` i starsze bez zmian: przebiegi `fin05` (80 tyg., 2 seedy) i
  `fin01` (40 tyg.) dają identyczny skrót stanu jak przed FIN-07.

## Przykładowe transakcje

| Skąd | Transakcja | Przebieg |
|---|---|---|
| kariera `w-1`, t105 | Union Bank → Nadia Brandt: kredyt Sophii Mercer, saldo 99 038 $ za 100 990 $ | do t130 wpłynęło 39 358 $, wynik +13 866 $ |
| kariera `w-1`, t109 | Union Bank → Nadia Brandt: kredyt Oscara Lindqvista, 91 673 $ za 93 479 $ | spłacony: 100 167 $, wynik +6 688 $ |
| kariera `w-1`, t116 i t122 | Sterling Capital → Arthur Sterling (196 463 $ za 194 742 $), potem → Oscar Lindqvist (183 788 $ za 185 974 $) | odsprzedaż na rynku wtórnym |
| test w przeglądarce | faktura Atlas Steel wobec Ironstone, 6 835 $ za 4 tyg.; Union płaci 6 661 $ (−2,6%), Sterling 6 601 $ (−3,4%) | sprzedana, odbiorca zapłacił nabywcy |
| kryzys `w-3` | ratunek: Sterling Capital → Nord Energy 239 122 $ na 62,5% | zapłacono dotąd 286 533 $ (kapitał z odsetkami) |
| kryzys `w-3` | ratunek: Oscar Lindqvist → Quantum Electronics 32 846 $ na 63% | **niewykonany, nic nie wróciło** |

## Gospodarka: zwykła kariera bez gracza (4 światy, 156 tyg.)

Indeksy: ostatnie 26 tygodni wobec tygodni 2–9; kwoty to średnie na świat.

| Miara | fin05 | fin07 |
|---|---|---|
| Produkcja (światy) | 126 · 118 · 132 · 116 | 123 · 120 · 134 · 117 |
| Realna konsumpcja | 159 · 149 · 163 · 155 | 154 · 152 · 166 · 157 |
| Niezaspokojone zamówienia | 2,17% | 2,17% |
| Spółkotygodnie z zaległościami / ze stratą | 0,01% / 0,51% | 0,02% / 0,47% |
| Gotówka spółek / inwestorów, mln $ | 8,97 / 5,00 | 9,04 / 5,16 |
| Gotówka / kapitał banków, mln $ | 1,91 / 1,65 | 1,87 / 1,55 |
| Kredyty spółek (średnio), tys. $ | 4 | 9 |
| Kredyty udzielone / niewykonane | 17 / 0 | 15 / 0 |
| Faktury (liczba / wartość) | — | ok. 1 140 / 6,4 mln $ |
| Faktury po terminie | — | 0 |
| Transakcje długami (światy) | — | 9 · 5 · 5 · 15; ok. 609 tys. $ |
| z tego pieniądze trafiające do spółek | — | **0** |
| Cena / saldo sprzedanych kredytów | — | 99,2% |
| Wynik nabywców dotąd / straty | — | +97 tys. $ / 0 |

**Długi przebieg (1 świat, 260 tyg.):** produkcja 141 / 140; 2 966 faktur, jedna po terminie, żadna stracona; 14
transakcji, w tym 3 faktury kupione przez banki (21 tys. $ dla spółek); gotówka inwestorów 11,2 / 11,6 mln $.

## Scenariusz kryzysowy (kontrolowany, nie występuje w grze)

W 26. tygodniu co czwarta spółka traci 97% gotówki i dostaje 20 tys. $ zaległych kosztów
(`scripts/lab/debt-shock.ts`). 4 światy, 78 tygodni.

| Miara | fin05 | fin07 |
|---|---|---|
| Produkcja (światy) | 98 · 104 · 113 · 106 | 97 · 105 · 94 · 108 |
| Realna konsumpcja | 125 · 132 · 147 · 138 | 124 · 134 · 116 · 139 |
| Zaległości / straty / niezaspokojone | 3,22% / 2,66% / 3,43% | 4,04% / 3,26% / 4,49% |
| Niewykonane kredyty (razem) | 0 | 1 |
| Wnioski ratunkowe → kredyty ratunkowe | — | 127 → 15 |
| Transakcje długami (w tym faktury) | — | 19 (2) |

**`fin07` wypada tu gorzej w jednym z czterech światów, w trzech podobnie. Przyczyny nie ustalono**, a 4 światy (o
różnych drogach przed wstrząsem) to za mało na wniosek w którąkolwiek stronę. Pierwsza wersja miała błąd projektowy:
zarząd bez ratunku tracił zwykły kredyt płynnościowy z `fin05`; po przywróceniu świat `w-3` poprawił się z 85 do 94.

## Strategie gracza (start 250 tys. $; tys. $, 3 światy; miejsce z 16)

| Strategia (`debt-strategies.ts`) | 52 tyg. | 156 tyg. | Miejsce | Uwagi (156 tyg.) |
|---|---|---|---|---|
| trzymanie gotówki | 250 | 250 · 250 · 250 | 16 | |
| pasywne udziały, `fin07` | 813 · 710 · 736 | 1730 · 1477 · 1741 | 14–15 | |
| pasywne udziały, `fin05` | 826 · 688 · 756 | 1702 · 1279 · 1750 | 14–16 | |
| pożyczki, `fin07` | 278 · 284 · 290 | 368 · 345 · 427 | 16 | żadnego niewykonania |
| pożyczki, `fin05` | 281 · 273 · 293 | 344 · 340 · 393 | 16 | |
| zdrowe wierzytelności | 279 · 303 · 290 | 436 · 407 · 445 | 16 | 13–17 zakupów, wynik +175–227 tys. $, strat 0 |
| faktoring · zagrożone · ratunek | 250 | 250 | 16 | **nie było czego kupić ani kogo ratować** |

Pod wstrząsem (104 tyg.): pożyczki 293 · 346 · 351; zdrowe wierzytelności 359 · 445 · 407; ratunek 303 · 313 · 325
(3–6 pożyczek, odsetki 53–75 tys. $, bez strat gracza); zagrożone 250 · 275 · 250 (2 zakupy w jednym świecie,
+25 tys. $); faktoring 250 (0 zakupów — banki biorą nieliczne oferty). Proste automaty, trzy światy: **nie jest to
dowód o opłacalności strategii**. Wyniki zwykłej kariery policzono przed poprawką kredytu ratunkowego; cztery światy
kontrolne dały po niej identyczne wyniki.

## Obieg kapitału (§20)

| Pytanie | Odpowiedź z pomiaru |
|---|---|
| Czy ułatwia finansowanie spółek? | W zwykłej karierze nie widać; w kryzysie powstają kredyty ratunkowe |
| Czy przyspiesza obrót kapitału? | Brak dowodów |
| Czy poprawia płynność dostawców? | Nie mierzalnie; nikt nie musi faktorować |
| Czy tworzy zastosowania gotówki? | Małe: ok. 0,6 mln $ transakcji w 3 lata przy 5 mln $ gotówki inwestorów |
| Czy ogranicza potrzebę kredytu bankowego? | Nie widać |

Sprzedaż długu między inwestorami i bankami (prawie cały wolumen) nie dokłada pieniędzy gospodarce realnej. Wariantu
bez daniny nie liczono: mechanika, która prawie nie przenosi pieniędzy do spółek, nie zastąpi ujścia oszczędności.
**D-37 otwarte, danina bez zmian.**

## Testy i wydajność

- `typecheck` i build bez błędów. Końcowa regresja po ostatniej poprawce: **Vitest 428/428, Playwright 37/37**.
- Nowe: 27 testów silnika (`fin07.test.ts`), 5 wymaganych ścieżek w przeglądarce (`debt.spec.ts`). Zmienione
  oczekiwania starych testów: domyślny balans `fin07`, schemat 13.
- Wydajność (48 spółek, 52 tyg.): mediana 301 ms, p95 445 ms (`fin05`: 258 / 369); zapis 6,38 MB (6,34).
- 47 symulacji i 23 powtórzonych po poprawce, bez błędów niezmienników.

## Błędy znalezione i naprawione w trakcie

- Zarządy nie proponowały odroczenia, więc faktury nie powstawały.
- Rywale lokowali gotówkę, zanim obejrzeli oferty długów.
- Scenariusz niekorzystny zabezpieczonego długu pokazywał zerową stratę.
- Potrzebę ratunkową rozpoznawano u spółek z samymi drobnymi zaległościami i dużą gotówką.
- Zarząd bez kredytu ratunkowego tracił zwykły kredyt płynnościowy.
- Tabela rynku ucinała przycisk szczegółów.

## Ograniczenia

- Rynek faktur i długów zagrożonych w zwykłej karierze jest praktycznie pusty; faktoring ma sens głównie dla
  spółek gracza i w kryzysie.
- Kredyty ratunkowe są bardzo drogie (ponad 60% rocznie); z wniosków zarządów niewiele kończy się pożyczką.
- Wagi scenariuszy wyceny nie są skalibrowane (prawie brak naturalnych niewykonań, więc nie ma na czym).
- „Wydano na” przy ratunku to kolejność przypisania płatności; pieniądz jest zamienny i zwykle dominują płace i surowce.
- Para inwestorów może wzajemnymi sprzedażami podnieść łączny wynik do wartości pierwotnego wierzyciela (nie wyżej).
- Oferty są technicznie we wspólnym widoku; interfejs i komputer czytają tylko własne.
- Zaległe koszty stałe z następnego tygodnia mogą przegrać z wymagalnymi długami kontraktowymi (kolejność jak w
  FIN-05).
- Symulacje: 4 światy, długi przebieg 1 świat (5 lat zamiast planowanych 10), strategie 3 światy.
- Nikt nie ocenił przyjemności z gry; tylko Chromium.

## Decyzje do rozstrzygnięcia

D-37 danina · D-39 kompleksowy balans CORE (obowiązkowy) · D-41 wycena przy wzajemnych sprzedażach · D-42 kolejność:
AI-01A (wysoki priorytet), balans CORE, FIN-13 · D-43 czy spółki mają trzymać mniej gotówki, żeby kredyt kupiecki,
faktoring i ratunek miały znaczenie.

## Następny krok

Dalsza rozbudowa zatrzymana. Prompt właściciela do AI-01A lub FIN-13.
