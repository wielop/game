# Raport balansu — konfiguracja 0.1.0 (historyczny punkt odniesienia)

> Aktualny balans i porównania: `BALANCE_01.md`. Od 0.1.1 nowe gry używają konfiguracji `bal01`.
>
> **Korekta (BAL-01):** teza „w 1000 gier nikt nie stracił” dotyczyła wyłącznie ówczesnych dziesięciu strategii.
> Dodane później złe strategie tracą także w 0.1.0: „zły moment” −21% w 100% gier, „pogoń za wzrostem” strata
> w 66% gier, „wszystko w jedną spółkę” strata w 42% gier.

Surowe wyniki: `docs/balance/baseline-0.1.0.md`. Odtworzenie: tag `v0.1.0`, albo `npm run sim:balance -- --configs 0.1.0`.
Każda strategia gracza gra przeciw trzem rywalom AI, widzi tylko publiczne informacje i ma 3 działania na tydzień.
Start: 250 tys. $. Wynik: majątek realizowalny po 12 tygodniach.

## Strategie gracza

| Strategia | średnia | mediana | p10 | p90 | wygrane | śr. miejsce | zlec./tydz. | maks. pakiet |
|---|---|---|---|---|---|---|---|---|
| Trzymanie gotówki | 250,0 | 250,0 | 250,0 | 250,0 | 0% | 4,00 | 0,00 | 0 |
| Losowe prawidłowe decyzje | 329,7 | 328,9 | 310,4 | 349,9 | 0% | 3,97 | 2,90 | 19 |
| Dywidendowy | 393,9 | 393,9 | 382,3 | 409,8 | 2% | 2,95 | 1,99 | 29 |
| Najwyższa rentowność bez analizy | 373,3 | 373,1 | 369,6 | 377,6 | 0% | 3,61 | 2,14 | 24 |
| Zdywersyfikowany | 358,8 | 358,7 | 355,9 | 362,4 | 0% | 3,80 | 2,21 | 12 |
| Tylko energetyka | 388,5 | 388,3 | 384,1 | 393,0 | 0% | 3,07 | 1,13 | 43 |
| Monopolista (ruda, limit 50%) | 273,5 | 272,0 | 268,7 | 278,2 | 0% | 4,00 | 1,25 | 51 |
| Przejęcie rudy bez ograniczeń | 281,6 | 281,7 | 279,6 | 283,9 | 0% | 4,00 | 0,65 | 51 |
| Analityk makro (model łańcucha) | 450,3 | 444,5 | 439,9 | 478,5 | **100%** | 1,00 | 1,81 | 34 |
| Gracz wydarzeń | 485,1 | 486,3 | 477,3 | 491,7 | **100%** | 1,00 | 2,45 | 64 |

(kwoty w tys. $)

**Nie uruchomiono** strategii: dźwignia, zagrożone przedsiębiorstwa, wierzytelności — wymagają mechanik M2.
Bankructwa inwestorów i zadłużenie: w M1 nie istnieją. Zaległości płatniczych spółek: 0 z 1000 gier.

## Rywale AI

| Przy graczu… | Kane śr. / wygrane | Voss śr. / wygrane | Crowe śr. / wygrane |
|---|---|---|---|
| pasywnym | 378,7 / 2% | 415,8 / 84% | 396,4 / 14% |
| losowym | 379,1 / 1% | 415,5 / 85% | 396,2 / 14% |
| monopoliście | 319,4 / 0% | 392,1 / 78% | 375,7 / 22% |
| analityku | 379,6 / 0% | 415,0 / 0% | 397,5 / 0% |

## Gospodarka (gracz pasywny)

| Sektor | cena maks. | dostawy/zamówienia w tyg. 4–6 | EBITDA sektora, 12 tyg. | cena wraca do ±2% (tydzień) |
|---|---|---|---|---|
| Energetyka | 113% | 90% | 645 | 8 |
| Wydobycie | 139% | 75% | 132 | 9 |
| Logistyka | 117% | 87% | 423 | 8 |
| Hutnictwo | 139% | 74% | 201 | 9 |
| Żywność | 122% | 85% | 409 | 9 |
| Budownictwo | 139% | 74% | 224 | 9 |

Ceny minimalne we wszystkich sektorach: 100% bazy. Obrót: ok. 43 udziały tygodniowo (sami rywale),
na końcu inwestorzy mają 26% akcjonariatu, pod kontrolą są średnio 2 spółki.

## Kup w tygodniu 1 i trzymaj (kurs + dywidendy, bez spreadu, mediana)

