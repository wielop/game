# Rynek wierzytelności (FIN-07, balans `fin07`)

Kod: `engine/debt/` (`books.ts`, `lot.ts`, `value.ts`, `rules.ts`, `orders.ts`, `settle.ts`, `banks.ts`, `rescue.ts`,
`exposure.ts`, `use.ts`), zachowania `engine/ai/debt.ts`, parametry `engine/config/debt.ts`. Faktoring i odroczone
płatności: `FACTORING_DESIGN.md`. Pomiary: `FIN_07_REPORT.md`.

## Jedno zobowiązanie, jeden rekord

Wierzytelność **nie jest osobnym rekordem**. To istniejący kredyt (`Loan`, wierzyciel = `lender`) albo dług z
kontraktu (`ContractClaim`, wierzyciel = `creditor`; od FIN-07 także faktura `invoice`). `Receivable` w
`debt/books.ts` to wspólny widok obu. Sprzedaż to zapłata i zmiana pola wierzyciela; dłużnik, kwota, oprocentowanie,
terminy i zastaw zostają. Całość przechodzi na jednego nabywcę (bez transz). Lokaty nie podlegają obrotowi.

Po zmianie właściciela rekord dostaje `lot`: pierwotny wierzyciel, koszt, koszt niezwrócony, kupione saldo, kupione
odsetki, otrzymane pieniądze, zrealizowany wynik, historia właścicieli (do 8 zmian).

| Pojęcie | Skąd |
|---|---|
| Nominał | saldo długu (kapitał + należne odsetki) |
| Wartość księgowa | `carrying`: saldo − odpis; po zakupie najwyżej koszt niezwrócony + nowe odsetki |
| Cena ostatniej transakcji | `debt.trades` — tylko informacja, nie wycenia niczyjego portfela |
| Wartość ekonomiczna i oczekiwany odzysk | `appraiseReceivable` (szacunek modelowy) |

Status: spłacana w terminie, zaległa, niewykonana (4 tygodnie), spłacona. Odpisy: kredyty jak w FIN-01; długi z
kontraktów: 1% w terminie, 50% zaległe, 100% niewykonane.

## Rynek wtórny

| Polecenie | Skutek |
|---|---|
| `debt-sell` | oferta sprzedaży (4 tygodnie); jedna na wierzytelność, nowa zastępuje starą |
| `debt-buy` | przyjęcie oferty od tygodnia po wystawieniu; kilku chętnych — kolejność losowana z seeda |
| `debt-bid` | wiążąca oferta zakupu (2 tygodnie); cena trafia do depozytu |
| `debt-answer` | właściciel przyjmuje, odrzuca albo kontruje (kontroferta = oferta tylko dla oferenta) |
| `debt-withdraw` | wycofanie niezrealizowanej oferty |
| `debt-factor` | natychmiastowa sprzedaż faktury bankowi po jego dzisiejszej cenie |
| `debt-delegate` | zarząd spółki gracza sam sprzedaje faktury i odpowiada na oferty |

**Spłata w trakcie oferty:** cena maleje proporcjonalnie do salda i nigdy nie rośnie (nadwyżka depozytu wraca).
Pełna spłata, pogorszenie statusu albo zmiana właściciela unieważniają ofertę — trzeba ją złożyć ponownie. Nowej
wierzytelności nie można sprzedać w tygodniu powstania.

**Kto może kupić:** inwestorzy i wypłacalne banki. Nie: dłużnik, właściciel zastawionych udziałów, a przy sprzedaży
przez spółkę — jej kontrolujący i udziałowcy od 10% (ochrona mniejszości). Spółki niczego nie kupują.

**Ceny:** inwestor i bank sprzedają od 1 $ do 120% salda (faktury i roszczenia do 100%). Spółka sprzedaje co najmniej za
85% wartości z modelu.

**Kolejność tygodnia:** rynek udziałów → finanse (spłaty gracza) → rynek wierzytelności (najpierw dostosowanie ofert,
wycofania, odpowiedzi, zakupy, faktoring, nowe oferty) → kontrakty → zarządy i banki → produkcja → zapłata długów
kontraktowych → rachunki spółek → raty inwestorów, egzekucje. Płatności tygodnia trafiają już do nowego wierzyciela.

## Wycena

Wejście wyłącznie publiczne: harmonogram, oprocentowanie, status, gotówka, przychody i inne raty dłużnika, zaległości,
ryzyko z oceny kredytowej, ostrożna wartość zastawu. Trzy scenariusze z wagami **nieskalibrowanymi** (opisane w grze
jako szacunek):

| Scenariusz | Przepływy |
|---|---|
| pełna spłata | harmonogram; zaległy o 4 tyg. później; niewykonany rozłożony na pół roku |
| częściowy odzysk | najwyżej 85% salda z gotówki, przepływów i 60% zastawu |
| niekorzystny | najwyżej 50% salda: 35% zastawu po kosztach egzekucji i 5% wolnej gotówki, po pół roku |

