# Model ekonomiczny

Parametry: wersjonowane konfiguracje w `src/engine/config/` (`balance.ts` — typ i `0.1.0`, `versions.ts` —
rejestr i wersja domyślna), scenariusze: `config/scenarios.ts`. Gra zapamiętuje wersję, z którą ją zaczęto.

## Kolejność tygodnia (`engine/turn.ts`)

1. Rywale decydują na podstawie publicznego widoku z początku tygodnia (nie widzą zleceń gracza).
2. Walidacja wszystkich zleceń względem stanu otwarcia (gotówka, udziały, limit 3 działań).
3. Giełda: wszystkie sprzedaże, potem wszystkie zakupy, po kursie z poprzedniego zamknięcia.
4. Decyzje zarządów wchodzą w życie. W `dom01` tylko wtedy, gdy autor po transakcjach nadal ma kontrolę
   (starsze konfiguracje: przed transakcjami, bez tego warunku).
5. Zdarzenia ustalają moce, koszt pracy i popyt końcowy. Plan popytu (od końca łańcucha), potem dostawy i produkcja (od energii).
   Płatności: zaległości, koszty stałe, towary, płace.
6. Księgi spółek: wynik, zapasy; rata naprawy po awarii; zużycie infrastruktury i płatność za konserwację; amortyzacja.
7. Dywidendy.
8. Nowe ceny towarów, wyceny, kontrola, raporty, wiadomości, ranking.
9. Niezmienniki. Jakikolwiek błąd unieważnia cały tydzień.

## Produkcja

- Kolejność: energia → ruda → transport → stal → żywność → budownictwo.
- Popyt przemysłowy wynika z receptur i planów (moce, gotówka, opłacalność), popyt końcowy z konfiguracji.
- Plan sektora dzielony między firmy proporcjonalnie do mocy, z limitami (water filling).
- Niedobór: gospodarstwa mają pierwszeństwo dla energii i transportu, reszta proporcjonalnie.
- Energia, transport i budownictwo wygasają; ruda, stal i żywność mogą leżeć w zapasach.
- Surowiec dostarczony, a niewykorzystany z powodu innego braku: opłacony; nietrwały jest stratą, trwały zapasem.
- Firma płaci najpierw zaległości i koszty stałe. Produkcję ogranicza gotówka z początku tygodnia.
  Nieopłacone koszty stałe to zaległość (jedyne zobowiązanie w M1), blokuje dywidendy.

## Popyt końcowy

`popyt = baza × clamp((cena/bazowa)^−e, 0,5, 1,5) × (1 ± 4%)`, ograniczony gotówką kupującego.
Elastyczności: żywność 0,25, energia gospodarstw 0,15, budownictwo 0,9, eksport stali 0,8.

## Ceny

```
niedobór:   presja = zamówienia / dostawy − 1
nadpodaż:   presja = zamówienia / oferta − 1      (oferta = produkcja + zapas producenta)
presja     = clamp(presja, −0,5, 2)
cel        = bazowa × exp(0,7 × presja)
nowa       = clamp(stara + 0,55 × (cel − stara), 0,8 × stara, 1,3 × stara)
```

Transakcje tygodnia rozliczają się po cenie z jego początku. Wolne moce nie są podażą.

## Rachunkowość spółek

```
EBITDA        = przychody − surowce − płace − straty − koszty stałe
wynik netto   = EBITDA − amortyzacja (2% majątku z początku tygodnia)
kapitał       = gotówka + zapasy po koszcie + majątek − zaległości
Δ kapitału    = wynik netto − dywidendy          (sprawdzane co tydzień dla każdej spółki)
```

## Konserwacja i stan techniczny (gdy konfiguracja ją włącza)

Trzy osobne rzeczy, każda liczona raz:

