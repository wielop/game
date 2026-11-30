# ECO-13B — obieg pieniądza (0.1.9)

## Wniosek

**Cel ekonomiczny osiągnięty tylko częściowo.** Usunięto transfer nadwyżek funduszu za granicę, transfer nadwyżek
gospodarstw i daninę spółek; kapitał wraca do ludności przez faktycznie posiadane udziały, a gospodarka przez 10 lat
trzyma się wyraźnie lepiej niż w `world02`. **Daniny inwestorów (5% tygodniowo od gotówki ponad 1 mln $) nie udało się
usunąć**: bez niej gospodarka załamuje się po 4–5 latach. Dlatego została w `eco13b`.

Cele funkcjonalne: rozdzielone role animatora i funduszu, dochód kapitałowy z własności, jawne przepływy zagraniczne,
brak błędów księgowych, wykonany audyt przewagi rywali.

## Regresja WORLD-02 przed zmianami

Na kodzie z tagu `v0.1.8`: `typecheck` bez błędów, **Vitest 313/313**, **Playwright 20/20** (w tym pełny przebieg po
ostatnich poprawkach, którego w 0.1.8 zabrakło). Regresji funkcjonalnych nie znaleziono.

## Co powstało

- Animator rynku, fundusz oszczędnościowy gospodarstw i właściciele zagraniczni zamiast jednego funduszu.
- Dochód kapitałowy ludności, usługi kupowane w kraju, zakupy za granicą, eksport ograniczony zarobkiem i rezerwami
  zagranicy. Opis i audyt przepływów: `MONETARY_CIRCULATION_DESIGN.md`.
- Równe prawa gracza i rywali: `AI_PARITY_AUDIT.md`.
- Bilans konta (gotówka wolna i zarezerwowana, aktywa, należności, zobowiązania) jako punkt wejścia FIN-01.
- Gospodarka: struktura dochodów, salda grup, wymiana z zagranicą, fundusz, własność. Finanse: dywidendy, zyski
  zrealizowane, zmiana wartości, premie, gotówka dostępna i zarezerwowana. Rynek: oferty funduszu, pakiety od niego,
  cena wezwania, przy której instytucje oddadzą brakujące udziały.
- Konfiguracja `eco13b`, schemat zapisu 10. Kariery 0.1.0–0.1.8 grają na swoich zasadach (z daninami i jednym
  funduszem) — sprawdzone odciskami z kodu wydań, w tym nowymi dla 0.1.8.

## Przed i po

Średnie z 2 światów; indeksy: ostatnie 26 tygodni wobec tygodni 2–9 (100 = bez zmian). Przesiew i długie przebiegi bez
zleceń gracza.

| Miara | 52 tyg. `world02` → `eco13b` | 156 tyg. | 520 tyg. |
|---|---|---|---|
| Realna konsumpcja (z zakupami za granicą) | 96,5 → 131,7 | 106,3 → 152,0 | 104,2 → 155,4 |
| Realna konsumpcja krajowa | 96,5 → 104,6 | 106,3 → 121,2 | 104,2 → 121,5 |
| Płace | 90,8 → 99,9 | 99,7 → 102,4 | 84,7 → 109,0 |
| Produkcja w cenach bazowych | 95,9 → 104,1 | 115,5 → 118,4 | 100,8 → 132,8 |
| Eksport (realnie) | 97,6 → 106,7 | 130,4 → 131,1 | 114,2 → 165,0 |
| Indeks cen koszyka | 1,01 → 1,09 | 0,98 → 0,98 | 0,96 → 0,97 |
| Wykorzystanie mocy | 83,1 → 88,5% | 82,8 → 78,0% | 67,6 → 76,2% |
| Moce wobec startu | 106 → 108% | 105 → 106% | 100 → 103% |
| Nowe spółki | 1 → 2 | 18 → 22,5 | 24 → 24 (limit) |
| Spółkotygodnie z zaległościami | 0,12 → 0,16% | 0,08 → 0,07% | 6,3 → 1,2% |
| Spółkotygodnie ze stratą | 1,5 → 1,1% | 0,7 → 0,6% | 8,6 → 2,5% |
| Gotówka animatora na końcu | 14,0 → 6,0 mln $ | 14,0 → 5,3 | 12,9 → 3,4 |
| Gotówka zagranicy | 44,6 → 34,7 mln $ | 31,7 → 22,9 | 22,1 → 16,9 |
| Gotówka inwestorów | 1,6 → 2,6 mln $ | 10,8 → 13,5 | 22,5 → 25,4 |
| Udziały inwestorów w spółkach | 37 → 28% | 79 → 55% | 91 → 75% |
| Udziały obracane tygodniowo | 70 → 43 | 82 → 58 | 53 → 37 |

