# BAL-01 — korekta fundamentu ekonomicznego (0.1.1)

Punkt odniesienia: git tag `v0.1.0`; parametry i wyniki bazowe w `docs/balance/baseline-0.1.0.*`.
Nowa konfiguracja: **`bal01`** (`src/engine/config/bal01.ts`). `0.1.0` pozostaje zamrożona i grywalna dla starych zapisów.

W trakcie zadania właściciel dodał: analizę dywidend (`PLAYTEST_001.md`), dłuższą rozgrywkę, a na końcu decyzję
**„gra ma być karierą bez limitu czasu”**. Raport obejmuje wszystkie trzy.

## 0. Werdykt

| Cel | Wynik |
|---|---|
| Losowa strategia nie gwarantuje zysku | ✅ częściowo: 4% gier ze stratą, ale mediana +13% (hipoteza −5…+10%) |
| Złe inwestycje tracą | ✅ „zły moment” −37%, „jedna spółka” strata w 48% gier |
| Przemyślane lepsze od losowych | ✅ 16–20% wobec 13% (przewaga niewielka) |
| Gotówka czasem dobrą decyzją | ⚠️ tylko wobec złych decyzji; rozproszony inwestor nigdy nie traci — brak ryzyka całego rynku |
| Przejęcie osiągalne za 250 tys. | ✅ 5 spółek |
| Przejęcie opłacalne | ❌ w 12 tygodni ok. 0%; ✅ w roku +52%, słabiej niż rozproszenie (+101%) |
| Spółki różnią się rentownością | ✅ 1,2–1,8% tygodniowo |
| Kryzys nie niszczy gospodarki | ✅ |
| Kariera bez limitu stabilna | ✅ technicznie i księgowo (1560 tygodni) · ❌ jako rozgrywka: po ok. 5 latach nic się nie zmienia |

Konfiguracja jest **istotnie lepsza** od 0.1.0 (rentowność ok. trzy razy niższa, realne straty, stabilna gra bez
limitu), więc została wdrożona jako domyślna. **Nie rozwiązuje** strategii dominującej (DOM-01) ani nie daje
rozgrywki na lata (DOM-01, MKT-01, CAP-01).

## 1. Dlaczego zwroty były tak wysokie

Gracz pasywny, 12 tygodni, wartość stworzona przez wszystkie spółki w 0.1.0 (% wartości startowej):

| dywidendy | gotówka zatrzymana | wycena zysków | majątek | razem |
|---|---|---|---|---|
| +33,6% | +15,3% | +2,1% | −2,4% | **+48,6%** |

- Ok. **49 punktów to prawdziwa gotówka z działalności**, przeszacowanie wycen daje blisko zero.
- Przyczyna: cena = 16 × tygodniowy zysk + gotówka, więc rentowność wynosiła ok. **4,4% tygodniowo**. Spółka zwracała
  cenę zakupu w ok. 4–5 miesięcy.
- Amortyzacja nie była płatnością i nikt nie utrzymywał majątku.
- Źródłem pieniędzy był rynek zewnętrzny (12,0 → 9,97 mln), ujściem — fundusz rynku (2,0 → 3,98 mln) i spółki.

**Korekta poprzedniego raportu:** „nikt nie stracił” dotyczyło dziesięciu ówczesnych strategii. Nowe złe strategie
tracą także w 0.1.0.

Pełny rozbiór zwrotu każdej strategii (dywidendy, gotówka spółek, wycena zysków, majątek, zapasy, zużycie, spread,
poślizg) liczy `engine/analysis.ts` co do centa; w grze widać go w „Finanse” i „Bilans”.

## 2. Przetestowane konfiguracje

Przesiew: 20–30 seedów, 12 tygodni, 12 strategii. Liczby = mediana zwrotu strategii losowej, jeśli nie podano inaczej.

