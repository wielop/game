# Rynek kapitałowy (MKT-01, wersja 0.1.3)

> **WORLD-02 (`world02`)**: spółki mogą mieć inną liczbę udziałów niż 100 (kontrola = ponad połowa), są spółki
> prywatne (bez kursu), wezwania do akcjonariuszy zastąpiły u rywali oferty pakietowe po kontrolę, a premia funduszu
> zależy od pakietu, kontroli, jego gotówki i rentowności spółki. `PRIMARY_MARKET_DESIGN.md`.

> **FIN-01 (`fin01`)**: zastawione udziały są niezbywalne; banki sprzedają przejęte udziały po wycenie i odpowiadają
> na wezwania. `CREDIT_AND_COLLATERAL_DESIGN.md`.

> **ECO-13B (`eco13b`)**: Fundusz rynku jest tylko animatorem (30 udziałów każdej spółki); obok niego handluje
> fundusz oszczędnościowy, a właściciele zagraniczni sprzedają w wezwaniach. `MONETARY_CIRCULATION_DESIGN.md`.

Konfiguracja `mkt01` (`config/mkt01.ts`), kod `engine/capital/`. Kariery na `dom01` i starszych działają po
staremu. Wyniki: `MKT_01_REPORT.md`.

## Tydzień

1. Wszyscy (gracz, rywale) decydują z tego samego widoku publicznego; fundusz wystawia kwotowania z tego samego stanu.
2. Odpowiedzi na oferty czekające od zeszłego tygodnia.
3. Nowe oferty pakietowe (kolejność losowana z seeda).
4. Aukcja każdej spółki.
5. Polecenia zarządu (tylko gdy autor nadal ma kontrolę), produkcja, dywidendy dla posiadaczy po rozliczeniu.
6. Wyceny, kurs odniesienia, kontrola, wiadomości.

Błąd w dowolnym kroku przerywa cały tydzień; stan sprzed tury zostaje (praca na kopii).

## Zlecenia

Strona, spółka, liczba, **limit ceny** (50–160% wyceny); ważne jeden tydzień. Jedno zlecenie giełdowe na spółkę na
inwestora (kupno albo sprzedaż), więc handel z samym sobą jest niemożliwy. Limit techniczny 40 zleceń; zarząd nie
konkuruje z handlem. „Szybkie zlecenie” to limit wycena ±8%.

Rezerwacje na otwarciu: kupno blokuje `liczba × limit`, sprzedaż blokuje udziały; łącznie ze wszystkimi ofertami
złożonymi i czekającymi. Wpływów z niezrealizowanej sprzedaży nie można wydać. Niewykorzystana rezerwacja wygasa.

## Aukcja (`auction.ts`)

- Jedna cena na spółkę: maksymalny wolumen → najmniejsza nierównowaga → najbliżej ceny odniesienia → niższa.
- Najpierw lepsze limity; na tym samym limicie proporcjonalnie, reszty losowane z seeda (niezależnie od kolejności).
- Brak kupujących, sprzedających lub przecięcia limitów = brak transakcji. To normalny stan.
- Każda para to osobna transakcja (kupujący, sprzedający, liczba, cena, tydzień, referencje, typ; opłata 0).

## Fundusz (`fund.ts`)

Ograniczony animator z prawdziwą gotówką i udziałami. Sprzedaje do 30 udziałów spółki tygodniowo (10 po +3%,
+7%, +12% do wyceny), tylko z posiadanych. Kupuje po −3/−7/−12% po 5 udziałów, z gotówki ponad rezerwę 500 tys. $
dzielonej równo na 12 spółek. Gdy nie ma udziałów lub gotówki, nie kwotuje. Nie dostaje nowych pieniędzy
(działa nadal obieg gotówki z BAL-01).

## Kurs

- **Ostatnia transakcja** (cena, tydzień, wolumen) — fakt.
- **Kurs odniesienia** zmienia się tylko przy wolumenie ≥ 3 i najwyżej o 15%; od niego odejmuje się dywidendy
  wypłacone od ostatniej zmiany; po 8 tygodniach bez zmiany odniesieniem aukcji staje się wycena.
