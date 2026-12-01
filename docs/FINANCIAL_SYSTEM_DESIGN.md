# System finansowy (FIN-01, balans `fin01`)

Kod: `engine/finance/` (`books.ts`, `credit.ts`, `settle.ts`, `service.ts`, `orders.ts`), parametry
`engine/config/finance.ts`, rywale `engine/ai/finance.ts`. Kredyty i zabezpieczenia:
`CREDIT_AND_COLLATERAL_DESIGN.md`. Pomiary: `FIN_01_REPORT.md`.

## Zakres modelu

To **uproszczony model pośrednictwa finansowego**, nie model współczesnego systemu bankowego. Suma gotówki jest
stała. Bank pożycza tylko to, co ma: własny kapitał, wpłaty oszczędzających i otrzymane spłaty. Nie ma kreacji
pieniądza, banku centralnego, stóp referencyjnych, obligacji ani handlu wierzytelnościami. Każdy kredyt przenosi
dokładnie swój kapitał z konta pożyczkodawcy na konto dłużnika.

## Gotówka, należności i zobowiązania

| Zdarzenie | Gotówka | Należność | Zobowiązanie | Wynik |
|---|---|---|---|---|
| Wypłata kredytu | pożyczkodawca → dłużnik | pożyczkodawca + | dłużnik + | brak |
| Spłata kapitału | dłużnik → pożyczkodawca | − | − | brak |
| Naliczenie odsetek | brak | + | + | koszt dłużnika; należność, nie gotówka, po stronie pożyczkodawcy |
| Zapłata odsetek | dłużnik → pożyczkodawca | − | − | przychód pożyczkodawcy (metoda kasowa w księgach banku) |
| Lokata | oszczędzający → bank | oszczędzający + | bank + | brak |
| Rezerwa na stratę | brak | wartość należności − | brak | strata pożyczkodawcy w kapitale |

Każdy kredyt to **jeden rekord** (`Loan`), więc należność i dług nie mogą się różnić. Przelewy mają tytuły `loan`,
`repayment`, `interest`, `deposit`, `withdrawal`; koszty banków to `services` dla gospodarstw.

## Instytucje

Używają kont istniejących od początku: **Union Bank** i **Sterling Capital**, po 750 tys. $. Nie dostają nowego
kapitału i nikt ich nie ratuje. Nie można ich kupić.

| | Union Bank | Sterling Capital |
|---|---|---|
| Oprocentowanie bazowe + dopłata za 104 tyg. + za ryzyko do | 24% + 4% + 18% | 34% + 5% + 30% |
| Największe ryzyko | 55% | 80% |
| Pokrycie rat: spółka / inwestor | 1,5× / 1,1× | 1,15× / 0,8× |
| Dług spółki wobec wartości przedsiębiorstwa | 35% | 55% |
| Dług inwestora wobec majątku netto; kredyt wobec zastawu | 35%; 60% | 60%; 85% |
| Wszystkie kredyty / kapitał; jeden dłużnik; jeden sektor | 5×; 25%; 80% | 7×; 35%; 120% |
| Rezerwa płynności | min. 100 tys. $ + 15% lokat + zapadające w 13 tyg. | min. 60 tys. $ + 10% + zapadające |
| Ratowanie spółki z zaległościami | nie | tak, na płynność |
| Koszty działalności tygodniowo | 100 $ + 0,05% kredytów | jak obok |

Dlaczego stopy są tak wysokie: spółki w tej gospodarce zarabiają ok. 1% swojej wartości tygodniowo. Oprocentowanie
jest **nominalne roczne**; tydzień kosztuje `roczne / 52` od niespłaconego kapitału (bez kapitalizacji).

Bilans banku (`bankSheet`): gotówka + kredyty + należne odsetki − rezerwy + przejęte udziały − lokaty z odsetkami.
Kapitał ujemny = **niewypłacalność**: brak nowych kredytów i lokat; oszczędzający dostają tyle, ile bank ma.

### Niedopasowanie terminów

Kredyty dłuższe niż 26 tygodni muszą mieścić się w `kapitale + 70% lokat`, krótsze w `kapitale + 90% lokat`. Lokaty
zapadające w ciągu 13 tygodni są wyłączone z pieniędzy do pożyczenia. Mimo to bank może nie mieć gotówki w dniu
wypłaty: wtedy płaci proporcjonalnie, a reszta czeka (`waiting`) na spłaty. Odsetki od czekającej kwoty nie rosną.

## Lokaty

- Dobrowolne, tylko inwestorzy (gracz i rywale); 13, 26 i 52 tygodnie.
- Oprocentowanie = stawka banku za dany okres × (0,15 + 1,05 × wykorzystanie środków), co najmniej 0,5%. Stawki:
  Union 14/17/20%, Sterling 19/23/28% (pełna wartość ×1,2 przy pełnym wykorzystaniu). Bank, który nie pożycza, płaci
  mało.
- Bank przyjmuje najwyżej `kapitał × (0,3 lub 0,4) + 1,2 × kredyty − lokaty`: lokaty idą za kredytami.
- Kapitał i odsetki w terminie. Przed terminem tylko kapitał, tylko z wolnej gotówki banku; odsetki przepadają.
- Lokata nie jest gotówką: w majątku netto liczy się jako należność (przy niewypłacalnym banku — w części pokrytej
  aktywami), nie liczy się jako płynność.

## Danina

Definicja się nie zmieniła: 5% tygodniowo od **gotówki** inwestora ponad 1 mln $. Pieniądze na lokacie nie są
gotówką, więc zmniejszają podstawę. Pomiar skali i wariant bez daniny: `FIN_01_REPORT.md`.

## Wynik inwestora

Majątek netto (ranking) = gotówka + udziały po wycenie + lokaty + należności po rezerwach − własne długi. „Do
upłynnienia” nie obejmuje lokat ani należności, a odejmuje długi. Rozbicie zmiany majątku ma pozycję „Kredyty,
lokaty i pożyczki”; dług spółek obniża jej gotówkę netto.

## Rozszerzenia

FIN-07 (handel wierzytelnościami): `Loan.id` jest stały, a właścicielem należności jest `lender` — przelew
wierzytelności to zapłata i zmiana tego pola. FIN-13 (bankructwa): niewykonane kredyty zostają jawne z resztą
długu.

## Kontrakty (FIN-05)

Przedpłata to zobowiązanie dostawcy i należność odbiorcy, nie przychód; roszczenia o zwroty i kary mają stałe
identyfikatory pod FIN-07. Wpływ umów na ocenę kredytową: `CONTRACT_SETTLEMENT_DESIGN.md`.

## Wierzytelności (FIN-07)

Wdrożone: zmiana właściciela kredytów i długów kontraktowych, odpisy długów kontraktowych, faktury, finansowanie
ratunkowe jako cel kredytu `rescue`, dopłata nadwyżki zabezpieczenia przy egzekucji (tylko `fin07`). W bilansie banku
doszły: dyskonto kupionych kredytów (`discount`), trzymane faktury (`invoices`) i wynik sprzedaży. Szczegóły:
`DEBT_MARKET_DESIGN.md`.
