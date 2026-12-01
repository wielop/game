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
| D-01 ✔ BAL-01 | Każda aktywna strategia mocno zarabia (nawet losowa +32%). Obniżyć rentowność (wyższy mnożnik wyceny, podatek, konserwacja jako wydatek), czy zostawić? | Przed M2 **koniecznie** — inaczej dźwignia będzie darmowym pieniądzem. Zacząć od testu mnożnika 30–50× i obowiązkowej konserwacji. |
| D-02 | Kryzys jest zawsze ten sam. | Losować spółkę, skalę, termin; dopuścić fałszywe alarmy. |
| D-03 | Wycena z 4-tygodniowej średniej daje przewidywalne odbicie po naprawie. | Fundusz rynku powinien częściowo wyceniać publiczne informacje albo reagować kursem na popyt. |
| D-04 | Kontrola się nie opłaca. | Dać jej realną wartość: kontrakty między własnymi spółkami (M2), rozbudowa mocy, polityka cenowa. |
| D-05 | Scarcity w niedoborze daje całemu łańcuchowi ponadnormatywne zyski. | Rozważyć wyższą elastyczność popytu lub silniejsze koszty przestoju. |
| D-06 | Huty i budownictwo stoją na progu majątkowym i nie płacą dywidend. | Sprawdzić próg 0,55 i rezerwę 2 tygodni. |
| D-07 | Gotówka znika w funduszu rynku i firmach (fundusz 2,0 → 4,0 mln). | Ustalić, jak fundusz oddaje pieniądz do obiegu. |
| D-08 | Konkurencja o udziały działa tylko przez dzielenie wolnej puli; rywale nie mogą sobie ich odsprzedawać. | M2: oferty blokowe między inwestorami. |
| D-09 | Czy pakiet ≥51 udziałów ma być wyceniany bez poślizgu? | Na razie nie. Zmiana dałaby np. Kane'owi 402 zamiast 379 tys. i nie naprawi słabości kontroli. |

---

# BAL-01 i kariera bez limitu (0.1.1, 2026-11-29)

Uzasadnienia i pomiary: `BALANCE_01.md`. Konfiguracja: `src/engine/config/bal01.ts`. `0.1.0` pozostaje zamrożona.

## Zmiany parametrów i reguł w `bal01`

| # | Zmiana | Było → jest | Powód |
|---|---|---|---|
| B-01 | Mnożnik wyceny | 16 → 50 | rentowność 4,4% → 1,7% tygodniowo; 5 spółek nadal do przejęcia za 250 tys. |
| B-02 | Konserwacja i stan techniczny | brak → zużycie 0,4% + 1,2% × wykorzystanie; koszt zależny od sektora | realne koszty; różna rentowność spółek |
| B-03 | Próg majątkowy | majątek księgowy → wartość odtworzeniowa | amortyzacja nie może liczyć zużycia drugi raz |
| B-04 | Zysk do wyceny | wydana konserwacja → wymagana; zaległa naprawa odejmowana | zaniedbaniem nie da się napompować kursu |
| B-05 | Moce zużytego majątku | — → spadek 3% na każdy punkt poniżej 90%, minimum 50% | niższe minimum zabijało gospodarkę na stałe |
| B-06 | Amortyzacja | do zera → nie niżej niż 40% wartości odtworzeniowej | majątek w karierze znikał z ksiąg |
| B-07 | Obieg pieniądza | brak → nadwyżka gospodarstw (>750 tys.) i funduszu (>3 mln) wraca w całości; 5% nadwyżki inwestorów (>1 mln) i spółek (>5 rezerw) tygodniowo | bez tego rynek zewnętrzny kończył się ok. 92. tygodnia |
| B-08 | Gotówka obrotowa | płaciła zaległości i koszty stałe do zera → chroniona | spółka bez gotówki zostawała martwa na zawsze |
| B-09 | Kalibracja AI | skala zwrotu 0,2 → 0,064; horyzont +4 | zwroty ok. 3× niższe |
| B-10 | Reguły AI właściciela | — → nie dławi spółki zużytej ani bez gotówki; nie wybiera limitu dającego straty | rywal doprowadzał własne spółki do śmierci |

