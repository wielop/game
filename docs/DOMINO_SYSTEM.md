# System DOMINO — żywa gospodarka (DOM-01, wersja 0.1.2)

Parametry: `src/engine/config/dynamics.ts`. Kod: `src/engine/domino/`. Konfiguracja: `dom01`
(BAL-01 + dynamika + reguła uprawnień). Scenariusz nowej kariery: `living-economy`. Wyniki symulacji:
`DOM_01_REPORT.md`.

## 1. Zasady

1. Zdarzenia zmieniają wyłącznie parametry gospodarki: moce, koszt pracy i popyt odbiorców końcowych.
   Ceny towarów, przychody, wyniki i wyceny liczą te same reguły co dawniej. Żadne zdarzenie nie zapisuje kursu.
2. Stan silnika (`state.world`, w tym zdarzenia przygotowane na przyszłość) jest oddzielony od informacji publicznych.
3. Każde losowanie ma własny strumień z klucza (seed, cel, tydzień, typ, obiekt). Podgląd, prognoza, odświeżenie
   strony i otwarcie raportu niczego nie losują. Handel udziałami nie zmienia zdarzeń.
4. Gracz i rywale dostają ten sam `PublicView`.

## 2. Przebieg tygodnia

1. Decyzje rywali (z widoku publicznego sprzed zdarzeń tygodnia).
2. Transakcje; polecenia zarządu (reguła uprawnień, §8).
3. Zdarzenia, których termin nadszedł, stają się aktywne; skutki: moce, koszt pracy, popyt.
4. Produkcja i płatności. Spółki płacą ratę naprawy, potem konserwację, potem dywidendy.
5. Kursy, wyceny, własność, wiadomości.
6. Zamknięcie tygodnia (`closeWeek`): publikacja nowych faktów i końców, krok koniunktury, wylosowanie
   przyszłych zdarzeń i sygnałów (widocznych od następnego tygodnia).

## 3. Zdarzenie

| Cecha | Gdzie |
|---|---|
| identyfikator | `typ:cel:tydzień_losowania` |
| rodzaj | `ShockType` |
| przyczyna | losowana z listy `causes`; publikowana w fakcie |
| obiekty | spółka, sektor lub odbiorcy (`firmIds`, `demand`) |
| warunki | brak takiego samego w toku, minął czas ochronny, limit równoczesnych, faza koniunktury |
| prawdopodobieństwo | `weeklyHazard × mnożnik fazy × hazardScale` (awarie: §4) |
| początek | `tydzień + 1 + wyprzedzenie` |
| natężenie | losowane z zakresu × `intensityScale` |
| rozwój i wygasanie | narastanie → plateau → wygasanie; awarie: do spłaty i czasu naprawy |
| sygnały | część zdarzeń ma sygnał w tygodniu losowania (§7) |
| przeciwdziałanie | tylko awarie: poprawa konserwacji przed początkiem może je odwołać; naprawa za pieniądze spółki |
| powiązania | identyfikator zdarzenia trafia do łańcuchów przyczyn w raportach sektorów |

### Katalog

| Zdarzenie | Skutek | Natężenie | Plateau (tyg.) | Szansa tyg. na cel | Z sygnałem |
|---|---|---|---|---|---|
| Awaria (każda spółka) | moce | 20–80% wg ciężkości | 1–8 | wg stanu (§4) | 55% |
| Ograniczenia w energetyce | moce sektora | 12–30% | 2–6 | 0,7% | 60% |
| Problemy w kopalni | moce spółki | 25–50% | 2–8 | 0,7% | 55% |
| Ograniczenia w transporcie | moce sektora | 15–35% | 1–5 | 0,7% | 55% |
| Słabsze zbiory | moce żywności | 18–35% | 5–12 | 0,5% | 75% |
| Obfite zbiory | koszt pracy w żywności −15–30% | | 5–12 | 0,5% | 75% |
| Wzrost / załamanie zamówień budowlanych | popyt zewnętrzny | +15–35% / −18–40% | 8–24 | 0,6% | 65% |
| Wzrost / spadek eksportu stali | popyt zewnętrzny | +20–45% / −20–50% | 8–24 | 0,6% | 65% |
| Wzrost / spadek konsumpcji | popyt gospodarstw (żywność, transport, energia) | ±8–20% | 8–24 | 0,6% | 65% |
| Kryzys w całej gospodarce | popyt na budownictwo, stal, żywność, transport | −22–38% | 8–18 | 0,9%, nie częściej niż co 104 tyg. | 80% |

Ograniczenia częstości: najwyżej 3 zdarzenia sektorowe i popytowe naraz; po ciężkim zdarzeniu 8 tygodni z
szansami ×0,35; czas ochronny po końcu dla każdej pary typ–cel; dwa zdarzenia popytowe nie dotyczą tego samego
odbiorcy; kryzys systemowy nie może wystąpić w pierwszych 104 tygodniach.

Nakładanie: mnożniki się mnożą (każde zdarzenie raz), moce nie spadają od zdarzeń poniżej 25%, popyt po złożeniu
z koniunkturą mieści się w 55–150%.

## 4. Awarie

Tygodniowe ryzyko (`domino/hazard.ts`) korzysta wyłącznie z danych publicznych:

`0,5% × sektor × (1 + 0,4·d + 0,25·d²) × (0,6 + 0,6·wykorzystanie) × konserwacja × (1 + 0,25·awarie z roku)`

gdzie `d` to ubytek stanu technicznego w dziesiątkach punktów, a `konserwacja` = 1,4 gdy z ostatnich 12 tygodni
opłacono mniej niż 75% zużycia, 0,8 gdy ponad 115%. Limit 20% tygodniowo — żaden próg nie gwarantuje awarii,
a zakład w stanie 100% też może zawieść.

