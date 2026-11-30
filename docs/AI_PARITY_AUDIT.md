# Audyt przewagi rywali (ECO-13B, D-31 i D-34)

Pytanie: czy rywale wygrywają z automatami gracza dzięki lepszym uprawnieniom, czy lepszym decyzjom?

## 1. Dostęp i uprawnienia (przegląd kodu)

| Obszar | Gracz | Rywal | Ocena |
|---|---|---|---|
| Informacje | `PublicView` + ekrany | ten sam `PublicView` | równe dane |
| Prognozy | wybrane analizy w interfejsie | `forecast()` dla wszystkich spółek co tydzień, z błędem osądu | te same dane, więcej przeliczeń u rywala — przewaga narzędzi, nie reguł |
| Zlecenia, pakiety, wezwania, emisje, rundy | `checkOrders` | ta sama funkcja | równe |
| Kapitał startowy, limit zleceń | 250 000 $ | to samo | równe |
| Oferty do instytucji | tak | rywale ich nie składają | więcej możliwości ma gracz |
| Przegląd własnych spółek | wszystkie naraz | jedna tygodniowo | na korzyść gracza |
| Rozważanie nowej spółki | co tydzień | co 16 tygodni | na korzyść gracza |
| Osobowość, listy obserwowanych, błąd osądu | brak | tak | cecha strategii |

## 2. Znalezione asymetrie techniczne

| # | Asymetria w `world02` | Kogo faworyzowała | Naprawa w `eco13b` |
|---|---|---|---|
| 1 | Zarząd pomaga w niezabranych obszarach i sam konserwuje tylko spółki gracza | gracza | każdy właściciel; rywal zaznacza, co robi sam (`policy.manual`) |
| 2 | Konkurujące wezwania rozliczane alfabetycznie po identyfikatorze | inwestorów z wczesnych liter | kolejność z seeda |
| 3 | Odpowiedzi na oferty rozliczane alfabetycznie | jak wyżej | kolejność z seeda |
| 4 | Reszty przy emisjach i rundach, pierwszeństwo ogłoszenia debiutu: według kolejności listy (gracz ostatni) | rywali | kolejność z seeda |
| 5 | Ofertę do rywala rozstrzyga się w tym samym tygodniu, oferta do gracza czeka tydzień | gracza (więcej informacji przy decyzji) | **zostawione**: wynika z tury — człowiek nie odpowie w trakcie rozliczenia |

Testy regresji: `tests/integration/eco13b.test.ts` („equal rights”). Starsze balanse zachowują dawne reguły.

## 3. Test lustrzany

Gracz używa `decide()` z parametrami wybranego rywala; tę samą postać (parametry, błąd osądu, lista obserwowanych) gra
jeszcze jedno miejsce komputerowe. Trzech identycznych inwestorów w jednej karierze, 156 tygodni. Pary
rywal/bliźniak: Voss/Reyes, Lindqvist/Mercer, Wolfe/Falk — czyli także **zamienione identyfikatory** (to samo
zachowanie na różnych miejscach listy). `npx tsx scripts/lab/investors.ts <wariant> 156 <seed> mirror:<rywal>:<miejsce>`,
zestawienie `scripts/lab/mirror.py`.

| Balans | Przebiegi | Majątek gracza wobec średniej bliźniaków: mediana / średnia | Gracz przed nimi | Średnie miejsce gracz / komputer | Rozrzut między dwoma komputerami |
|---|---|---|---|---|---|
| `world02` | 9 | −1,0% / −2,7% | 4 z 9 | 6,4 / 5,8 | do ok. ±26% |
| `eco13b` | 6 | +2,3% / −2,9% | 3 z 6 | 8,0 / 7,7 | do ok. ±33% |

**Brak systematycznej przewagi wynikającej ze statusu komputera.** Szum interakcji jest duży: przy tej próbie
wykryta byłaby dopiero przewaga rzędu kilkunastu procent. Asymetrie z punktu 2 są za małe, by było je widać w tym
pomiarze — także w `world02`.