| Runda | Co sprawdzono | Wynik | Wniosek |
|---|---|---|---|
| 1 | mnożnik 16/24/32/40/50/64/80 (bez konserwacji) | 38 / 29 / 22 / 17 / 14 / 11 / 10%; spółki do przejęcia 10 / 6 / 5 / 3 / 2 / 1 / 1 | sam mnożnik odbiera możliwość przejęć |
| 1 | konserwacja ∝ majątek, koszt 1 i 1,5 | EBITDA gospodarki 175 → 122 tys.; wpływ na zwrot mały | cena spada razem z zyskiem |
| 2 | konserwacja ∝ majątek, koszt 2 i 3 | huty i budownictwo trwale nierentowne | koszt musi zależeć od sektora |
| 2 | szum popytu 4 / 8 / 15% | 11 / 11 / 12% | bez znaczenia |
| 2 | elastyczność ×0 / ×2 / ×3 | 19 / 10 / 10% | słaba dźwignia |
| 2–3 | produkcja na zapas (3 warianty) | ceny wreszcie poniżej bazy (84–94%), straty także u rozproszonych; ale przejęcie −8…−31%, analityk 57–112% | odrzucone jako domyślne |
| 3 | konserwacja sektorowa, mnożnik 40 / 50 / 64 | 19 / 16 / 14%; zero spółek nierentownych; 5 / 5 / 2 do przejęcia | dobry kierunek |
| 4 | konserwacja ×1,4–1,7, mnożnik 50 / 64 / 80 | 10–23% | niższa rentowność = przejęcia zawsze stratne |
| 5 | poślizg 0,25 / 0,15%; spadek mocy do 0 | przejęcia +9…+12%, ale mniej strat i silniejsza dominacja | patrz D-10 |

### Dlaczego produkcja na zapas nie weszła

Ceny nie spadały poniżej bazy, bo firmy produkują na zamówienie: nadpodaż nie powstaje. Wariant „na zapas” to
zmienia (nieudane prognozy popytu zostawiają towar i koszty składowania), lecz tworzy przewidywalne cykle, na
których zarabia analityk. Kod i testy zostały; domyślnie wyłączone. Warto wrócić razem z DOM-01.

### Finaliści (100 wspólnych seedów, 15 strategii)

Mediana zwrotu; wersje robocze przed dodaniem obiegu pieniądza (nie zmienia on wyników 12-tygodniowych).

| Strategia | 0.1.0 | 64× bez konserwacji | **50× + konserwacja** | 64× + ×1,5 | 64× + ×1,7 |
|---|---|---|---|---|---|
| Losowa | 32% | 10% | **13%** | 11% | 10% |
| Zdywersyfikowana | 43% | 15% | **18%** | 16% | 16% |
| Analityk | 78% | 12% | **19%** | 50% | 51% |
| Gracz wydarzeń | 95% | 100% | **107%** | 128% | 114% |
| Przejęcie | 13% | 2% | **0%** | −2% | −2% |
| Zły moment | −21% | −39% | **−37%** | −45% | −48% |
| Spółki do przejęcia | 10 | 1 | **5** | 5 | 5 |

Wybrano **50×**: najmniej wzmacnia strategię dominującą, nie jest najwyższym mnożnikiem, zachowuje przejęcia,
trzyma „przemyślane” strategie w zakresie 10–35%. Cena: mediana losowej 13% zamiast ≤10%.

## 3–5. Przed i po — walidacja na osobnych seedach

100 seedów `val-*`, nieużywanych przy wyborze. Pełny raport: `docs/balance/validation-12.md`.
Format: mediana (p10…p90), udział gier ze stratą.

