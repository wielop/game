# Rynek produktów i konkurencja (CORP-02, 0.1.7, balans `corp02`)

Kod: `engine/competition.ts` (ceny, wybór, przydział), `production.ts` (solver), `engine/rivalry.ts` (udziały,
wiadomości), `corp/board.ts: marketStance` (zarządy i rywale). Starsze balanse mają jedną cenę sektora i działają
bit w bit jak wcześniej.

## Ceny

| Pojęcie | Znaczenie |
|---|---|
| Kurs referencyjny sektora | punkt odniesienia; zmienia się jak dawniej z niedoborów i nadwyżek, a w 30% podąża za średnią ceną faktycznie zapłaconą |
| Cena ofertowa spółki | ustalana na początku tygodnia z publicznych danych |
| Cena rozliczenia | cena ofertowa sprzedawcy; w raporcie spółki średnia z tygodnia |
| Średnia cena sektora | ważona ilością sprzedanych towarów |
| Cena rynkowa dla kupujących | średnia ofert ważona mocami: koszty, import, wielkość popytu końcowego |

Polityki (obowiązują do zmiany):

| Polityka | Działanie |
|---|---|
| Automatyczna | ±3% × obciążenie wobec 88% i powolny powrót do kursu |
| Maksymalizacja marży | cel 105% kursu; w górę przy pełnych mocach, w dół przy obciążeniu < 55% |
| Zdobywanie rynku | cel 93% kursu, gdy są wolne moce; przy pełnych wraca w pobliże kursu |
| Stabilna | najwyżej 1% tygodniowo w stronę kursu |
| Ręczna | dowolna w 50–160% kursu, także poniżej kosztu zmiennego |

Automatyczne ceny: 78–128% kursu, najwyżej 5% zmiany tygodniowo, nigdy poniżej kosztu zmiennego + 2%.

## Wybór dostawcy

Atrakcyjność sprzedawcy = moce^s × (kurs / cena)^p × niezawodność^n × (1 + 0,6 × udział w zakupach z zeszłego
tygodnia) × 5 dla preferowanego.

| Kupujący | p (cena) | n (niezawodność) | s (wielkość) |
|---|---|---|---|
| Gospodarstwa | 5 | 1 | 1 |
| Eksport | 9 | 1 | 1 |
| Inwestycje | 6 | 1 | 1 |
| Zrównoważony | 8 | 3 | 1 |
| Najtańsi | 14 | 1 | 1 |
| Najbardziej niezawodni | 4 | 8 | 1 |
| Preferowani | 8 | 2 | 1 |
| Wielu dostawców | 4 | 2 | 0,3 |

1% niższa cena przesuwa kilka procent udziału, 15% — wyraźnie więcej niż połowę przewagi; nigdy cały rynek.

## Przydział (deterministyczny)

1. Każdy producent planuje produkcję pod popyt, którego się spodziewa (według atrakcyjności); to, czego nie udźwignie,
   planują inni. Popyt całego rynku zależy od średniej ceny, **udziały** od cen względnych — konkurencja nie tworzy
   popytu.
2. Najpierw podstawowe dobra gospodarstw, potem wszyscy pozostali.
3. Do 4 rund: kupujący dzielą zamówienia po atrakcyjności; przeciążony sprzedawca obsługuje wszystkich w tej samej
   proporcji, reszta przechodzi dalej; ostatnia runda dzieli po pozostałej podaży.
4. Każda transakcja mieści się w gotówce kupującego (po zobowiązaniach, płacach i rezerwie na inwestycje) i w podaży.
   Nikt nie kupuje zamówienia inwestycyjnego od siebie. Produkcja zużywa tylko to, co dotarło.

## Niezawodność i udziały

Niezawodność (8 tygodni) = 70% wykonania planu produkcji + 30% sprawności zakładu. Brak popytu nie obniża oceny.
Udział w rynku = udział w ilości (i wartości) sprzedanej w sektorze łącznie z importem. To nie udział w akcjach.

## Integracja pionowa

Właściciel wskazuje preferowanych dostawców, także własne spółki. Każda spółka płaci i otrzymuje pieniądze osobno, po
tej samej cenie ofertowej co obcy klienci — nie ma cen wewnętrznych ani darmowych dostaw, więc akcjonariusze
mniejszościowi nie są omijani.

## Zarządy i rywale

Zarządy bez właściciela i rywale dobierają politykę z wyników spółki: przy stratach lub braku gotówki rezygnują z
wojny cenowej; styl właściciela (dominacja, ekspansja, naprawa, dochód) decyduje o cenie i dostawcach. Rozbudowa w
ocenie zarządu może zdobyć część klientów konkurencji, jeśli zakład jest pełny i nie droższy od rywali, przy
niższej marży.

## Kontrakty a wybór dostawcy (FIN-05)

Wybór dostawcy opisany wyżej dotyczy rynku otwartego, czyli zamówień pomniejszonych o dostawy z umów. Producent
najpierw planuje to, co obiecał, potem klientów, których spodziewa się pozyskać. Umowy z rezerwacją zmniejszają ilość
dostępną dla pozostałych; spółka sprzedająca poniżej kosztów produkuje już tylko na umowy.