| | Co to jest | Pieniądze | Wynik | Wycena |
|---|---|---|---|---|
| Amortyzacja | księgowy spadek majątku | brak | wynik netto | nie (próg liczony od wartości odtworzeniowej) |
| Zużycie | fizyczna utrata stanu | brak | brak | zaległa naprawa odejmowana raz |
| Konserwacja | płatność przywracająca stan | spółka → rynek zewnętrzny | koszt w EBITDA | w zysku do wyceny koszt **wymagany**, nie wydany |

```
zużycie     = starzenie + praca × produkcja / moce nominalne            (stan w ppm, 100% = nowy)
koszt       = punkty stanu × costFactor × sectorCost × wartość odtworzeniowa
wydatek     = min(koszt (poziom × zużycie, nie ponad 100%), gotówka)    (nigdy nie tworzy długu)
moce        = nominalne × clamp(1 − capacityPenalty × max(0, próg − stan), min, 1)
EBITDA do wyceny = EBITDA − (wymagana konserwacja zamiast wydanej)
```

Poziomy: wstrzymana 0, ograniczona 0,5, standardowa 1, wzmożona 1,5 zużycia. Zarząd autonomiczny: standard,
wzmożona poniżej progu `intensiveBelow`, ograniczona przy braku gotówki. Zaniedbanie zostawia gotówkę w spółce,
ale o tyle samo rośnie zaległa naprawa, więc **nie da się nim napompować wyceny** (test `neglect`).
Fundament pod awarie (DOM-01): stan techniczny każdej spółki jest zapisywany co tydzień.

## Reguły kariery (`bal01`)

- **Gotówka obrotowa:** zaległości, koszty stałe, magazyn i konserwacja płacone są tylko z gotówki ponad tydzień
  kosztów produkcji przy dostępnych mocach. Niewypłacalna spółka nadal może pracować i spłacać dług.
- **Amortyzacja** zatrzymuje się na 40% wartości odtworzeniowej.
- **Obieg pieniądza** (po dywidendach, przelewy `circulation` na rynek zewnętrzny): gospodarstwa — wszystko ponad
  750 tys.; fundusz — wszystko ponad 3 mln; inwestorzy — 5% nadwyżki ponad 1 mln tygodniowo; spółki — 5% nadwyżki
  ponad 5 rezerw gotówki. Dla spółki to koszt w wyniku netto (nie w EBITDA).
- **Giełda przy małej gotówce funduszu:** sprzedaż większa niż gotówka funduszu jest odrzucana lub dzielona.
- **Historia:** kariera trzyma 52 tygodnie szczegółów; starsze transakcje są zsumowane w saldach kontrolnych, a
  wyniki życiowe inwestorów w `totals`. Odcięcie historii nie zmienia przebiegu gry (test).

## Produkcja na zapas (opcja, domyślnie wyłączona)

Producenci rudy, stali i żywności planują `zamówienia z poprzedniego tygodnia × (1 + bufor)`. Niesprzedane
trafia do zapasu z tygodniowym kosztem składowania (płatność na rynek zewnętrzny). Dyskonto cenowe zaczyna się
dopiero powyżej `popyt × (1 + bufor)`. Wynik eksperymentów: `BALANCE_01.md`.

## Wycena

```
EBITDAn  = średnia z 4 ostatnich tygodni (start: estymata spokojnego tygodnia)
EV       = max(0,55 × majątek, 16 × max(0, EBITDAn))
wartość  = max(0, EV + gotówka + 0,7 × zapasy − zaległości)
kurs     = wartość / 100
```

Gotówka obrotowa jest liczona raz (w „gotówce”); EV nie zawiera osobnej korekty kapitału obrotowego.

## Giełda

- Kupno k-tego udziału: `kurs × (1 + 0,02 + 0,005 × max(0, k − 5))`; sprzedaż analogicznie w dół.
- Kontrahentem jest Fundusz rynku; udziały i gotówka muszą istnieć. Transakcje nie zmieniają kursu fundamentalnego.
- 51 udziałów daje kontrolę od następnego tygodnia.

## Wynik inwestora

- **Realizowalny** (ranking): gotówka + przychód ze sprzedaży każdego pakietu dziś jednym blokiem.
- **Papierowy**: gotówka + udziały po kursie.