**B-07 to nowa reguła gry, nie tylko parametr.** Danina od gotówki inwestora dotyczy gracza. Żadne pieniądze nie
powstają: to zwykłe, zaksięgowane przelewy na rynek zewnętrzny.

## Decyzja właściciela: tylko kariera

2026-11-29: gra ma być bez limitu czasu; tryby 12/52/156/520 usunięte z gry. Silnik nadal umie rozegrać
określoną liczbę tygodni — potrzebują tego scenariusze referencyjne M0, testy zgodności z 0.1.0 i laboratorium.
Stare zapisy 12-tygodniowe kończą się po 12 tygodniach, na swojej konfiguracji.

## Decyzje techniczne

| # | Decyzja |
|---|---|
| T-08 | Silnik bez globalnych parametrów: `balanceVersion` w stanie, rejestr konfiguracji. |
| T-09 | Kariera przechowuje 52 tygodnie szczegółów; starsze transakcje wchodzą do sald kontrolnych (`checkpoint`), wyniki życiowe do `totals`. |
| T-10 | Schemat zapisu 2 z migracją z 1; przebieg po migracji identyczny co do centa. |

## Odrzucone po pomiarach

| Pomysł | Dlaczego nie |
|---|---|
| Sam wyższy mnożnik (64×) bez konserwacji | przejęcie osiągalne tylko dla 1 spółki |
| Konserwacja proporcjonalna do majątku we wszystkich sektorach | huty i budownictwo trwale nierentowne |
| Większa elastyczność popytu, większy szum | znikomy wpływ |
| Produkcja na zapas | pierwsze realne ceny poniżej bazy, ale niszczy przejęcia i wzmacnia strategię analityczną; została jako opcja |
| Mniejszy poślizg cenowy (0,25%) | ratuje przejęcia w krótkiej grze, ale usuwa ryzyko strat i wzmacnia strategię dominującą — D-10 |

## Otwarte decyzje właściciela

| # | Pytanie | Rekomendacja |
|---|---|---|
| D-09 | Czy pakiet większościowy wyceniać bez poślizgu? | Tak jako część MKT-01: usuwa też sztuczną zachętę do dywidend. |
| D-10 | Poślizg 0,5% → 0,25%? | Rozstrzygnąć razem z D-09. |
| D-11 | Danina od gotówki (B-07) — akceptujesz? Alternatywą jest gospodarka, która zamiera. | Zostawić do czasu CAP-01 (kapitał będzie miał gdzie pracować). |
| D-12 | Decyzja zarządu działa w tygodniu, w którym właściciel sprzedaje pakiet. Zostawić? | Wymagać większości po transakcjach. |
| D-13 | Po ok. 200 tygodniach inwestorzy mają 100% udziałów i rynek zamiera. | MKT-01: handel między inwestorami i oferty przejęcia. Pilne. |

---

# DOM-01 (0.1.2)

D-12 ✔ rozstrzygnięte: polecenie zarządu wymaga kontroli także po transakcjach. D-11: danina **nie** jest
akceptowana jako mechanika docelowa — dług projektowy.

| # | Decyzja |
|---|---|
| E-01 | Nowa konfiguracja `dom01`; `0.1.0` i `bal01` zamrożone. Zapis w schemacie 3. |
| E-02 | Domyślna dynamika: wariant standardowy. |
| E-03 | Naprawa = 0,5 × utracona moc × wartość odtworzeniowa, płatna ratami z gotówki spółki. |
| E-04 | Rywale oceniają limit produkcji dla normalnych warunków i trzymają go min. 13 tygodni. |
| E-05 | Kariera ze starszej wersji zostaje na swoich zasadach, w osobnym miejscu zapisu. |

