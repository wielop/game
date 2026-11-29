# Dziennik decyzji

Kolejność ważności dokumentów: `CODEX_SPEC.md` → polecenie startowe właściciela → prompt główny.
Pliki referencyjne w katalogu głównym nie są modyfikowane (`stress_test.py` nadpisuje swój CSV,
dlatego testy korzystają z kopii w `tests/fixtures/`).

## Wykryte sprzeczności i luki

| # | Problem | Rozstrzygnięcie |
|---|---|---|
| S-01 | Prompt: docelowo 32 tury i 5 rywali; M1: 12 tygodni i 3 rywali. | M1: 12 tygodni, 3 rywali (Kane, Voss, Crowe). |
| S-02 | Prompt główny: „M0 → M1 → M2”; polecenie startowe: „M0, potem M1”; specyfikacja: „zatrzymaj się po pierwszym grywalnym wycinku”. | Zatrzymane po M1. Kryteria akceptacji 7 (kontrakty i finansowanie) i bankructwo z kryterium 9 należą do M2. |
| S-03 | `stress_test.py` liczy tylko dodatnią presję cenową; specyfikacja dodaje dyskonto nadpodaży (−0,5). | Wdrożone obie gałęzie. Dyskonto w praktyce nie występuje (patrz BALANCE_REPORT, F-07). |
| S-04 | „Cena–czas z losowaniem remisów” wobec zleceń równoczesnych bez limitów cen. | Rozliczenie równoczesne: najpierw sprzedaże, potem zakupy; nadmiar popytu dzielony proporcjonalnie, pojedyncze reszty losowane z seeda. |
| S-05 | „Amortyzacja 2% majątku początkowego/turę” — początek tury czy gry? | Saldo z początku tury (degresywnie). |
| S-06 | „Poślizg 0,5% na udział powyżej pięciu” — dla całego zlecenia czy krańcowo? | Krańcowo: k-ty udział płaci 2% + 0,5%·max(0, k−5). Liczone łącznie na inwestora, spółkę i tydzień (jedno zlecenie handlowe na spółkę). |
| S-07 | „Oznaczaj pakiety mniejszościowe dyskontem” — a większościowe? | Wszystkie pakiety wyceniane po cenie sprzedaży jednym blokiem. Otwarte: D-09. |
| S-08 | Prompt wymienia też politykę cenową, konserwację, rozbudowę mocy i gromadzenie zapasów; specyfikacja: „konserwacja później”. | M1: dwie dźwignie kontroli — dywidendy i limit produkcji. |
| S-09 | Elastyczność popytu na transport gospodarstw nie jest podana. | 0 (popyt sztywny). |
| S-10 | „Produkcja topologiczna” a limit gotówki firmy. | Plan firmy ograniczany gotówką przed zakupami; płatności zaokrąglane w dół, rezerwacja w górę. |

## Parametry i reguły dodane poza specyfikacją

Specyfikacja ich nie określała. Wszystkie są w `src/engine/config/`.

| # | Parametr | Wartość | Uzasadnienie |
|---|---|---|---|
| P-01 | Wahania popytu końcowego z seeda (`demandNoise`) | ±4% w scenariuszu gry, 0 w referencji | Seed miał coś zmieniać, a prognozy być niepewne. **Zmierzony wpływ jest znikomy** (tabela niżej). |
| P-02 | Dywidendy zarządów autonomicznych | 25% nadwyżki ponad rezerwę, tygodniowo | Zarządy mają działać same; udziałowiec widzi dochód. |
| P-03 | Rezerwa gotówki firmy | 2 tygodnie pełnych kosztów | „Dywidendy tylko z wolnej gotówki”. |
| P-04 | Polityki właściciela | dywidendy 0 / 25 / 100% nadwyżki; produkcja 50 / 75 / 100% | Minimalne dźwignie kontroli. |
| P-05 | Wyłączenie nieopłacalnej produkcji | gdy cena ≤ koszt zmienny | Zarząd nie produkuje ze stratą na jednostce. |
| P-06 | Tolerancja niedoboru | 0,001 jednostki | Szum zaokrągleń nie może ruszać cen. |
| P-07 | Estymata startowa EBITDA | spokojny tydzień przy cenach bazowych, powtórzony 4× | Specyfikacja: „uwzględnij estymatę otwarcia”. |

### P-01: przed i po (100 seedów)

| Pomiar | bez wahań | ±4% |
|---|---|---|
| Gracz wydarzeń, średnia | 486,3 tys. | 485,1 tys. |
| Eleanor Voss (gracz pasywny), średnia | 416,7 tys. | 415,8 tys. |