| Ciężkość | Udział | Utrata mocy | Minimalny czas naprawy |
|---|---|---|---|
| drobna | 60% | 20–35% | 1–3 tyg. |
| poważna | 30% | 40–60% | 2–5 tyg. |
| ciężka | 10% | 65–80% | 4–8 tyg. |

**Naprawa.** Rachunek = utrata mocy × 0,5 × wartość odtworzeniowa. Spółka płaci go w ratach (rachunek / czas)
z własnej gotówki ponad kapitał obrotowy; rata ma pierwszeństwo przed kosztami stałymi. Pieniądze trafiają na
rynek zewnętrzny (pozycja księgi `repair`). Do spłaty: brak dywidend, wycena pomniejszona o niezapłaconą kwotę.

**Praca w ograniczonym zakresie.** Spółka bez gotówki nie znika i nie dostaje darmowej naprawy: produkuje z
obniżonymi mocami, spłaca rachunek z bieżących wpływów, ogłaszane jest opóźnienie. Pełne bankructwo: M2.

## 5. Popyt

Zdarzenia popytowe i koniunktura mnożą zamówienia odbiorców końcowych (`finalDemand`). Odbiorca nadal płaci z
własnej gotówki, a producent jest ograniczony surowcami, zapasami i mocami. `SectorReport.finalDemand` zapisuje
faktyczne zamówienia wobec zwykłych przy tych samych cenach (z szumem tygodniowym).

## 6. Koniunktura

| Faza | Popyt gospodarstw | Popyt zewnętrzny | Min. długość | Szansa wyjścia / tydz. | Dalej |
|---|---|---|---|---|---|
| Ekspansja | 104% | 110% | 20 | 3,5% | spowolnienie |
| Spowolnienie | 99% | 95% | 8 | 10% | recesja 55% / ekspansja 45% |
| Recesja | 94% | 82% | 12 | 7% | odbudowa |
| Odbudowa | 99% | 98% | 10 | 9% | ekspansja 85% / spowolnienie 15% |

Indeks popytu zbliża się do celu fazy o 15% luki tygodniowo (bezwładność) z błądzeniem ±0,6 punktu. Wskaźniki
wyliczone przez silnik wpływają **tylko na szanse przejść**, nie bezpośrednio na popyt (bez podwójnego liczenia):
ekspansja kończy się częściej przy niedoborach w ≥2 sektorach lub słabej gospodarce (gotówka gospodarstw <90% albo
zysk spółek <85% poziomu startowego), a słabość zwiększa wagę recesji. Brak banku centralnego, stóp i fiskusa.

Ocena fazy jest publikowana z 2-tygodniowym opóźnieniem.

## 7. Informacje

| Rodzaj | Znaczenie |
|---|---|
| Fakt | zdarzyło się i jest rozliczone |
| Ostrzeżenie / Prognoza | sygnał niekorzystny / korzystny albo zapowiedź końca |
| Niepotwierdzone | najsłabszy sygnał (plotka) |

Poziomy sygnałów i ich trafność w oknie 3 tygodni: plotka 20%, niskie 35%, podwyższone 55%, wysokie 75%.
Częstość fałszywych alarmów dla danego celu = `szansa prawdziwa × udział poziomu × (1 − p) / p`, dzięki czemu
podawane liczby są skalibrowane (test w `domino.test.ts`, pomiar w raporcie). Prawdziwy sygnał i fałszywy alarm
mają ten sam kształt danych. Część zdarzeń nie ma żadnego ostrzeżenia. Zapowiedź końca bywa przedwczesna.
Sygnał może zostać odwołany tylko upływem okna; poprawa konserwacji może zapobiec awarii, którą sygnalizowano.

## 8. Uprawnienia do zarządu

W `dom01` polecenie wykonuje się tylko, gdy autor miał kontrolę na początku tygodnia **i** ma ją po rozliczeniu
transakcji. Anulowane polecenie jest widoczne w raporcie tygodnia i w wiadomościach. Nowy właściciel wydaje
polecenia od następnego tygodnia. Polityka ustawiona we wcześniejszych tygodniach obowiązuje do końca tygodnia, w
którym zmienia się właściciel. Starsze konfiguracje zachowują dawną regułę.

## 9. Rywale

- Każda prognoza startuje od warunków obserwowanych: zmierzony popyt, trwające zdarzenia, raty napraw.
- Cztery najsilniejsze otwarte sygnały stają się scenariuszami ważonymi trafnością i ufnością danej osobowości.
- Ryzyko awarii (wzór z §4 na danych publicznych) obniża ocenę spółki.
- Rezerwa gotówki rośnie w ogłoszonej recesji lub przy dużym zagrożeniu posiadanych pakietów.
- Jako właściciele: nie dławią spółki w naprawie; po niedawnej awarii wzmacniają konserwację.

## 10. Warianty dynamiki

`DYNAMICS_PRESETS`: `calm` (częstość ×0,55, natężenie ×0,8), `standard` (domyślny, 1 / 1), `turbulent`
(×1,8 / ×1,2). W laboratorium: `--configs 'calm={"preset":"calm"}'`. Gra nie ma przełącznika.

## 11. Zapis i zgodność

Schemat zapisu 3. Stany: `world` (faza, zdarzenia, czasy ochronne — rozmiar ograniczony), `FirmState.repairDue`,
`FirmState.failures` (2 lata). Starsze kariery wczytują się bez `world` i grają dokładnie jak wcześniej (test na
odciskach z 0.1.1). Interfejs mówi o tym graczowi i przy nowej karierze przenosi stary zapis do osobnego miejsca.
