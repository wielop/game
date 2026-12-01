# Kontrakty dostaw (FIN-05, balans `fin05`)

Kod: `engine/contracts/` (`books.ts`, `terms.ts`, `assess.ts`, `orders.ts`, `settle.ts`, `public.ts`), zarządy
`engine/ai/contracts.ts`, parametry `engine/config/contracts.ts`. Rozliczenia: `CONTRACT_SETTLEMENT_DESIGN.md`.
Pomiary: `FIN_05_REPORT.md`.

## Umowa (`SupplyContract`)

Stały identyfikator, dostawca, odbiorca (zawsze dwie działające spółki), towar (branża dostawcy), ilość tygodniowa,
okres, opóźnienie startu, cena (stała albo mnożnik ceny referencyjnej), przedpłata, rezerwacja mocy, opłata za
nieodebrane, kara; daty, wartość szacowana przy podpisie, dostarczone i rozliczone ilości i kwoty, przedpłata do
rozliczenia, zaległa ilość do uzupełnienia, braki obu stron, serie niewykonań, naliczone kary, historia 13 dostaw,
status (`active`, `breached`, `suspended`, `completed`, `terminated`). „Oferta” i „negocjacje” to `ContractOffer`.

## Uprawnienia

Umowę w imieniu spółki zawiera tylko jej kontrolujący albo zarząd. Inwestor nie kupuje towarów na własne konto.
Zmiana właściciela niczego nie anuluje. Budowy (spółki jeszcze nieuruchomione) nie zawierają kontraktów.

## Negocjacje

Oferta powstaje w tygodniu `t`, odpowiedzieć można w `t+1` i `t+2`. Druga strona przyjmuje, odrzuca albo składa
kontrpropozycję (najwyżej 3 rundy). Oferta **wiążąca** blokuje przedpłatę kupującego w depozycie albo wolne moce
sprzedającego i jej przyjęcie nie może się nie udać; **niewiążąca** jest przy przyjęciu sprawdzana ponownie i w razie
braku gotówki lub mocy odrzucana z podanym powodem. Pierwsza dostawa po 1–4 tygodniach od podpisu.

## Warunki dopuszczalne (te same dla gracza i zarządów, `termsError`)

| Reguła | Wartość |
|---|---|
| Okresy | 4, 13, 26, 52 tyg. |
| Cena stała / mnożnik | 70–140% / 85–115% ceny referencyjnej |
| Przedpłata | do 40% wartości |
| Kara umowna | 5–25% wartości niewykonanej, łącznie najwyżej 8 tygodni |
| Opłata za nieodebrane | do 30% |
| Moce dostawcy | umowy łącznie do 85%, w tym zarezerwowane do 50% (liczy się trwająca rozbudowa) |
| Potrzeby odbiorcy | najwyżej 120% zużycia przy pełnych mocach i tygodniowych zamówień projektów |
| Umów na spółkę | 6 |
| Rezerwacja mocy | opłata ≥ 10% oraz cena ≥ rynkowej albo przedpłata ≥ 10% |

## Spółki powiązane

Powiązane są spółki, gdy ten sam inwestor kieruje jedną z nich i ma co najmniej 10% drugiej. Wtedy: tylko cena
indeksowana 97–103%, bez przedpłat, kar i opłat; rozwiązanie darmowe. Premii za integrację nie ma — korzyścią jest
tylko pierwszeństwo dostaw.

## Informacje

Publiczne: strony, towar, ilość, okres, rezerwacja i serie niewykonań. Ceny, przedpłaty, kary i historia — tylko dla
umów obejmujących co najmniej 25% mocy dostawcy. Oferty i długi z umów widzą strony. Wiadomości: nowy kontrakt,
renegocjacja, niepełna dostawa, brak płatności, rozwiązanie, przekroczenie 25/40/55% mocy branży w umowach.

## Zarządy i rywale

Zarząd działa w spółce bez właściciela, w spółce rywala (z jego charakterem) i w spółce gracza tylko po zaznaczeniu
delegacji. Ocenia warunki funkcją `valueTerms`: cena wobec spodziewanej (trend 8 tyg., niezaspokojone zamówienia,
opublikowana koniunktura), pewność dostaw, wolne moce, wartość pieniędzy z góry, elastyczność, kłopoty kontrahenta.
Poniżej progu kontruje cenę albo odrzuca. Co 6 tygodni proponuje najwyżej jedną umowę: najpierw materiały do
projektu, potem surowce (gdy brakuje, drożeją albo charakter lubi pewność), a przy wykorzystaniu mocy poniżej 80%
szuka odbiorcy. Po 4 tygodniach niewykonania partnera rozwiązuje umowę bez opłat.

| Rywal | Zachowanie |
|---|---|
| Kane | duże pokrycie, rezerwuje moce, godzi się dopłacić |
| Hale | długie umowy pod rozwój przemysłu |
| Mercer, Raman, Duval | szukają dostawców we własnej grupie |
| Voss | wybiera cenę stałą przy rosnącym trendzie, wysoki próg |
| Crowe | płaci z góry dostawcom bez gotówki |
| pozostali | okresy i progi wg `CONTRACT_STYLES` |

## Rozszerzenia

FIN-07: `ContractClaim.id` jest stały, wierzycielem jest `creditor` — przelew wierzytelności to zapłata i zmiana tego
pola. FIN-13: niezapłacone roszczenia zostają jawne.

## FIN-07

Doszedł warunek „płatność za dostawę” (od razu, 2, 4, 8 tygodni) z limitami kredytu kupieckiego i premią cenową za
czekanie. Wierzycielem długu z kontraktu może być już bank lub inwestor. Opis: `FACTORING_DESIGN.md`.