Otwarte: D-14 częstość zdarzeń; D-15 dławienie produkcji przez monopolistę; D-16 następca daniny;
D-17 wartość sygnałów; D-09, D-10, D-13 (MKT-01). Szczegóły: `DOM_01_REPORT.md`.

---

# MKT-01 (0.1.3)

Rozstrzygnięte: D-09 i D-10 (brak automatycznego dyskonta za wielkość pakietu), D-13 (handel między
inwestorami). Nie ograniczamy strategii monopolisty (decyzja właściciela); danina bez zmian do ECO-13.

| # | Decyzja |
|---|---|
| K-01 | Aukcja jednolitej ceny raz w tygodniu; kupna pokryte gotówką z otwarcia. |
| K-02 | Ranking = majątek netto po wycenie fundamentalnej; płynność osobno. |
| K-03 | Fundusz: ograniczony animator (3 poziomy, rezerwa 500 tys. $), bez nowych pieniędzy. |
| K-04 | Próg majątkowy wyceny 30% (było 55%); tygodnie awarii poza historią zysków. |
| K-05 | Jedno zlecenie giełdowe na spółkę na tydzień; zarząd poza limitem. |
| K-06 | Konfiguracja `mkt01`, zapis w schemacie 4; starsze kariery na dawnych zasadach. |

Otwarte: D-18 płynność w długiej karierze, D-19 podaż funduszu, D-20 dyskonto płynności w rankingu,
D-21 trudność przejęć. Szczegóły: `MKT_01_REPORT.md`.

---

# CORP-01 (0.1.4)

Decyzje właściciela: MKT-01 zaakceptowane; bez ograniczania monopolisty, dywidend i kosztów przejęć; limit 30
udziałów funduszu zostaje; następne zadanie WORLD-01.

| # | Decyzja |
|---|---|
| C-01 | Parametry spółki wyłącznie przez `profile()`; konfiguracja `corp01`, zapis w schemacie 5. |
| C-02 | Płatności 25 / 50 / 25%, jeden projekt naraz, anulowanie spisuje nakłady. |
| C-03 | Wycena uznaje 50% nakładów w toku i przez 26 tygodni malejąco po ukończeniu. |
| C-04 | Import rudy 8 jedn./tydz. po 135% ceny bazowej; transport w cenie. |
| C-05 | Przyjęta oferta pakietowa ma pierwszeństwo przed zleceniami aukcyjnymi. |
| C-06 | Koszt magazynowania 0,4% ceny bazowej tygodniowo. |

Otwarte: D-22 siła importu, D-23 wzrost popytu, D-24 przeciwwagi monopolu, D-25 koszty projektów.
Szczegóły: `CORP_01_REPORT.md`.

---

# WORLD-01 (0.1.5)

Decyzje właściciela: 48 spółek, 12 sektorów, kariera bez limitu; w trakcie prac: więcej rywali z liczbą i kapitałem
startowym dobranymi ekonomicznie.

| # | Decyzja |
|---|---|
| W-01 | Świat jako `WorldDefinition` wskazywany przez balans (`worldId`); brak = klasyczne 12 spółek. |
| W-02 | **15 rywali, 250 000 $ na start** (pomiar w `WORLD_DESIGN.md`). |
| W-03 | Popyt gospodarstw z dochodu i oszczędności, ograniczony do 0,75–1,30. |
| W-04 | Handel detaliczny i nieruchomości jako usługi; ropa i gaz jako jeden produkt. |
| W-05 | Zapisy w IndexedDB z poprzednim dobrym stanem; stare zapisy kopiowane, nigdy usuwane; schemat 6. |
| W-06 | Kariery z roboczych wersji 0.1.5 (inna liczba rywali) nie są obsługiwane. |
| W-07 | Krajowe zamówienia inwestycyjne odłożone do ECO-13. |

Otwarte: D-26 słaby wzrost mocy i popytu, D-27 głębokość recesji, D-28 tempo przejęć przez rywali.

---

# ECO-13A (0.1.6)