Dyskonto 30% rocznie (bez `Math.pow`). Prognozowana stopa = (oczekiwany odzysk − cena)/cena w przeliczeniu na rok.

## Księgowość i ranking

- **Sprzedający:** wynik = cena − wartość księgowa (bank: `saleResult`; spółka: `receivables` w wyniku netto).
- **Nabywca:** w rankingu najwyżej koszt, więc zakup nie tworzy zysku. Wpłata zwraca koszt proporcjonalnie do
  spłacanego kupionego salda; reszta i odsetki naliczone po zakupie to wynik. Zamknięcie z niezwróconym kosztem =
  strata tego kosztu. Przy pogorszeniu wartość spada do salda minus odpis.
- **Ranking:** `financePosition` liczy kredyty i długi kontraktowe po wartości księgowej; pieniądze w depozycie ofert
  należą nadal do oferenta.
- **Spółki:** `advances` zawiera należności po wartości księgowej, `owed` pełne długi; zmiana odpisu wchodzi do wyniku
  netto (niezmiennik Δkapitału = wynik − dywidendy trzyma).
- **Para współpracujących inwestorów** może przez wzajemne sprzedaże podnieść łączny wynik najwyżej do wartości, w
  jakiej dług niósł pierwotny kredytodawca (saldo − odpis), nigdy ponad. Rywale nie przepłacają na życzenie.

## Zabezpieczenia

Zastaw jest częścią kredytu, więc przechodzi z nim; nie powstaje nowy, udziały zostają u właściciela. Egzekucja tylko
po niewykonaniu. Udziały są niepodzielne: wierzyciel bierze tyle, ile potrzeba, i **dopłaca dotychczasowemu
właścicielowi nadwyżkę wartości** ponad dług; bez gotówki bierze o udział mniej, a reszta długu zostaje.

## Pierwszeństwo przed FIN-13

1. Koszty tygodnia: stałe, zaległe i magazynowe z gotówki ponad kapitał obrotowy, potem dostawy i płace.
2. Wymagalne długi z kontraktów (w tym faktury) z gotówki ponad kapitał obrotowy następnego tygodnia: starsze terminy
   najpierw, równe terminy proporcjonalnie, bez względu na właściciela. Faktury niewymagalne nie są płacone wcześniej.
3. Naprawy, potem raty kredytów (kolejność bez zmian względem FIN-05).
4. Konserwacja, inwestycje, dywidendy. Dywidend nie ma przy przeterminowanym długu, a gotówkę na otwarte faktury
   trzeba zostawić.

Niezapłacone długi zostają w silniku niezależnie od końca kontraktu, archiwizacji i zmiany właściciela spółki.

## Finansowanie ratunkowe

Cel kredytu `rescue` (FIN-01 rozszerzone): tylko gdy `rescueNeed` > 0 (zaległe koszty, przeterminowane długi i raty,
naprawa, wznowienie po przestoju z braku gotówki, stojący projekt), najwyżej 125% potrzeby. Ocena jak zwykłego kredytu
plus 15 pkt ryzyka; spłata musi wynikać z historycznych zysków albo zastawu. Union Bank odmawia, Sterling finansuje,
prywatny pożyczkodawca może świadomie pożyczyć spółce z zaległym (nie: niewykonanym) kredytem. Brak prawa do
zarządzania i pierwszeństwa. Silnik zapisuje, na co poszły pieniądze (`loan.use`: najpierw zaległości, faktury, raty,
naprawy, potem bieżące płace i surowce — pieniądz jest zamienny, to kolejność przypisania).

## Zachowania

- **Banki:** sprzedają kredyt przy braku płynności (93% wartości), koncentracji (98%), kłopotach dłużnika (103%) albo
  stopie niższej niż dzisiejsza (po wartości); przy dużym portfelu najwyżej jeden zdrowy kredyt ponad wartość.
  Odpowiadają na oferty, kupują faktury (patrz faktoring).
- **Rywale:** `DEBT_STYLES` — Crowe długi zagrożone i zabezpieczone, Sterling i Brandt spłacane i faktury, Mercer
  negocjuje, Kane długi zabezpieczone strategicznymi udziałami, Voss porównuje z udziałami; Wolfe, Reyes i Cross nie
  kupują długów. Te same polecenia i `checkOrders` co gracz.

## Informacje

Publiczne: kredyty (jak dotąd), oferty, transakcje, długi kontraktowe wystawione, przeterminowane albo trzymane przez
banki i inwestorów. Ceny kontraktów i faktury w terminie znają strony. Interfejs pokazuje graczowi tylko jego oferty;
dane ofert są technicznie we wspólnym widoku (jak oferty pakietowe), komputer czyta tylko dotyczące siebie.

## Pod FIN-13

Stałe identyfikatory, jawny właściciel, odpisy, historia płatności i niezapłacone długi z terminami są gotowe do
postępowania z masą majątku. Umorzeń, układów i likwidacji nie ma.