| Strategia | 0.1.0 | bal01 |
|---|---|---|
| Gotówka | 0% | 0% |
| Losowe decyzje | 33% (23…40), 0% | **13%** (4…19), 4% |
| Losowe, bez przetasowań | 37% (30…43), 0% | 16% (14…19), 0% |
| Wszystko w jedną spółkę | 18% (−11…30), 36% | 3% (−13…10), 48% |
| Pogoń za wzrostem | −5% (−10…14), 64% | 4% (−1…18), 15% |
| Zły moment | −21%, 100% | −37%, 100% |
| Przejęcie + zaniedbanie | 13%, 0% | 1% (−1…3), 32% |
| Dywidendowy | 57%, 0% | 17% (16…19), 0% |
| Najwyższa rentowność | 49%, 0% | 13%, 0% |
| Zdywersyfikowany | 43%, 0% | 18% (16…20), 0% |
| Tylko energetyka | 55%, 0% | 16%, 0% |
| Monopolista | 9%, 0% | 1% (−4…11), 46% |
| Przejęcie bez ograniczeń | 13%, 0% | 0% (−2…3), 42% |
| Analityk | 77%, 0% | 20% (18…22), 0% |
| Gracz wydarzeń | 94%, 0% | **107%** (104…109), 0% |

Wszyscy handlujący inwestorzy: mediana 55,9% → 38,1%; najgorszy −21,6% → −39,5%; udział strat 3,4% → 4,9%.
Rywale (gracz pasywny): Kane 54% → 43% (wygrane 1% → 40%), Voss 67% → 43% (88% → 49%), Crowe 58% → 37%
(11% → 11%). Rywalizacja AI jest wyrównana.

Rozproszony inwestor nigdy nie traci, bo gospodarka jako całość nie ma złych scenariuszy: popyt i kryzys są niemal
identyczne w każdej grze.

## 6. Koszt przejęcia (51 udziałów jednym zleceniem, start, tys. $)

| Spółka | 0.1.0 | bal01 | rentowność bal01 / tydz. |
|---|---|---|---|
| Terra Resources | 65 | **91** | 1,24% |
| Titan Mining | 98 | **177** | 1,61% |
| Nova Metals | 140 | **215** | 1,47% |
| Atlas Steel | 145 | **242** | 1,52% |
| Horizon Development | 185 | **242** | 1,33% |
| Metro Construction | 204 | 323 | 1,50% |
| Meridian Logistics | 201 | 342 | 1,66% |
| Agro United | 196 | 360 | 1,68% |
| Greenfield | 225 | 432 | 1,73% |
| Global Transport | 249 | 456 | 1,75% |
| Volta Power | 317 | 551 | 1,71% |
| Nord Energy | 365 | 659 | 1,76% |

Pakiet 51% kosztuje ok. 12,6% ponad kurs i tyle samo traci w wycenie sprzedaży — razem ok. 25%. Przy rentowności
1,2–1,8% tygodniowo to 14–21 tygodni zysków, dlatego przejęcie na 12 tygodni się nie zwraca.

## 7. Długi horyzont i kariera

### Stan przed poprawkami (pierwsza wersja `bal01`, gra z ustalonym końcem)

| Problem | Pomiar |
|---|---|
| Rynek zewnętrzny wyczerpany | ok. 92. tydzień (w 0.1.0: 67.) |
| Gospodarka zamiera | przed 260. tygodniem; cała gotówka w funduszu (11 mln) |
| Majątek księgowy i stan techniczny | → 0 |
| Zapis | 4,7 MB po 156, 10 MB po 520 tygodniach (ponad limit przeglądarki) |
| Tura | z 20 do 200 ms |

### Błędy ujawnione przez karierę i ich naprawa

| Błąd | Skutek | Naprawa |
|---|---|---|
| Fundusz nie miał gotówki na sprzedaż rywala | **tura kończyła się wyjątkiem**, kariera utknęła | AI sprzedaje tyle, ile fundusz zapłaci |
| Zaokrąglenie zakupów biednych gospodarstw | **wyjątek księgi o 1 cent** | rezerwacja zaokrąglana w górę |
| Spółka płaciła rachunki do ostatniego centa | martwa na zawsze, zaległości rosły bez końca | chroniona gotówka obrotowa |
| Moce zużytego majątku spadały do 0 | jedno zaniedbanie mogło zabić **całą gospodarkę** | minimum 50% mocy |
| Rywal dławił przejęte spółki | spółki Kane'a umierały | AI nie ogranicza spółek słabych ani nierentownych |
| Zaniedbanie dawało 99% w roku wobec 55% przy utrzymaniu | ukryty, tani monopol | ostrzejszy spadek mocy (3% za punkt) |