Decyzje właściciela: WORLD-01 zaakceptowane; przed WORLD-02 idą ECO-13A i CORP-02; testy krótkie.

| # | Decyzja |
|---|---|
| E-01 | Projekty płacą przy odbiorze, bez zaliczek. |
| E-02 | Priorytet: podstawowe dobra gospodarstw, potem przemysł, gospodarstwa, eksport i inwestycje proporcjonalnie (sama kolejka „po wszystkich” opóźniała 68% projektów). |
| E-03 | Budżet 115% wyceny; zarząd podnosi najwyżej dwa razy. |
| E-04 | Import zastępczy i sprzęt zagraniczny z limitami dla całej gospodarki. |
| E-05 | Bez zmian cen, daniny i ograniczeń popytu (zbadane, patrz raport). |
| E-06 | Konfiguracja `eco13`, schemat 7; kariery 0.1.5 grają dalej na `world01`. |

Otwarte: D-29 co dalej z odpływem nadwyżek funduszu (ECO-13B), D-30 źródło trwałego wzrostu popytu,
D-31 przewaga właściciela nad portfelem (CORP-02).

---

# CORP-02 (0.1.7)

Decyzje właściciela: ECO-13A zaakceptowane; priorytet to strategiczna głębia, bez ogólnej przebudowy balansu; wersja
robocza w grze przed testami, testy krótkie.

| # | Decyzja |
|---|---|
| P-01 | Jedna oferta ceny na spółkę dla wszystkich klientów (bez cen wewnętrznych). |
| P-02 | Wybór dostawcy przez ważoną atrakcyjność i do 4 rund przekierowań; bez kontraktów. |
| P-03 | Kurs referencyjny w 30% podąża za średnią ceną sprzedaży. |
| P-04 | Bez premii za kontrolę i za udział w rynku; uznawanie 50% nakładów w wycenie bez zmian (zbadane). |
| P-05 | Konfiguracja `corp02`, schemat 8; kariery 0.1.6 grają dalej na `eco13`. |

Otwarte: D-31 (nadal: przejęcia przegrywają), D-32 przejęta spółka bez delegowania przestaje inwestować,
D-33 podaż 51% udziałów dla przejmującego.

---

# WORLD-02 (0.1.8)

Decyzje właściciela: CORP-02 zaakceptowane; bez ogólnego balansowania; wersja robocza w grze w trakcie prac.

| # | Decyzja |
|---|---|
| W2-01 | D-32: po przejęciu zarząd działa dalej; właściciel przejmuje wybrane obszary. |
| W2-02 | D-33: wezwania do wielu akcjonariuszy z depozytem, rozliczane w następnym tygodniu. |
| W2-03 | D-31: premia funduszu zależna od sytuacji (średnio niższa niż 20%); bez premii dla gracza. |
| W2-04 | Nowa spółka: koszt jak rozbudowa tych samych mocy + rezerwa i kapitał obrotowy; 100 udziałów założycielskich. |
| W2-05 | Emisje 90–120% wyceny z pierwszeństwem; debiut 70–130%. |
| W2-06 | Limit techniczny 24 nowych spółek i 2 przedsięwzięć na założyciela. |
| W2-07 | Konfiguracja `world02`, schemat 9; kariery 0.1.7 grają dalej na `corp02`. |

Otwarte: D-34 opłacalność budowy wobec przejęć, D-35 bankructwa i nieaktywne spółki, D-36 wydajność powyżej 75 spółek.

---

# ECO-13B (0.1.9)

Decyzje właściciela: WORLD-02 zaakceptowane funkcjonalnie; cel — obieg kapitału z działalności zamiast kar za
posiadanie pieniędzy; serwer z wersją roboczą przed testami; testy zakończyć.