- Transakcje pakietowe nie zmieniają kursu. Brak transakcji nie tworzy nowego kursu.

## Oferty pakietowe

Do wskazanego inwestora: kupno lub sprzedaż, liczba, cena (30–300% wyceny), ważność do następnego rozliczenia.
Rywal odpowiada w tym samym tygodniu: przyjęcie, odrzucenie albo kontroferta (ważna tydzień, autor rezerwuje
aktywa). Przyjmujący może użyć tylko aktywów niezarezerwowanych przez własne zlecenia. Formularz pokazuje, czy
transakcja zmieni kontrolę. Fundusz nie przyjmuje ofert.

Ocena rywala (`investor.ts`, `answerOffer`): wycena + perspektywa względna + znaczenie strategiczne; sprzedający
żąda premii za utratę kontroli (Kane +45%, inni +25%), za oddanie jej kupującemu (+8%) i za powstanie monopolu
(+15%); brak gotówki obniża wymagania. Premia za kontrolę powstaje tylko w tej ocenie — ranking jej nie dolicza.

Przygotowane na przyszłość: `StandingOffer` ma termin ważności (zlecenia wielotygodniowe, wezwania, aukcje).
Liczba udziałów (100) jest parametrem; emisji i wykupów nie ma.

## Wycena fundamentalna

`50 × trwały zysk tygodniowy` (lub 30% wartości odtworzeniowej, jeśli więcej) − utracone zyski trwającej awarii
+ gotówka + 70% zapasów − zaległości − koszt odrobienia zużycia i niezapłaconej naprawy.

Trwały zysk: 75% średniej z 26 tygodni po odrzuceniu 10% najlepszych i najgorszych + 25% z 4 ostatnich,
× koniunktura (ekspansja 1,03, spowolnienie 0,98, recesja 0,93). Tydzień z ograniczonymi mocami od zdarzenia nie
wchodzi do historii zysków (zapisywana jest wartość trwała); liczony jest osobno jako
`(trwały − ostatni zysk) × przewidywane tygodnie`. Tylko dane publiczne.

Próg majątkowy obniżono z 55% do 30%, żeby trwale nierentowna spółka nie była zawyżona.

## Dywidendy

Prawo mają posiadacze po rozliczeniu transakcji tygodnia. Wypłata zmniejsza gotówkę spółki i jej wycenę o tę samą
kwotę i obniża kurs odniesienia; historii transakcji nie zmienia.

## Majątek i ranking

| Miara | Znaczenie |
|---|---|
| Gotówka | dostępna |
| **Majątek netto (ranking)** | gotówka + udziały po wycenie fundamentalnej |
| Do upłynnienia dziś | gotówka + to, co fundusz faktycznie kupiłby w tym tygodniu, z jednej wspólnej kasy |

Ranking po wycenie, bo żadna transakcja (także własna, po zawyżonej cenie) nie zmienia wyceny posiadanych udziałów.
Wada: pakiet bez nabywcy liczy się w pełnej wycenie — dlatego płynność pokazana jest obok.

## Zmiany w CORP-01 (`corp01`)

Przyjęte oferty mają pierwszeństwo przed zleceniami aukcyjnymi, rywale oferują też sprzedaż, możliwe są oferty do
funduszu. Szczegóły: `CORPORATE_MANAGEMENT.md`.

## Rywale

Zlecenia z limitem do `wycena × (1 + premia)`; premia zależy od perspektywy, charakteru i nadmiaru gotówki.
Sprzedają przy słabych perspektywach, zbyt dużej pozycji lub braku gotówki; gdy funduszowi brakuje udziałów,
wystawiają część po wysokiej cenie (bez przymusu kupna). Kane nie sprzedaje strategicznych pakietów i składa
oferty po brakujące udziały; Crowe proponuje zakup poniżej wyceny inwestorom bez gotówki.