## Pieniądz

Zamknięta pula 19,03 mln $ na 22 kontach (sektor publiczny i dwie instytucje finansowe są jeszcze nieaktywne).
Konserwacja i magazynowanie trafiają na rynek zewnętrzny.
Płace → gospodarstwa; koszty stałe → rynek zewnętrzny; rynek zewnętrzny płaci za budownictwo i stal.
Każdy ruch to transakcja: płatnik, odbiorca, kwota, powód, referencja, tydzień, numer.

## Żywa gospodarka (`dom01`, scenariusz `living-economy`)

Pełny opis: `DOMINO_SYSTEM.md`. Zmiany w rachunkach:

- popyt końcowy = elastyczność × szum × koniunktura × zdarzenia (łącznie w granicach 55–150%);
- koszt pracy w żywności może być niższy po dobrych zbiorach;
- `netIncome = EBITDA − amortyzacja − danina − naprawy`; naprawy to osobna pozycja raportu i księgi (`repair`);
- spłata naprawy ma pierwszeństwo przed kosztami stałymi; do spłaty brak dywidend;
- wycena odejmuje niezapłacony rachunek za naprawę razem z kosztem zużycia; sama naprawa nie wchodzi do
  znormalizowanego zysku (jest jednorazowa), ale utracone moce tak.

## Rynek kapitałowy (`mkt01`)

Pełny opis: `MARKET_DESIGN.md`. Zastępuje sekcje „Wycena”, „Giełda” i „Wynik inwestora” w nowych karierach:
handel z limitami w tygodniowej aukcji i oferty pakietowe, wycena z trwałego zysku, ranking po majątku netto,
bez limitu trzech działań. Pieniądze płacone za udziały trafiają bezpośrednio do sprzedającego.

## Inwestycje, magazyny i import (`corp01`)

Pełny opis: `CORPORATE_MANAGEMENT.md`. Zmiany w rachunkach: parametry spółki z `profile()`; kapitał własny
obejmuje inwestycje w budowie; `netIncome = EBITDA − amortyzacja − danina − naprawy − spisane nakłady`; płatności
inwestycyjne (`capex`) nie są kosztem; dywidendy i danina omijają pieniądze na niezapłacone raty; import to płatność
do rynku zewnętrznego poza krajową produkcją; magazynowanie 0,4% ceny bazowej tygodniowo.

## Duży świat (`world01`, WORLD-01)

48 spółek, 12 sektorów, 16 inwestorów: `WORLD_DESIGN.md` i `SECTOR_MODEL.md`. Różnice wobec `corp01`: popyt
gospodarstw z dochodu i oszczędności, trend popytu eksportowego, zdarzenia nowych sektorów (maks. 8 naraz), import
czterech surowców i półproduktów, kalibrowane salda kont, 150 zleceń tygodniowo (limit techniczny), księga 6 tygodni.

### Wydatki inwestycyjne a popyt krajowy

> **Od 0.1.6 (`eco13`) wdrożone** — patrz sekcja „Popyt inwestycyjny” niżej. Poniższy akapit opisuje `world01`.

Nadal trafiają na rynek zewnętrzny. Prototyp (`scripts/lab/capex-orders.ts`, 104 tygodnie, 2 światy, założony podział
50% budownictwo / 25% stal / 25% elektronika): jako zamówienia krajowe byłyby to średnio 9–12% produkcji budownictwa
i 4–8% stali i elektroniki, ale w szczytach **44–49%** budownictwa i 22–33% pozostałych. Tak skokowy popyt wymaga
kolejki zamówień, rezerwacji mocy i dostaw w czasie — inaczej wywoła skoki cen i niedokończone projekty. Przeniesione
do ECO-13.

## Popyt inwestycyjny (`eco13`, ECO-13A)