| # | Decyzja (wykonawcy, do potwierdzenia) |
|---|---|
| B-01 | Start: animator 30 / fundusz oszczędnościowy 50 / zagranica 20 udziałów; gotówka 5 / 3 mln $. |
| B-02 | Fundusz wypłaca 75% zrealizowanego dochodu co 4 tygodnie; nadmiar gotówki wraca jako kapitał (10%). |
| B-03 | Animator oddaje właścicielom 25% kapitału ponad 4 mln $ co 4 tygodnie. |
| B-04 | 50% kosztów stałych, konserwacji, magazynu i napraw to usługi krajowe. |
| B-05 | 50% wydatków ponad budżet startowy to zakupy za granicą; budżet eksportu z zarobku i rezerw zagranicy. |
| B-06 | **Danina inwestorów zostaje** (bez niej załamanie po 4–5 latach); pozostałe trzy potrącenia usunięte. |
| B-07 | Równe prawa: kolejności z seeda, zarząd pomaga każdemu właścicielowi. Odpowiedź gracza na ofertę nadal po tygodniu. |
| B-08 | Konfiguracja `eco13b`, schemat 10; kariery 0.1.8 grają dalej na `world02`. |

Otwarte: **D-37** czym zastąpić daninę inwestorów (bankowość FIN-01, wydatki prywatne wszystkich, podatek
dochodowy); **D-38** czy pokazać graczowi ranking perspektyw, którego używa komputer; D-35 (limit 24 spółek bywa
osiągany). D-31 i D-34: wyjaśnione — różnica strategii, nie uprawnień (`AI_PARITY_AUDIT.md`). D-29: zamknięte.

---

# FIN-01 (0.2.0)

Decyzje właściciela: ECO-13B zaakceptowane funkcjonalnie; FIN-01 przed TIME-01; zachować 48/12/15/250 tys.; podział
30/50/20 i wypłata 75% zaakceptowane roboczo; bez osłabiania AI, wydatków przymusowych, podatku dochodowego i większej
daniny; D-38 zaakceptowane; wersja w przeglądarce przed testami.

| # | Decyzja (wykonawcy, do potwierdzenia) |
|---|---|
| F-01 | Union Bank ostrożny (24% + dopłaty), Sterling Capital odważny (34% + dopłaty); stopy roczne, tydzień = 1/52. |
| F-02 | Kredyt: równe raty kapitału; inwestycje do 8 tyg. samych odsetek; budowa do startu + 4 tyg. |
| F-03 | Niewykonanie po 4 tyg.; egzekucja udziałów po 85% wyceny; reszta długu zostaje jawna. |
| F-04 | Lokaty idą za kredytami; stopa lokat zależy od wykorzystania środków. |
| F-05 | Zastaw tylko na udziałach; gotówka i majątek trwały pominięte. |
| F-06 | W spółkach młodszych niż 26 tyg. dochód inwestora liczy także 40% udziału w zyskach. |
| F-07 | **Danina inwestorów zostaje** (bez niej załamanie, także z bankami); definicja bez zmian (od gotówki). |
| F-08 | `fin01` domyślne; schemat 11; kariery 0.1.9 grają dalej na `eco13b`. |

Otwarte: **D-37** czym zastąpić daninę (potrzebny trwały popyt na kredyt albo inne ujście oszczędności); **D-39** czy
wczesny kredyt nie jest zbyt tani wobec wzrostu udziałów w pierwszym roku; D-35 (limit 24 spółek, bankructwa).
D-38: wykonane.

---

# FIN-05 (0.2.1)

Decyzje właściciela: FIN-01 zaakceptowane; FIN-05 przed TIME-01; 48/12/15/250 tys. i kariera bez limitu zostają;
danina tymczasowo bez zmian; bez podnoszenia stóp bez diagnostyki, wydatków przymusowych, sztucznego popytu na
kredyt i osłabiania rywali.