## 4. Strategie na tych samych seedach (`eco13b`, 156 tyg., 2 światy)

Majątek w tys. $ · miejsce z 16; mediana rywali ok. 1,9–2,5 mln $.

| Strategia | Świat 1 | Świat 2 | Przejęte | Obrót wobec majątku |
|---|---|---|---|---|
| **funkcja decyzyjna rywala (Voss)** | 2481 · **4** | 2929 · **2** | 0 | 3,4 |
| pasywny portfel z reinwestowaniem | 1704 · 15 | 1511 · 12 | 0 | 1,3 |
| skupywanie, potem wezwanie po uzasadnionej cenie | 1759 · 12 | 1368 · 16 | 2 / 2 | 0,8–1,1 |
| przejęcia z modernizacją i sprzedażą | 1183 · 16 | 913 · 16 | 1 / 1 | 0,9 |
| zakładanie spółek ze wspólnikami i debiutem | 1534 · 14 | 1743 · 16 | 0 / 1 | 1,0–1,2 |

Pasywny portfel w `world02` na tych samych seedach: 14. miejsce w obu.

Uzasadniona cena wezwania = wycena × (1 + 4% za kontrolę + pół roku oczekiwanego zysku z najlepszego projektu, do 20%,
+ do 5% za rentowność). Premia nie jest płacona bezwarunkowo; automaty zapłaciły łącznie tylko 7–28 tys. $ premii,
więc **przegrywają nie przez przepłacanie**.

## 5. Skąd majątek (średnie, `eco13b`, 156 tyg., świat 1 / świat 2, tys. $)

| Źródło | 5 najlepszych rywali (przebieg pasywny) | Gracz pasywny | Gracz jak Voss (św. 1) |
|---|---|---|---|
| Dywidendy | 2276 / 2855 | 2187 / 1895 | 2075 |
| Zyski zrealizowane | 193 / 974 | 0 / 0 | 21 |
| Niezrealizowana zmiana wartości | +290 / −295 | −733 / −634 | +184 |
| Danina | −30 / −933 | 0 / 0 | −49 |
| Premie zapłacone w pakietach i wezwaniach | 128 / 119 | 0 | 0 |
| Wkład w zakładane spółki | 406 / 453 | 0 | 224 |
| Średni udział gotówki w majątku | 21% | 6% | 29% |

Majątek = 250 + dywidendy + zyski zrealizowane + zmiana niezrealizowana − danina (tożsamość sprawdzona co do dolara).
Premie i wkład w spółki są częścią tych pozycji, nie dodatkowymi.

- Rywale zarabiają **głównie dywidendami**; drugie źródło to zyski ze sprzedaży (zmienne między światami).
- Pasywny automat dostaje podobne dywidendy, ale traci na wartości: kupuje liderów dzisiejszej rentowności, których
  wycena potem spada. Rywale wybierają według prognozy na kilka tygodni.
- Straty operacyjne kontrolowanych spółek są u wszystkich pomijalne.
- Rywale obracają portfelem 2–4 razy częściej niż automaty.

## 6. Wniosek

D-31 i D-34 nie wynikają z uprawnień. Strategia dobra dla rywala działa tak samo w rękach gracza. Rywali nie
osłabiono. Otwarte: czy człowiek z narzędziami interfejsu dorówna prognozie, której używa komputer — rozważyć pokazanie
graczowi tego samego rankingu perspektyw (D-38).

## Uzupełnienie FIN-01

- Zlecenia finansowe sprawdza jedna funkcja `checkFinanceOrder`; kolejność rozliczenia konkurujących wniosków losuje
  seed.
- D-38 wykonane: gracz ma zakładkę „Perspektywy” z tą samą prognozą (bez indywidualnych błędów i gustów rywali).
- Zarządy spółek bez właściciela same szukają kredytu; w spółce z właścicielem decyduje właściciel (gracz lub rywal).
- Pozostała asymetria tury (odpowiedź gracza po tygodniu) dotyczy też ofert pożyczek: rywal przyjmuje je w tym samym
  rytmie co gracz — w tygodniu następującym po ofercie.