| Spółka | cała gra | tydz. 4→7 | tydz. 7→11 |
|---|---|---|---|
| Nord Energy | +49% | −32% | **+96%** |
| Volta Power | +60% | +35% | +2% |
| Titan Mining | +98% | +29% | +63% |
| Terra Resources | +6% | −3% | −9% |
| Global Transport | +56% | +1% | +34% |
| Meridian Logistics | +52% | 0% | +34% |
| Atlas Steel | +43% | +4% | +37% |
| Nova Metals | +36% | +3% | +32% |
| Greenfield | +59% | +8% | +31% |
| Agro United | +56% | +7% | +31% |
| Metro Construction | +31% | +3% | +22% |
| Horizon Development | +17% | +1% | +12% |

Titan i Terra zależą od tego, że Kane przejmuje je i ustawia limity produkcji.

## Wykryte problemy ekonomiczne

**F-01 · Maszynka do pieniędzy (krytyczne).** Ceny, płace, koszty stałe i mnożnik 16× dają zwrot rzędu 3–5%
tygodniowo. Każde zainwestowanie wygrywa z gotówką; nawet losowe decyzje dają +32%, a **w 1000 grach żaden inwestor, który
handlował, nie skończył poniżej kapitału startowego** (najgorszy wynik: 264 tys.). Źródłem pieniędzy jest rynek zewnętrzny (−2,03 mln w 12 tygodni; przy 32 tygodniach
ok. −5,4 z 12 mln). Skutek: gracz może przegrać ranking, ale praktycznie nie może stracić — kryterium akceptacji
„realne straty” spełnia się tylko przejściowo. Dla M2: kredyt po 0,5–1,5% tygodniowo byłby darmowym pieniądzem.

**F-02 · Strategia dominująca (wysokie).** „Gracz wydarzeń” i „analityk” wygrywają 100% gier. Przyczyna: scenariusz
jest skryptowany (ostrzeżenie zawsze się sprawdza, naprawa zawsze w tygodniu 7), a seed niemal nic nie zmienia.

**F-03 · Przewidywalne odbicie (wysokie).** Kurs liczy się z 4-tygodniowej średniej, więc po przywróceniu mocy
słabe tygodnie muszą wypaść z okna: Nord +96% w cztery tygodnie, prawie bez ryzyka. Fundusz rynku sprzedaje po
kursie, który nie uwzględnia publicznej informacji.

**F-04 · Kontrola niszczy wynik (wysokie).** Strategie przejęć kończą na ostatnim miejscu (273–282 tys. wobec 359
przy dywersyfikacji). Kupno 51 udziałów jednym zleceniem kosztuje ok. 12,6% ponad kurs, a wycena sprzedaży odejmuje
tyle samo. Dywidendy właściciela trafiają do wszystkich. Limit produkcji w monopolu dodatkowo szkodzi: ta sama
strategia z limitem 100% daje 281,0 zamiast 273,5 tys. (obie rudy na 50% pokrywają ok. 63% popytu, a wyższa cena
nie nadrabia wolumenu). Wycena większości bez poślizgu pomaga tylko częściowo (+16–23 tys., D-09).
Filar CONTROL POINT nie działa jeszcze jako przewaga.

**F-05 · Kryzys opłaca się części gospodarki (średnie).** W tygodniu 4 przetwórstwo traci (huty i budownictwo na
minusie), ale średni zysk z tygodni 5–7 jest w hutach i budownictwie ok. 1,4–1,8× wyższy niż przed kryzysem
(próbka: seed `balance-0`); Volta zyskuje ok. 25%, żywność ok. 10%. Tracą Nord, logistyka i Terra. Powód: ceny
w niedoborze rosną procentowo, a z nimi marże.

**F-06 · Płaskie spółki (średnie).** Huty i budownictwo często stoją na progu 55% majątku — wyniki nie ruszają
kursu. Przez rezerwę 2 tygodni budownictwo nie płaci dywidend w ogóle, huty prawie wcale.

**F-07 · Brak deflacji i zapasów (niskie/projektowe).** Firmy produkują na zamówienie, więc nadpodaż nie powstaje:
dyskonto cenowe istnieje w kodzie (i ma testy), ale w grze nie występuje.

**F-08 · Nierówni rywale (średnie).** Voss wygrywa ok. 84% gier z pasywnym graczem, Kane 2% — jego strategia
trafia w słabość F-04.

**F-09 · Fundusz rynku zbiera gotówkę (niskie w M1).** Jako większościowy udziałowiec dostaje większość dywidend
(2,0 → 4,0 mln). Pieniądz jest zaksięgowany, ale wypada z gry.

## Czego te liczby nie pokazują

- Nikt nie grał jeszcze w to jako człowiek — przyjemność rozgrywki i czas do pierwszej decyzji (cel: 60 s) są niezmierzone.
- Strategie testowe to proste skrypty; lepszy gracz może znaleźć mocniejsze nadużycia.
- „Gracz wydarzeń” ma zaszytą wiedzę, że po naprawie warto kupić Nord. Człowiek zdobędzie ją po jednej partii.