| # | Decyzja (wykonawcy, do potwierdzenia) |
|---|---|
| C-01 | Umowy najwyżej na 85% mocy dostawcy (rezerwacje 50%), 120% potrzeb odbiorcy, 6 na spółkę. |
| C-02 | Cena stała 70–140%, indeks 85–115%, przedpłata do 40%, kara 5–25% z limitem 8 tygodni. |
| C-03 | Spółki powiązane (kontrola + 10%): tylko indeks 97–103%, bez przedpłat, kar i opłat. |
| C-04 | Odbiorca magazynowalnego towaru przyjmuje do 3 tygodni zapasu; reszta = „nie potrzebuje” i opłata. |
| C-05 | Priorytet: potrzeby podstawowe gospodarstw → rezerwacje → umowy → rynek. |
| C-06 | Szczegóły publiczne tylko dla umów od 25% mocy dostawcy. |
| C-07 | Spółka gracza negocjuje sama dopiero po delegacji. |
| C-08 | `fin05` domyślne; schemat 12; kariery 0.2.0 grają dalej na `fin01`. |

Otwarte: **D-37** czym zastąpić daninę (kontrakty tego nie rozwiązują); **D-39** zdiagnozowane: wyceny startowe za
niskie (wynik 1,8–1,9× szacunku), a po normalizacji dywidendy przewyższają koszt kredytu — do kompleksowego balansu;
**D-40** czy kontrakty mają być ważniejsze (dziś ok. 10% produkcji i brak wyraźnej przewagi dla gracza).

---

# FIN-07 (0.2.2)

Decyzje właściciela: FIN-05 zaakceptowane; bez kolejnej przebudowy balansu; 48/12/15/250 tys. i kariera bez limitu
zostają; danina, stopy i dywidendy bez zmian; limity kontraktów z FIN-05 przyjęte; rywali nie osłabiać; D-39
obowiązkowe w balansie CORE. W trakcie zadania (playtest 002): problem grywalności rywali o wysokim priorytecie,
AI-01A po FIN-07, bez implementacji teraz.

| # | Decyzja (wykonawcy, do potwierdzenia) |
|---|---|
| W-01 | Wierzytelność to istniejący `Loan` albo `ContractClaim`; sprzedaż całości na jednego nabywcę. |
| W-02 | Kupiona wierzytelność w księgach: min(koszt niezwrócony + nowe odsetki, saldo − odpis). Wpłaty zwracają koszt proporcjonalnie. |
| W-03 | Spłata w trakcie oferty obniża cenę proporcjonalnie; pełna spłata, gorszy status lub nowy właściciel ją unieważniają. |
| W-04 | Spółka sprzedaje co najmniej za 85% wartości z modelu i nie powiązanym udziałowcom; inwestorzy i banki do 120% salda. |
| W-05 | Odroczenie 2/4/8 tyg., bez przedpłat i nie między powiązanymi; limit 4 tygodni przychodów po obu stronach. |
| W-06 | Faktoring wyłącznie bez regresu; banki kupują faktury w terminie wg własnego ryzyka i płynności. |
| W-07 | Długi kontraktowe: starsze terminy najpierw, równe proporcjonalnie; dywidendy blokuje tylko przeterminowanie. Kolejność wobec kredytów bez zmian. |
| W-08 | Egzekucja dopłaca nadwyżkę ostatniego udziału albo bierze udział mniej. |
| W-09 | Finansowanie ratunkowe do 125% rozpoznanej potrzeby; prywatny pożyczkodawca może pożyczyć przy zaległym kredycie, nie przy niewykonanym. |
| W-10 | Odpisy długów kontraktowych 1% / 50% / 100%; wycena z trzema scenariuszami o nieskalibrowanych wagach, dyskonto 30%. |
| W-11 | `fin07` domyślne; schemat 13; kariery 0.2.1 grają dalej na `fin05` (wynik identyczny bit w bit). |

Otwarte: **D-43** czy spółki mają trzymać mniej gotówki, żeby kredyt kupiecki, faktoring i ratunek miały znaczenie;
**D-37** danina; **D-39** obowiązkowy balans CORE; **D-41** czy parze podmiotów wolno podnieść wycenę z
kosztu do wartości pierwotnego wierzyciela przez wzajemne sprzedaże (dziś tak, nigdy ponad); **D-42** kolejność:
AI-01A, balans CORE, FIN-13.
