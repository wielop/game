# Kredyty, pożyczki prywatne i zabezpieczenia (FIN-01)

## Umowa (`Loan`)

Identyfikator, kredytodawca, dłużnik, cel, kwota, pozostały kapitał, oprocentowanie roczne, okres, tygodnie karencji,
data, zapadalność, zastaw, odsetki niezapłacone, kapitał zaległy, liczba tygodni z zaległością, status,
niewydane pieniądze spółki, rezerwa na stratę, spłacony kapitał i odsetki, kwota odzyskana z zastawu, historia 13
ostatnich płatności.

| Status | Znaczenie |
|---|---|
| oferowany / przyjęty | etap `LoanOffer` (oferta prywatna); przyjęcie tworzy umowę |
| `active` spłacany | wszystko należne zapłacone |
| `late` zaległy | coś należnego nie zostało zapłacone |
| `defaulted` niewykonany | 4 tygodnie zaległości: całość wymagalna, odsetki przestają rosnąć |
| `repaid` spłacony | dług zerowy |
| `closed` zamknięty | dług pokryty z udziałem zabezpieczenia |

## Cele i dłużnicy

- **Spółka:** inwestycja (rozbudowa, automatyzacja, remont, magazyn, dokończenie), kapitał obrotowy, płynność.
  Pieniądze trafiają na konto spółki i są jej długiem. Zaciąga kontrolujący; w spółce bez kontrolującego — zarząd.
- **Budowa nowej spółki:** tylko po zebraniu kapitału, zastaw o ostrożnej wartości ≥ 125% kredytu, najwyżej 60%
  wniesionego kapitału, karencja do końca budowy + 4 tygodnie. Dług przechodzi na uruchomioną spółkę; przy
  porzuceniu bank jest spłacany przed udziałowcami, reszta jest niewykonana.
- **Inwestor:** zakup udziałów, przejęcie, emisja, współfinansowanie. Wymaga zastawu i dochodu. Dług prywatny nigdy
  nie jest długiem kontrolowanej spółki; właściciel nie może pobrać gotówki spółki na swoją ratę.

## Ocena zdolności (`assessCredit`)

Jedna funkcja dla podglądu gracza, rywali i silnika; tylko dane publiczne.

- **Spółka:** przepływ = mniejszy z trwałego zysku i średniej z 8 tygodni × 0,7 (recesja 0,6); musi pokrywać wszystkie
  raty z wymaganym mnożnikiem. Dług ograniczony częścią wartości przedsiębiorstwa (+ połowa wartości zastawu).
  Ryzyko: tygodnie ze stratą, stan techniczny, wykorzystanie mocy, koniunktura, krótka historia, zaległości. Bez
  8 tygodni historii tylko pod zastaw ≥ 125%.
- **Inwestor:** dochód = dywidendy z 13 tygodni (w spółkach młodszych niż 26 tygodni także 40% udziału w trwałym
  zysku) + odsetki od lokat i pożyczek, × 0,7; ograniczenia: kredyt/zastaw, dług/majątek, pokrycie rat. Ryzyko:
  zadłużenie, koncentracja, zmienność zastawu, koniunktura.
- **Zawsze:** odmowa przy zaległym lub niewykonanym kredycie i przez rok po egzekucji.
- **Limity banku:** płynność, dźwignia, niedopasowanie terminów, jeden dłużnik, jeden sektor.
- Przy odmowie gracz widzi powód i najwyższą kwotę.

Oprocentowanie: baza + dopłata za okres + dopłata za ryzyko − do 4 pkt za zastaw + 4 pkt przy wykorzystaniu banku
ponad 75% + koszt lokat; zaokrąglone do 0,5%.

## Harmonogram i obsługa

Co tydzień odsetki `kapitał × stopa / 52`; kapitał w równych ratach po karencji (inwestycje: do 8 tygodni samych
odsetek). Kolejność: najpierw odsetki, potem kapitał zaległy i bieżący. Przedterminowa spłata bez opłat.

- Spółka płaci po rachunkach i płacach, z gotówki ponad potrzeby produkcji następnego tygodnia, **przed**
  konserwacją, inwestycjami i dywidendami.
- Dywidendy: nie wolno z pieniędzy pożyczonych i niewydanych ani poniżej 13 tygodni rat; żadnych przy zaległym
  kredycie.
- Inwestor płaci z całej gotówki po otrzymaniu dywidend. Nigdy poniżej zera; braku nikt nie dopłaca.

## Pożyczki prywatne

1. Wniosek (publiczny, 3 tygodnie): inwestor za siebie lub spółkę, którą kieruje; zarząd spółki bez właściciela,
   gdy projekt czeka na pieniądze lub są zaległości. Zarząd pyta tylko o kwotę, którą bank by pożyczył.
2. Oferta pożyczkodawcy w następnym tygodniu (kwota, stopa); rezerwuje jego gotówkę.
3. Dłużnik przyjmuje w kolejnym tygodniu albo nie. Zarządy przyjmują najtańszą ofertę nie droższą od banku; gdy nikt
   nie pożyczy, przy następnym przeglądzie biorą kredyt w banku.

Nie można pożyczać sobie ani spółce, którą się kieruje.

## Zabezpieczenia

- Tylko udziały (gotówki zablokowanej i majątku trwałego jako zastawu nie ma w tej wersji).
- Pozostają własnością dłużnika i dają mu dywidendy i kontrolę.
- Zastawionych nie można sprzedać, ofiarować, wystawić w emisji ani zastawić drugi raz (rezerwacja w zleceniach i
  przy rozliczeniu).
- Wartość ostrożna: wycena × (0,7 − 2 × tygodniowa zmienność), w granicach 35–70%; spółki prywatne × 0,6.
- **Spadek wartości nie uruchamia egzekucji.** Podnosi rezerwę, utrudnia nowy kredyt i daje ostrzeżenie.
- **Egzekucja** (tylko po niewykonaniu): udziały przechodzą na pożyczkodawcę po 85% wyceny, tyle ile trzeba na dług;
  gotówka się nie porusza; zmienia się struktura własności i ewentualnie kontrola. Reszta długu zostaje i jest dalej
  ściągana z gotówki dłużnika.
- Bank sprzedaje przejęte udziały na giełdzie po wycenie (do 10 tygodniowo na spółkę) i w wezwaniach.

## Rezerwy

Spłacany: 1% długu. Zaległy: większa z 5% i połowy części niezabezpieczonej. Niewykonany: większa z 10% i części
niezabezpieczonej.
