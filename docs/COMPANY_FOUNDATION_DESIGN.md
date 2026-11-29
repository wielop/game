# Zakładanie przedsiębiorstw (WORLD-02, 0.1.8, balans `world02`)

Kod: `engine/ventures.ts`, parametry `engine/config/ventures.ts`. Starsze balanse mają stałą listę spółek.

## Trzy poziomy opisu świata

| Poziom | Gdzie | Zmienny? |
|---|---|---|
| Definicja początkowa (48 spółek) | `WorldDefinition` | nie |
| Rejestr spółek kariery | `GameState.companies` (działające), `GameState.ventures` (w drodze) | tak |
| Stan spółki | `GameState.firms`, konta, udziały | tak |

`balanceOf(stan)` składa świat kariery z definicji i rejestru; konfiguracja balansu się nie zmienia. Identyfikator
nowej spółki (`x<tydzień>-<skrót założyciela, sektora, nazwy, wielkości i technologii>`) jest deterministyczny;
identyfikatory wcześniejszych spółek i klucze losowań innych podmiotów się nie przesuwają.

## Cykl życia

| Stan | Znaczenie |
|---|---|
| zbiera kapitał (`raising`) | wkład założyciela zablokowany na koncie `escrow` |
| w budowie (`building`) | kapitał na koncie spółki, udziały, zamówienia inwestycyjne; zero przychodów |
| wstrzymana | budowa zatrzymana przez właściciela lub z braku budżetu |
| działa | pełnoprawna spółka, na start **prywatna** |
| porzucona | niewydana gotówka wraca do udziałowców; wydana przepada |

Spółek działających się nie usuwa; bankructwa to FIN-13. Status „nieaktywna” nie jest jeszcze modelowany.

## Plan i koszt

- Moce = udział w mocach sektora z początku gry: mała 6% (8 tyg.), średnia 12% (12 tyg.), duża 22% (18 tyg.).
- Koszt budowy = wartość odtworzeniowa (2,5 × moce × cena bazowa × mnożnik majątku) × koszt budowy mocy sektora
  (ten sam co przy rozbudowie).
- Technologia: standardowa; nowoczesna (płace −10%, majątek +15%); oszczędna (płace i wsady −5%, majątek +8%).
- Kapitał = budowa + 15% rezerwy + 3 tygodnie kosztów obrotowych. Dzielony na 100 udziałów założycielskich.
- Przykład (start kariery): handel ok. 93 tys. $, żywność 161 tys. $, motoryzacja 196 tys. $, stal 248 tys. $,
  energetyka 387 tys. $ (wymaga współinwestorów).

## Runda założycielska

Założyciel obejmuje 20–100 udziałów. Przy 100 budowa rusza od razu. W przeciwnym razie w następnym tygodniu inni
mogą objąć resztę (nadsubskrypcja dzielona proporcjonalnie); przy sprzedaży poniżej minimum (≥ 85) pieniądze wracają
do założyciela. Udziały dostaje tylko ten, kto zapłacił; spółka może mieć mniej niż 100 udziałów.

## Budowa

Zamówienia jak w ECO-13A (receptura rozbudowy sektora): harmonogram, kolejki, opóźnienia, import zastępczy,
płatność przy odbiorze. Spółka nie wydaje kapitału obrotowego. Gdy budżet się kończy, budowa stoi, aż kontrolujący
(a bez niego założyciel) dopłaci nowe udziały albo porzuci projekt.

## Po uruchomieniu

Działa od następnego tygodnia: konkuruje ceną (CORP-02), ma autonomiczny zarząd, dywidendy standardowe. Popytu sama
nie tworzy. Do wyceny przez 26 tygodni liczy się wkład w majątek, malejący w miarę powstawania historii zysków
(**nie dodaje się** do wyceny z zysków — liczy się większa z wartości). Budowa w rankingu jest warta gotówkę i wkład
po koszcie.

## Rywale

Co tydzień jeden z inwestorów z cechą „zakłada” rozważa firmę: sektor wykorzystany w ≥ 88%, zysk tygodniowy ≥ 1/70
kosztu budowy, kupno zakładu nie wyraźnie tańsze, brak innej budowy w sektorze. Samodzielnie (Kane, Hale, Crowe,
Reyes) lub z partnerami (Mercer, Raman, Zieliński, Duval). Pozostali mogą dołączać do rund.

## Ograniczenia techniczne

Najwyżej 24 nowe spółki i 2 przedsięwzięcia jednego założyciela naraz. To limity programu (wydajność, brak
bankructw), nie mechanizm ekonomiczny.