Czwarta kategoria popytu obok gospodarstw, eksportu i przemysłu (zapasy surowców są częścią przemysłu). Zasady:
`INVESTMENT_DEMAND_DESIGN.md`, `ORDER_BACKLOG_SYSTEM.md`. `engine/economy.ts` zapisuje co tydzień: płace, dochód i
oszczędności gospodarstw, wydatki, **indeks cen koszyka** (stałe udziały popytu gospodarstw: Σ jednostki × cena /
Σ jednostki × cena bazowa), realną konsumpcję (ilości w cenach bazowych), dobra podstawowe (energia, paliwa,
transport, żywność, najem) i uznaniowe, eksport, inwestycje, produkcję brutto (nie PKB), wykorzystanie mocy,
portfel zamówień, przepływy pieniądza i salda pięciu grup kont.

### Obieg pieniądza — wszystkie transfery automatyczne

| Transfer | Reguła w `world01` / `eco13` |
|---|---|
| Nadwyżka gospodarstw → zagranica | całość powyżej 25 mln $ (w praktyce nieosiągane) |
| Nadwyżka funduszu → zagranica | całość powyżej 14 mln $ (**aktywne co tydzień**) |
| Danina inwestorów | 5% gotówki powyżej 1 mln $ |
| Danina spółek | 5% gotówki powyżej 5 rezerw (i zobowiązań inwestycyjnych) |

Raport WORLD-01 pokazywał „daninę 0”, bo mierzył tylko daninę spółek. Transfer funduszu działał i był duży
(rząd 0,3 mln $ tygodniowo). Pełna reforma obiegu: ECO-13B.

## Konkurencja producentów (`corp02`, CORP-02)

Zasady: `PRODUCT_MARKET_DESIGN.md`. Zamiast jednej ceny sektora każda spółka ma ofertę, a przydział sprzedaży zależy
od wyboru kupujących i mocy. Popyt końcowy reaguje na średnią cenę ofert.

### Kierunek ECO-13B (niewdrożony)

- Oddzielić animatora rynku od długoterminowych inwestorów instytucjonalnych (dziś jeden fundusz robi obie rzeczy).
- Gospodarstwa mogą posiadać aktywa finansowe przez fundusze; ich dochód z dywidend wynika z faktycznie posiadanych
  udziałów.
- Przyszłe podatki i wydatki sektora publicznego.
- Jawny bilans wymiany zagranicznej.
- Żadne cudze dywidendy nie trafiają do gospodarstw automatycznie: każda wypłata ma podstawę i rozliczenie.

## Nowe spółki i obieg pieniądza (`world02`)

Założenie i budowa przesuwają gotówkę inwestorów na konta nowych spółek, a stamtąd — przez dostawy — do producentów
i na rynek zewnętrzny. Emisje przesuwają gotówkę inwestorów do spółek. Konto `escrow` przechowuje pieniądze otwartych
wezwań i rund (suma musi się zgadzać). Nowe moce nie tworzą popytu końcowego. Daniny i transfery nadwyżek bez zmian.

## Danina od bezczynnej gotówki — dług projektowy

Właściciel **nie akceptuje** jej jako mechaniki docelowej. Działa tymczasowo, bo bez niej kariera zamiera.
Parametry: `balance.circulation` (próg i stawka osobno dla gospodarstw, funduszu, inwestorów i spółek).
Inwestora (gracza i rywali) dotyczy 5% tygodniowo od gotówki ponad 1 mln $; pobrania widać w raporcie tygodnia,
w Finansach i w Bilansie. W laboratorium można ją wyłączyć: `--configs 'x={"levy":false}'`.
Zastąpić naturalnym obiegiem kapitału przed ostatecznym balansem finansowania (decyzja: ECO-13).

## Scenariusz referencyjny „Kryzys energetyczny” (stare kariery i testy)

Tydzień 2: ostrzeżenie o zaległościach Nord Energy. Tydzień 3: raport o ryzyku. Produkcja tygodni 4–6: −60% mocy
Nord (140 → 95 jednostek energii). Tydzień 7: pełne moce. Informacja o awarii pojawia się dopiero po rozliczeniu
tygodnia 4 — wcześniej gracz ma tylko sygnały.

