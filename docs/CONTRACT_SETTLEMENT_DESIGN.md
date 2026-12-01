# Rozliczanie kontraktów (FIN-05)

## Kolejność tygodnia

1. Rynek udziałów, finanse (FIN-01).
2. Zlecenia kontraktowe gracza i rywali (`settleContracts`): odpowiedzi, nowe oferty, rozwiązania, wstrzymania.
3. Zarządy (`boardContracts`) odpowiadają tylko na oferty z poprzednich tygodni i składają nowe; przeterminowane
   oferty wygasają, zablokowane pieniądze wracają.
4. Produkcja: `contractDues` podaje należne ilości po cenie z **otwarcia** tygodnia.
5. Zapłata dostaw, `bookDeliveries` (zaliczenie przedpłat, kary, opłaty, zakończenia), spłata zaległych roszczeń
   z gotówki ponad potrzeby produkcji.
6. Rachunki spółek, kredyty, konserwacja, inwestycje, dywidendy.

## W solverze produkcji

- **Popyt.** Odbiorca bierze `min(należne, potrzeba tygodnia + zapas do 3 tyg. dla towarów magazynowanych + zamówienie
  projektu)`. Ta ilość **zastępuje** jego zamówienie na rynku otwartym; producent planuje ją jako popyt pewny.
- **Marża.** Spółka poniżej kosztów nie produkuje na rynek, ale produkuje to, co obiecała. Odbiorca liczy opłacalność
  po cenach z umów.
- **Priorytet:** potrzeby podstawowe gospodarstw → umowy z rezerwacją → pozostałe umowy → rynek, eksport, inwestycje.
  Przy braku towaru umowy tego samego rzędu dzielone proporcjonalnie. Nic nie powstaje z niczego.
- **Pieniądze.** Towar dostaje tylko ten, kto zapłaci część gotówkową; niesprzedane wraca na rynek.
- **Zamówienia inwestycyjne.** Najpierw umowa (po swojej cenie, w ramach budżetu projektu), brak można kupić na rynku
  za pieniądze, których umowa nie wydała. Jedna dostawa liczy się raz.
- **Import.** Ilość w drodze z umowy nie jest kupowana za granicą.
- Ceny z umów nie wchodzą do średniej, za którą idzie cena referencyjna.

## Braki i kary

| Przyczyna | Skutek |
|---|---|
| Dostawca: brak mocy, surowców, awaria, brak gotówki, wstrzymanie | kara od brakującej ilości (z limitem); towar magazynowany można uzupełnić do 4 tyg. po końcu |
| Odbiorca: brak gotówki | towar nie trafia do niego; kara od nieodebranej ilości |
| Odbiorca: nie potrzebuje | opłata za nieodebrane, jeśli ją uzgodniono |

Energia i usługi nie przechodzą na kolejne tygodnie. Seria 4 tygodni poniżej 80% pozwala drugiej stronie wyjść bez
opłat (zarządy robią to same); po 8 tygodniach umowa rozwiązuje się sama. Samodzielne rozwiązanie kosztuje
`kara × min(8, pozostałe tygodnie) × wartość tygodniowa`. Renegocjacja i rozwiązanie bez kar wymagają zgody obu stron.

## Księgowość

| Zdarzenie | Gotówka | Aktywo | Zobowiązanie | Wynik |
|---|---|---|---|---|
| Podpisanie | — | — | — | — |
| Przedpłata | odbiorca → dostawca | odbiorca: przedpłata | dostawca | — |
| Oferta wiążąca z przedpłatą | odbiorca → depozyt | odbiorca | — | — |
| Dostawa | część ponad zaliczoną przedpłatę | zapas/projekt | dostawca zmniejsza | przychód i koszt pełnej wartości |
| Kara, opłata | gdy jest gotówka | roszczenie | roszczenie | koszt i przychód (w wyniku netto, nie w EBITDA) |
| Koniec z niewykorzystaną przedpłatą | gdy jest gotówka | roszczenie o zwrot | roszczenie | — |

`firm.advances` i `firm.owed` to dokładne sumy z umów (niezmiennik). Wycena: `+ advances − owed`; sam kontrakt nie ma
wartości — podnosi wycenę tylko przez wyniki, które naprawdę przyniesie. Przy zaległym roszczeniu nie ma dywidend, a
otrzymanej przedpłaty nie można wypłacić.

Roszczenia płacone są przed dywidendami z gotówki ponad kapitał obrotowy; nikt ich nie dopłaca.

## Kredyt

Ocena banku dolicza `owed` do długu, a umowy z solidnymi odbiorcami lekko podnoszą uznany przepływ (mnożnik 0,7 →
najwyżej 0,85) i obniżają ryzyko; koncentracja na jednym odbiorcy, kłopoty partnera i własne niewykonania je
podnoszą. Wartość przyszłych dostaw nie jest gotówką ani zabezpieczeniem.

## Okno historii

Rozliczone umowy zostają trzy okna kariery (156 tyg.), potem tylko sumy (`archive`); niespłacone roszczenia i ich
umowy — bez ograniczeń.

## Odroczona płatność (FIN-07)

Warunek `credit` kontraktu zamienia część gotówkową dostawy w fakturę z terminem; patrz `FACTORING_DESIGN.md`.
W `fin07` zaległe długi kontraktowe płaci się według tygodnia terminu, a równe terminy proporcjonalnie.
