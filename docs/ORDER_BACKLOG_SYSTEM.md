# Zamówienia i portfele zamówień (ECO-13A)

## `InvestmentOrder`

Pola: identyfikator, projekt, kupujący, dostawca (sektor albo `equipment`), potrzebna i dostarczona ilość (w tym z
zagranicy), cena odniesienia, cena maksymalna, zabezpieczony budżet, wydano, tydzień pierwszej dostawy, planowany
koniec, status, powód opóźnienia, ostatnie 8 płatności. W księdze każda płatność ma `ref` = identyfikator zamówienia.

Statusy: oczekuje, częściowo, zrealizowane, opóźnione, anulowane.

## Tydzień

1. Projekty zlecone **przed** tym tygodniem zgłaszają bieżącą transzę (`corp/supply.ts: weeklyRequests`). Zlecone w
   tym tygodniu — dopiero w następnym.
2. Solver (`production.ts`) ogranicza ilość gotówką kupującego (po pełnym tygodniu produkcji) i budżetem, dolicza ją
   do popytu sektora i planu producentów.
3. **Priorytety:** najpierw podstawowe dobra gospodarstw; potem wszyscy pozostali proporcjonalnie — przemysł,
   gospodarstwa, eksport i inwestycje. Nikt nie sprzedaje sam sobie.
4. Spóźnione lub zbyt drogie zamówienia kupują ograniczoną ilość za granicą.
5. Płatność przy odbiorze, księgowanie, postęp harmonogramu; komplet dostaw i upływ czasu kończą projekt. Nowe moce
   działają od następnego tygodnia, więc nie mogą obsłużyć własnego projektu.

Niedostarczona ilość zostaje w zamówieniu; **nie jest nowym zamówieniem** w kolejnym tygodniu.

## Trzy rodzaje postępu

Pieniądze (zapłacone / budżet), dostawy (wartość dostarczona po cenach odniesienia), harmonogram (tygodnie prac).
Harmonogram stoi, gdy projekt wstrzymano albo brakuje gotówki lub budżetu.

Opóźnienia: `supply` (brak dostaw), `cash`, `budget`. Przy wyczerpanym budżecie zarząd podnosi go najwyżej dwa razy,
właściciel zleceniem „zwiększ budżet”.

## Portfel zamówień

`backlog()` sumuje otwarte zamówienia według dostawcy. Zamówienia przydzielane są **na poziomie sektora**, dlatego
gra pokazuje: potwierdzone dostawy spółki (z księgi), otwarte zapotrzebowanie sektora i **szacowany** udział spółki
(według mocy) — nie istnieją gwarantowane zamówienia dla konkretnej firmy. To punkt wyjścia dla kontraktów FIN-05.

Widoki: Gospodarka (portfele), Spółki („Zamówienia i popyt”), Moje imperium (projekt i materiały, ryzyko przed
zleceniem). Wiadomości: skok zamówień, brak dostaw, ryzyko nadprodukcji, spadek konsumpcji, rosnący portfel — każda
z pomiaru z ostatnich 4 tygodni, najwyżej dwie na tydzień i nie częściej niż co 8 tygodni dla tego samego tematu;
spółki: start dostaw, opóźnienie, przekroczenie i podniesienie budżetu, wstrzymanie, ukończenie.
