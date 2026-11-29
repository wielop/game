# Popyt inwestycyjny (ECO-13A, 0.1.6, balans `eco13`)

## Po co

Do 0.1.5 pieniądze z projektów szły w całości na rynek zewnętrzny. Teraz projekt kupuje **prawdziwe towary i usługi**:
budownictwo, stal, elektronikę (i pojazdy w logistyce) od krajowych producentów oraz sprzęt specjalistyczny z
zagranicy. Starsze balanse (`world01` i wcześniejsze) działają po staremu.

## Receptury inwestycyjne (udziały w wycenie projektu, ‰)

Konfiguracja: `engine/config/investment.ts`.

| Typ | Budownictwo | Stal | Elektronika | Pojazdy | Sprzęt z zagranicy |
|---|---|---|---|---|---|
| Rozbudowa (ogólna) | 500 | 200 | 150 | — | 150 |
| Automatyzacja | 100 | 100 | 500 | — | 300 |
| Efektywność | 150 | 150 | 400 | — | 300 |
| Remont | 400 | 200 | 100 | — | 300 |
| Magazyn | 600 | 200 | 100 | — | 100 |

Rozbudowa według sektora:

| Sektor | Budownictwo | Stal | Elektronika | Pojazdy | Sprzęt |
|---|---|---|---|---|---|
| Energetyka | 350 | 250 | 150 | — | 250 |
| Ropa i gaz | 350 | 300 | 100 | — | 250 |
| Nieruchomości | 750 | 150 | 50 | — | 50 |
| Handel | 650 | 100 | 150 | — | 100 |
| Elektronika | 300 | 100 | 200 | — | 400 |
| Logistyka | 250 | 150 | 100 | 350 | 150 |

Wielkość: duża rozbudowa przenosi 50‰ z budownictwa na sprzęt. Charakter: nowoczesne zakłady przenoszą 50‰ ze stali
na elektronikę.

Są to **zakupy bezpośrednie inwestora**. Stal kupiona przez inwestora jest osobnym zamówieniem, niezależnym od stali,
którą wykonawca budowlany zużywa jako wsad do swojej usługi — nic nie jest liczone dwa razy.

## Pozostałe parametry

| Parametr | Wartość | Znaczenie |
|---|---|---|
| `contingency` | 15% | zatwierdzony budżet ponad wycenę |
| `raiseStep` | 15% | jedna zgoda na większy budżet |
| `boardRaises` / `maxRaises` | 2 / 4 | ile razy zarząd / właściciel może podnieść budżet |
| `priceTolerance` | 1,3 | droższych niż 130% ceny z chwili zlecenia dostaw się nie kupuje |
| `spread` | 1 | dostawy rozłożone na (czas prac − 1) tygodni |
| `catchUp` | 1,5 | spóźnione zamówienie prosi najwyżej o 1,5 transzy na tydzień |
| `lateWeeks` | 2 | po tylu transzach opóźnienia wolno kupić zastępczo za granicą |
| Import zastępczy (jedn./tydz., narzut) | budownictwo 2,5 ×1,45; stal 5 ×1,3; elektronika 4 ×1,3; pojazdy 1,5 ×1,3 | limit dla całej gospodarki |
| Sprzęt zagraniczny | 1000 $/jedn., 300 jedn./tydz., pierwsza dostawa po 2 tyg. | limit dla całej gospodarki |
| `salvage` | 50% | część składowalnych materiałów wraca do magazynu po anulowaniu |
| `backlogWeight` | 35% | jak mocno zarząd liczy jednorazowe zamówienia w ocenie rozbudowy |
| `longestQueue` | 6 tyg. | przy dłuższej kolejce u dostawcy zarząd nie zaczyna (poza remontem) |

## Księgowość

- Płatność **przy odbiorze**, bez zaliczek: nie ma więc przychodów przed dostawą ani rozliczeń niewykonanych
  zamówień.
- Dostawa krajowa: kupujący płaci producentowi (`capex` w księdze), producent ma przychód, ponosi własne koszty
  i zwiększa produkcję; kupujący zwiększa inwestycje w toku (`inProgress`) — **nie** koszt bieżący.
- Dostawa zagraniczna: płatność na rynek zewnętrzny, również kapitalizowana.
- Ukończenie przenosi inwestycje w toku do majątku (amortyzacja od tej chwili).
- Anulowanie: koszt spisany w stratę, poza 50% dostarczonych **składowalnych surowców, których spółka sama używa**
  (wracają do zapasów po koszcie).
- Wartość spółki uznaje 50% nakładów w toku (jak od CORP-01), nigdy całość.
- Płynność: na inwestycje wolno wydać tylko gotówkę ponad tydzień pełnych kosztów i otwarte rachunki.
- Niezmienniki dodatkowe: suma wydatków zamówień = zapłacone; zapłacone ≤ budżet; dostarczone ≤ potrzeba; projekt
  kończy się tylko z kompletem dostaw.

## Zarządy i rywale

- Zarząd nie zaczyna projektu przy długiej kolejce u dostawców; w rozbudowie dolicza część otwartych zamówień i
  odejmuje moce, które konkurenci już budują.
- Rywale widzą te zamówienia, bo są publiczne i wchodzą do wspólnej prognozy. Każdy rywal ma własną listę ok. 45% spółek
  (oraz swoje i ulubione sektory) i to na nią patrzy najpierw; ceny i próg zakupu się nie zmieniają.

## Ceny

Bez zmian w mechanizmie. Zamówienia inwestycyjne wchodzą do popytu sektora tylko w wysokości bieżącej transzy,
więc zaległość nie zawyża cen w kolejnych tygodniach. Nadprodukcja obniża ceny jak dotąd.