Dwa przebiegi dziesięcioletnie `eco13b`: zaległości 0,1% i 2,2% spółkotygodni (`world02` na tych seedach 0,6% i 12%),
spółki z zaległościami na końcu 0 i 2.

**Jak czytać wzrost konsumpcji:** około dwóch trzecich różnicy wobec `world02` w 3 lata to zakupy za granicą;
produkcja krajowa rośnie dużo mniej. Wzrost nie jest gwarantowany przez automatyzację — wynika z tego, że dochody
kapitałowe i usługi trafiają teraz do ludności. Ceny w pierwszym roku są ok. 9% wyższe.

**Przepływy `eco13b` (1. rok, tys. $ / tydz.):** do zagranicy — zakupy ludności 320, koszty stałe 159, dywidendy 120,
konserwacja 111, reszta ok. 120; z zagranicy — eksport 1124. Po 10 latach: zakupy ludności 457, danina inwestorów 275,
koszty stałe 209, konserwacja 139; eksport 1307. Rezerwy zagranicy nadal powoli maleją (ok. 64 tys. $ tygodniowo
średnio z 10 lat), a eksport się do tego dostosowuje; w `world02` ok. 54 tys. $.

## Eksperymenty przesiewowe

### Daniny `world02` wyłączane pojedynczo (156 tyg., 1 świat)

| Wyłączone | Wynik |
|---|---|
| danina spółek | bez różnicy — w próbach nigdy nie zadziałała |
| transfer nadwyżek gospodarstw | bez różnicy — próg 25 mln $ nieosiągany |
| danina inwestorów | po 3 latach bez załamania, ale gotówka inwestorów 15,5 mln $ |
| **transfer nadwyżek funduszu** | **załamanie**: eksport 61, płace 55, 21 spółek z zaległościami; fundusz zbiera 57 mln $ |

### Części nowego układu (156 tyg., 2 światy, **bez żadnej daniny**)

| Wariant | Konsumpcja | Płace | Produkcja | Uwagi |
|---|---|---|---|---|
| pełny, wypłata 75% | 150 | 100 | 116 | podstawa wyboru |
| wypłata 50% | 152 | 99 | 114 | fundusz trzyma więcej gotówki |
| wypłata 25% | 146 | 93 | 107 | więcej strat, słabszy eksport |
| bez usług krajowych | 140 | 96 | 110 | |
| bez budżetu zagranicy | 147 | 96 | 110 | |
| **bez zakupów ludności za granicą** | 119 | 74 | 81 | ludność gromadzi 39 mln $, 26 spółek ze stratą |

### Początkowe udziały funduszu (52 tyg., 2 światy; animator / fundusz / zagranica)

| Podział | Udziały obracane / tydz. | Dochód kapitałowy | Konsumpcja krajowa | Wezwania udane |
|---|---|---|---|---|
| 50 / 30 / 20 | 51 | 252 tys. $ | 103 | 2,5 |
| 30 / 30 / 40 | 40 | 189 | 100 | 1,0 |
| **30 / 50 / 20** (wybrany) | 43 | 296 | 105 | 1,5 |
| 30 / 60 / 10 | 47 | 348 | 105 | 1,0 |
| 30 / 70 / 0 | 49 | 394 | 106 | 3,0 |

Płynność zależy głównie od zapasu animatora; różnice w przejęciach to za mała próba. Wybrany podział zostawia
animatorowi mniej niż kontrolę i daje ludności połowę dywidend bez wyczerpywania zagranicy.

## Blocker: gotówka inwestorów

Bez daniny (`eco13b+noInvestors`, 2 światy po 520 tyg.):