Wniosek: parametr prawie nic nie daje. Do decyzji: zwiększyć, usunąć albo zastąpić losowanymi wydarzeniami (D-02).

### P-02: przed i po (100 seedów, `STANDARD_PAYOUT=0`)

| Uczestnik | bez dywidend 25% | z dywidendami |
|---|---|---|
| Zdywersyfikowany | 344,8 | 358,8 |
| Dywidendowy | 352,6 | 393,9 |
| Gracz wydarzeń | 440,1 | 485,1 |
| Analityk | 362,5 | 450,3 |
| Kane / Voss / Crowe (gracz pasywny) | 353 / 394 / 381 | 379 / 416 / 396 |

(tys. $) Dywidendy podnoszą wyniki, bo zamieniają wycenę objętą dyskontem sprzedaży w gotówkę do reinwestycji.
Przełącznik wyłącza też „standardową” politykę właściciela.

## Decyzje techniczne

| # | Decyzja |
|---|---|
| T-01 | Pieniądze: całkowite centy. Ilości: całkowite mikrojednostki (10⁻⁶). Receptury w promilach. Podziały metodą największych reszt. |
| T-02 | Losowość bez stanu: `rngFor(seed, cel, tydzień, …)`. Podgląd i zapis nie przesuwają przyszłości. |
| T-03 | `exp`/`ln` własne (`engine/math.ts`), żeby powtórki zgadzały się między przeglądarkami. Wyniki symulacji po zmianie identyczne. |
| T-04 | Jeden solver produkcji dla tury, prognoz AI i symulatora gracza. |
| T-05 | AI dostaje wyłącznie `PublicView` i seed własnego błędu oceny (pochodna seeda, nie niesie informacji o świecie). |
| T-06 | Zapis: pełny stan + przygotowane zlecenia + suma kontrolna w LocalStorage; wczytanie sprawdza niezmienniki. Suma kontrolna wykrywa uszkodzenia, nie jest zabezpieczeniem przed oszustwem. |
| T-07 | Błąd niezmiennika przerywa cały tydzień; stan sprzed tury pozostaje. |

## Strojenie AI (nie jest parametrem ekonomii)

Pierwsza wersja rywali trzymała bezczynnie gotówkę i nie przenosiła kapitału do wyraźnie lepszych okazji.
Dodano motyw rotacji portfela, zakup mniejszych bloków, gdy większy się nie mieści, bonus za kontrolę zależny
od osiągalności i zmieniono progi/rezerwy Voss i Crowe'a. Średnie majątki rywali przy pasywnym graczu:

| | przed | po |
|---|---|---|
| Kane | 335 tys. | 379 tys. |
| Voss | 416 tys. | 416 tys. |
| Crowe | 370 tys. | 396 tys. |

## Otwarte decyzje właściciela

| # | Pytanie | Rekomendacja |
|---|---|---|
| D-01 | Każda aktywna strategia mocno zarabia (nawet losowa +32%). Obniżyć rentowność (wyższy mnożnik wyceny, podatek, konserwacja jako wydatek), czy zostawić? | Przed M2 **koniecznie** — inaczej dźwignia będzie darmowym pieniądzem. Zacząć od testu mnożnika 30–50× i obowiązkowej konserwacji. |
| D-02 | Kryzys jest zawsze ten sam. | Losować spółkę, skalę, termin; dopuścić fałszywe alarmy. |
| D-03 | Wycena z 4-tygodniowej średniej daje przewidywalne odbicie po naprawie. | Fundusz rynku powinien częściowo wyceniać publiczne informacje albo reagować kursem na popyt. |
| D-04 | Kontrola się nie opłaca. | Dać jej realną wartość: kontrakty między własnymi spółkami (M2), rozbudowa mocy, polityka cenowa. |
| D-05 | Scarcity w niedoborze daje całemu łańcuchowi ponadnormatywne zyski. | Rozważyć wyższą elastyczność popytu lub silniejsze koszty przestoju. |
| D-06 | Huty i budownictwo stoją na progu majątkowym i nie płacą dywidend. | Sprawdzić próg 0,55 i rezerwę 2 tygodni. |
| D-07 | Gotówka znika w funduszu rynku i firmach (fundusz 2,0 → 4,0 mln). | Ustalić, jak fundusz oddaje pieniądz do obiegu. |
| D-08 | Konkurencja o udziały działa tylko przez dzielenie wolnej puli; rywale nie mogą sobie ich odsprzedawać. | M2: oferty blokowe między inwestorami. |
| D-09 | Czy pakiet ≥51 udziałów ma być wyceniany bez poślizgu? | Na razie nie. Zmiana dałaby np. Kane'owi 402 zamiast 379 tys. i nie naprawi słabości kontroli. |