### Dobór minimum mocy zużytego majątku

| Minimum | Zaniedbanie rudy: martwe spółki | Najgorsza produkcja (260 tyg., 6 seedów) | Zaniedbanie w 1. roku |
|---|---|---|---|
| 0% (bez ochrony gotówki) | wszystkie 12 | 0% | +20% |
| 25% (z ochroną) | 0 | 32–45% | ok. +119% (pomiar bez ochrony) |
| **50% (z ochroną)** | **0** | **46–71%** | **+103%** (monopol +127%, zdywersyfikowany +101%) |

Wiersz 0% pochodzi z `survival.ts` (520 tygodni, 2 seedy), pozostałe z `zombies.ts` (zaniedbanie rudy, rudy z limitem
produkcji i hut). Nawet przy 50% nadużywający właściciel potrafi na długo ściąć produkcję gospodarki o połowę.

### Kariera po poprawkach (`longrun.ts`, 1560 tygodni = 30 lat, gracz pasywny)

| Tydzień | rynek zewn. | fundusz | EBITDA/tydz. | produkcja stali | udział inwestorów | majątek lidera |
|---|---|---|---|---|---|---|
| 52 | 10,8 mln | 3,0 | 117 tys. | 27,3 | 30% | 0,71 mln |
| 156 | 10,3 | 2,5 | 134 | 27,6 | 89% | 2,77 |
| 260 | 5,96 | 3,0 | 116 | 26,8 | **100%** | 4,14 |
| 1040 | 5,92 | 3,0 | 113 | 26,7 | 100% | 4,14 |
| 1560 | 5,92 | 3,0 | 116 | 26,8 | 100% | 4,15 |

Zapis 1,6 MB stale, tura 35–44 ms, zaległości 0, ceny 100% bazy.

**Od ok. 260. tygodnia kariera stoi w miejscu:** wszystkie udziały są wykupione (nie ma od kogo kupić), ceny nie
drgają, danina od gotówki równoważy dochody i majątki przestają rosnąć. To nie błąd księgi, lecz brak mechanik:
wydarzeń (DOM-01), handlu między inwestorami (MKT-01) i inwestowania w spółki (CAP-01).

### Obieg pieniądza

Płace → gospodarstwa; koszty stałe, konserwacja, magazyny → rynek zewnętrzny; rynek zewnętrzny kupuje budownictwo
i stal; co tydzień wraca do niego nadwyżka gospodarstw, funduszu, inwestorów (5% ponad 1 mln) i spółek. Suma
pieniędzy niezmienna (19,03 mln), każdy zwrot to przelew `circulation`.

## Dywidendy (playtest 001)

| Pytanie | Odpowiedź |
|---|---|
| Wpływ na wartość | spada dokładnie o wypłaconą gotówkę; zyski i ich wycena bez zmian (test) |
| Spread i dyskonto | posiadacz zyskuje na każdej wypłacie **tym więcej, im większy pakiet**: 2% (≤5 ud.), 12,6% (51), 24,8% (100) |
| Rozliczenie akcjonariuszy | poprawne: równo na udział, fundusz też, posiadacze po transakcjach tygodnia; reszta zostaje w spółce (testy) |
| Rezerwa 2 tygodni | wystarcza: 0 zaległości przy maksymalnych wypłatach wszystkich spółek |
| Płynność przy mniejszej rezerwie | 1 tydz.: drobne zaległości, produkcja 98–100%; 0: produkcja i zysk się załamują |
| Moment zmiany kontroli | decyzja zarządu z początku tygodnia działa w tym tygodniu, **nawet gdy właściciel sprzedaje**; dywidendę biorą posiadacze po transakcjach; nowy właściciel decyduje od następnego tygodnia; po utracie kontroli polityka wraca do standardowej (testy) |