## Zweryfikowane względem referencji

`reference-baseline` i `reference-shock` (bez finansów, elastyczności, zapasów, dywidend i wahań) odtwarzają
`stress_test_results.csv` we wszystkich 12 tygodniach z odchyleniem ≤ 0,00005.
Rozszerzenia (elastyczność, zapasy, dywidendy, wahania) **nie** mają zewnętrznej referencji — chronią je tylko
testy niezmienników i symulacje.

## Obieg pieniądza od 0.1.9 (`eco13b`, ECO-13B)

Pełny opis i audyt przepływów: `MONETARY_CIRCULATION_DESIGN.md`. Wobec `world02`:

- po rozliczeniu dywidend instytucje księgują dochód (dywidendy i zyski ze sprzedaży), a co 4 tygodnie animator
  oddaje nadwyżkę kapitału właścicielom, fundusz oszczędnościowy wypłaca gospodarstwom 75% dochodu i zwraca część
  nadmiarowej gotówki;
- połowa kosztów stałych, konserwacji, magazynowania i napraw to płatność `services` dla gospodarstw;
- popyt gospodarstw: praca i kapitał osobno; nadwyżka ponad budżet startowy częściowo na zakupy za granicą
  (`consumerImports`);
- popyt eksportowy mnożony przez budżet zagranicy (zarobek + część rezerw);
- z potrąceń „obiegu” została tylko danina od gotówki inwestorów.

Sekcje wyżej o transferach nadwyżek opisują starsze konfiguracje.

## Kredyt i oszczędności od 0.2.0 (`fin01`)

Opis: `FINANCIAL_SYSTEM_DESIGN.md`, `CREDIT_AND_COLLATERAL_DESIGN.md`. W kolejności tygodnia: po giełdzie rozliczane
są zlecenia finansowe (spłaty, wypłaty, przyjęte oferty, kredyty, lokaty, wnioski i oferty); zarządy mogą pożyczyć
przy przeglądzie; spółka płaci raty po płacach, przed konserwacją, inwestycjami i dywidendami; po dywidendach i
instytucjach płacą inwestorzy i budowy, następuje egzekucja zabezpieczeń, wypłata lokat, koszty banków i rezerwy.

Wycena spółki: `… − zaległości − zaległa konserwacja − dług`; pożyczona gotówka jest w gotówce, więc dług liczy się
dokładnie raz. Kapitał księgowy odejmuje dług; odsetki są kosztem w wyniku netto (nie w EBITDA).

## Kontrakty dostaw od 0.2.1 (`fin05`)

Umowy między spółkami wchodzą w przydział towarów przed rynkiem otwartym: potrzeby podstawowe gospodarstw → umowy z
rezerwacją → pozostałe umowy → rynek. Ilość z umowy zastępuje zamówienie na rynku, więc popytu nie liczy się dwa
razy. Przed produkcją zarządy i strony negocjują; po dostawach zalicza się przedpłaty, nalicza kary i płaci zaległe
roszczenia. Ceny z umów nie wpływają na cenę referencyjną. Szczegóły: `CONTRACT_SETTLEMENT_DESIGN.md`.

## Wierzytelności od 0.2.2 (`fin07`)

Rynek wierzytelności rozlicza się po finansach, przed kontraktami i produkcją. Dostawy na kredyt nie ruszają
gotówki w tygodniu dostawy (przychód i należność / towar i zobowiązanie). Po zapłacie długów kontraktowych liczone są
odpisy należności; spółka ma w wyniku netto pozycję `receivables` (odpis, jego rozwiązanie, wynik sprzedaży), więc
Δ kapitału = wynik − dywidendy nadal się zgadza. Dywidendy blokuje tylko przeterminowany dług; gotówka na otwarte
faktury zostaje w spółce. Majątek inwestora liczy kupione wierzytelności najwyżej po koszcie. Pierwszeństwo płatności:
`DEBT_MARKET_DESIGN.md`.
