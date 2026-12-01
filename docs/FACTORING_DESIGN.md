# Odroczone płatności i faktoring (FIN-07)

## Warunek kontraktu

`ContractTerms.credit`: 0 (przy dostawie), 2, 4 lub 8 tygodni. Obie strony muszą przyjąć warunki jak przy każdej
umowie FIN-05. Niedozwolone: z przedpłatą, między spółkami powiązanymi, gdy odbiorca ma zaległe koszty, przeterminowany
dług albo zaległy kredyt.

**Limity:** odbiorca i dostawca po 4 tygodnie swoich przychodów (średnia z 8 raportów). Liczą się niezapłacone faktury
i umowy z odroczeniem (tygodniowa wartość × tygodnie odroczenia, nie mniej niż otwarte faktury tej umowy) oraz wiążące
oferty. Dostawa idzie za gotówkę, gdy odbiorca ma przeterminowany dług albo faktury ponad 125% limitu.

## Faktura

Powstaje **wyłącznie po dostawie** (`bookDeliveries`): kwota dostawy do zapłaty później, termin = tydzień dostawy +
odroczenie. Dostawca księguje przychód i należność, odbiorca towar (koszt lub majątek inwestycyjny) i zobowiązanie.
Zamówienie inwestycyjne nadal potrzebuje budżetu projektu w chwili dostawy — odracza się tylko zapłata. W produkcji
dostawa na kredyt nie wymaga gotówki w tym tygodniu.

## Faktoring bez regresu

Sprzedaż faktury to zwykła sprzedaż wierzytelności: nabywca płaci, dostaje prawo do zapłaty i całe ryzyko. Dostawca
niczego nie gwarantuje i niczego nie zwraca. Jedna faktura ma jednego właściciela, więc nie można jej sfinansować dwa
razy; faktury bez dostawy nie istnieją.

**Cena banku** (`factorQuote`): dyskonto = (stopa bazowa banku + premia ryzyka) × tygodnie/52 + 0,5% + 6% × ryzyko²,
od 1% do 40%. Warunki: faktura w terminie, od 1 000 $, ryzyko w tolerancji banku, dłużnik bez zaległości, wolna
płynność, limit na dłużnika. Union Bank i Sterling Capital.

**Zarządy:** sprzedają tylko, gdy pieniądze są teraz warte więcej: przy zaległościach lub naprawie od razu bankowi
(dyskonto do 12%); przy niskiej gotówce albo oszczędzaniu na projekt wystawiają ofertę po cenie banku (inwestorzy mają
pierwszeństwo, tydzień później może kupić bank). Najwyżej jedna sprzedaż na spółkę w tygodniu; nie sprzedaje się
faktur płatnych za mniej niż 2 tygodnie. Spółka gracza robi to sama tylko po delegacji.

**Propozycje odroczenia:** zarząd odbiorcy prosi o 4 tygodnie, gdy brakuje mu gotówki, o 2 przy małym zapasie (albo
wg charakteru: Mercer i Wolfe 4, Reyes i Cross 2) i płaci 0,25% ceny za tydzień; dostawca z wolnymi mocami sam daje 2
tygodnie. Dostawca wycenia czekanie (podwójnie przy braku gotówki) i ryzyko.