Te same zakupy Terry i Titana, 30 seedów:

| Horyzont | zatrzymuj | standard 25% | maksimum |
|---|---|---|---|
| 12 tyg. | −1,0% | 0,0% | +0,5% |
| 52 tyg. | 46,0% | 53,8% | 54,3% |

Produkcja, zaległości i stan techniczny identyczne we wszystkich trzech. **Maksymalna wypłata naprawdę dominuje:**
gotówka w spółce nic nie zarabia, a przy sprzedaży pakietu jest dyskontowana. Dywidend nie zakazano. Rozwiązanie to
produktywne użycie kapitału (CAP-01) i wycena pakietów bez sztucznego dyskonta (D-09).

## 8. Wybrana konfiguracja `bal01`

| Parametr | Wartość |
|---|---|
| Mnożnik EBITDA | 50 |
| Próg majątkowy | 55% wartości odtworzeniowej |
| Zużycie tygodniowe | 0,4% + 1,2% × produkcja / moce |
| Koszt naprawy 100% stanu | wartość odtworzeniowa × mnożnik sektora: energia 4, ruda 1,2, transport 3, stal 0,7, żywność 1,8, budownictwo 0,6 |
| Poziomy konserwacji | 0 / 0,5 / 1 / 1,5 zużycia |
| Moce | pełne od 90% stanu; −3% za punkt poniżej; minimum 50% |
| Amortyzacja | 2% tygodniowo, nie poniżej 40% wartości odtworzeniowej |
| Gotówka obrotowa | chroniona (tydzień produkcji) |
| Obieg pieniądza | gospodarstwa >750 tys. i fundusz >3 mln: 100%; inwestorzy >1 mln i spółki >5 rezerw: 5% tygodniowo |
| AI | skala zwrotu 0,064, horyzont +4 |
| Bez zmian | ceny, płace, koszty stałe, receptury, popyt, elastyczności, reguła cen, spread i poślizg, rezerwa i wypłaty |

## 9. Pozostałe problemy (od najważniejszego)

1. **Kariera zamiera po kryzysie** — po tygodniu ok. 10 nie dzieje się nic nowego (DOM-01).
2. **Po ok. 5 latach nie ma czym handlować** (MKT-01, D-13).
3. **Strategia dominująca silniejsza** (107% wobec 94%): wyższy mnożnik powiększa przeszacowania (DOM-01, MKT-01).
4. **Przejęcie w krótkim horyzoncie nie zarabia**; w roku przegrywa z rozproszeniem (D-09, D-10, CAP-01).
5. **Zwroty w skali lat nadal bardzo wysokie**: w roku losowy ok. +64%, rozproszony ok. +100%. Cel −5…+10% dotyczył 12 tygodni; kredyt (M2) po 0,5–1,5% tygodniowo nadal byłby opłacalny.
6. **Zaniedbywanie konserwacji** działa jak ukryty monopol i bije zwykłą kontrolę w pierwszym roku.
7. **Danina od gotówki** to sztuczny hamulec (D-11); bez niej gospodarka zamiera.
8. Zaległości mogą rosnąć bez końca w spółce trwale nierentownej — brak upadłości (M2).
9. Brak dostępu do historii starszej niż rok (celowe, dla rozmiaru zapisu).
10. Nikt jeszcze nie grał w 0.1.1: odczuwalność decyzji jest niezmierzona.

## 10. Testy

Wyniki: `DEVELOPMENT_STATUS.md`. Odtworzenie pomiarów: `bash scripts/lab/final.sh`, `scripts/lab/screen*.sh`,
`finalists.sh`, `survival.ts`, `zombies.ts` (przesiew powstawał na wersjach roboczych silnika — liczby z rund 1–5
mogą się dziś różnić w drugim miejscu po przecinku).
