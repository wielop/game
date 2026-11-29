# Rynek pierwotny, zmienna liczba udziałów i wezwania (WORLD-02)

## Udziały

Spółka ma `issued` udziałów (domyślnie 100). Kontrola = więcej niż połowa (`engine/shares.ts`). Dywidendy, ceny
udziału, kwotowania funduszu i wielkości pakietów rywali skalują się z liczbą udziałów. Niezmiennik: posiadane udziały
= wyemitowane.

## Wezwania (`capital/tender.ts`)

- Zlecenie: cena (80–200% wyceny), liczba maksymalna i minimalna, opcjonalny warunek kontroli, opcjonalnie wybrani
  adresaci. Pieniądze za maksimum trafiają na konto `escrow` (w rankingu nadal należą do wzywającego).
- W następnym tygodniu udziałowcy odpowiadają; fundusz z góry według swojej premii; rywale według oceny jak przy
  ofercie pakietowej (pełna sprzedaż, połowa przy cenie blisko oczekiwań albo odmowa).
- Poniżej minimum lub bez wymaganej kontroli: nikt nie sprzedaje, pieniądze wracają. Nadmiar: przydział
  proporcjonalny, reszty losowane z seeda. Rozliczenie naraz, przed sesją giełdową; niewykorzystana kwota wraca.

## Premia funduszu

Premia ponad wycenę = 5% + 8% × udział kupowanej części + 3% przy przejęciu kontroli − 3% gdy funduszowi brakuje
gotówki ± do 3% zależnie od rentowności spółki wobec mediany. Pakiet 51 udziałów: zwykle 10–15% (w 0.1.7 sztywne
20%). Zmiana zależy od sytuacji, nie jest stałą obniżką, ale **średnio jest niższa** — to świadoma zmiana trudności
przejęć.

## Emisje i debiut (`capital/offering.ts`)

| | Emisja | Debiut (IPO) |
|---|---|---|
| Kto | kontrolujący | kontrolujący, a bez niego największy udziałowiec |
| Udziały | nowe | nowe i/lub istniejące ogłaszającego |
| Cena wobec wyceny | 90–120% | 70–130% |
| Warunki | — | spółka prywatna, ≥ 8 tygodni działalności, w ofercie ≥ 20% udziałów po emisji |

- Ogłoszenie, zapisy w następnym tygodniu (rezerwacja gotówki w zleceniach), rozliczenie.
- **Prawo pierwszeństwa:** nowe udziały najpierw proporcjonalnie dotychczasowym posiadaczom, którzy się zapiszą;
  potem reszta chętnym; potem istniejące udziały (bez sprzedającego).
- Poniżej minimum: nic się nie dzieje. Fundusz nie musi kupować (bierze swoje prawa i do 20% debiutu tylko poniżej
  wyceny).
- Pieniądze za nowe udziały trafiają do spółki, za istniejące do sprzedającego. Kapitał zwiększa majątek spółki
  dokładnie o wpłatę: spółka 400 tys. $ / 100 udz. + 25 udz. po 4000 $ → 500 tys. $ / 125 udz. = 4000 $.
- Nowa emisja po cenie ≥ 90% wyceny i pierwszeństwo chronią mniejszość przed rozwodnieniem za bezcen. Głosowań
  korporacyjnych nie ma.
- Po debiucie udziały są notowane (aukcja, fundusz). Spółka prywatna: bez kursu i płynności — tylko pakiety i
  wezwania.