| Tydzień (świat 1) | 52 | 156 | 208 | 260 | 312 | 520 |
|---|---|---|---|---|---|---|
| Gotówka inwestorów, mln $ | 3,0 | 17,8 | 39,0 | 47,7 | 52,3 | 61,5 |
| Gotówka zagranicy | 32,0 | 13,0 | 0,9 | 0,4 | 0,3 | 0,3 |
| Spółki z zaległościami | 0 | 0 | 0 | 18 | 40 | 49 |

Średnio z 2 światów po 10 latach: produkcja 35, płace 33, 52 spółki z zaległościami, inwestorzy 59 z ok. 74 mln $.

**Przyczyna:** inwestorzy posiadają większość udziałów i dostają większość dywidend, a drogi powrotu tych pieniędzy
się kończą — instytucje mają coraz mniej udziałów, handel między inwestorami tylko przekłada gotówkę, a nowych spółek
jest najwyżej 24. Rywale mogą też po prostu trzymać pieniądze.

**Czego nie zrobiono świadomie:** nie dodano podatku majątkowego, przymusowych inwestycji ani wydatków prywatnych
tylko dla rywali (złamałoby równe prawa).

**Możliwe rozwiązania (decyzja właściciela, D-37):** (a) FIN-01: depozyty pożyczane spółkom i ludności — naturalne
ujście oszczędności; (b) wydatki prywatne wszystkich inwestorów, także gracza, jako część dochodu z dywidend;
(c) podatek od dochodu (nie od majątku) wydawany przez sektor publiczny. Do tego czasu zostaje danina.

Z daniną gotówka inwestorów stabilizuje się ok. 25 mln $.

## Przewaga rywali i strategie

Szczegóły i tabele: `AI_PARITY_AUDIT.md`. W skrócie: automat gracza z funkcją decyzyjną najlepszego rywala zajął 4. i
2. miejsce z 16, a test lustrzany nie pokazał systematycznej przewagi komputera. Proste automaty (pasywny, skupywanie,
przejęcia z modernizacją, zakładanie) kończą na miejscach 12–16. D-31 i D-34 wyjaśnione jako różnica strategii, nie
uprawnień; czy dobry człowiek wygra, pokaże playtest.

## Testy i wydajność

- `typecheck` i build bez błędów. **Vitest 341/341**, w tym 25 testów ECO-13B (suma pieniędzy i udziałów, podział
  własności, dywidendy i wypłaty funduszu, brak wypłat z niezrealizowanych zysków, brak podwójnego liczenia, limity
  animatora, wydatki zagranicy, równe prawa, determinizm, zapisy) i 3 testy zgodności 0.1.8.
- **Playwright 21/21** w jednym pełnym przebiegu po ostatniej poprawce kodu (nowy: przejęcie wezwaniem i ekrany
  obiegu pieniądza).
- Zmienione oczekiwania testów (nie regresje): domyślny balans to `eco13b`, schemat 10, nazwa „animator”. Testy
  starych mechanik, które ręcznie układają własność lub liczą na fundusz ze 100 udziałami, przypięto do `world02`.
  Przed przypięciem uruchomiono je na nowym balansie: z 16 błędów 14 wynikało z ręcznej podmiany własności bez ksiąg
  instytucji, 2 ze zmienionych zasad (dochód startowy, fundusz bez 51 udziałów).
- Wydajność (48 spółek, 52 tyg., jeden wątek): mediana 249 ms, p95 334 ms (`world02`: 244 / 373 ms); zapis 5,9 MB.

## Ograniczenia

- Każdy wynik to 1–2 światy; przesiewy części układu liczono na konfiguracji bez daniny i przed ostatnią drobną
  poprawką kolejności ogłoszeń emisji.
- Dochód zwracany z funduszu („zwrot kapitału”, 10% nadwyżki gotówki) i wypłaty kapitału animatora to nowe parametry,
  których nie strojono osobno.
- Budżet zagranicy, udział zakupów za granicą (50%) i udział usług krajowych (50%) są założeniami, nie pomiarami.
- Właściciele zagraniczni nie kupują udziałów; ludność nie lokuje nowych oszczędności w funduszu.
- Rozkładu zmiany majątku na zysk operacyjny i próg majątkowy nie zebrano per inwestor w badaniu strategii.
- Strategii nie porównano w horyzoncie 52 i 520 tygodni.
- Limit 24 nowych spółek jest osiągany w długiej karierze (D-35).
