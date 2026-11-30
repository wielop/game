# FIN-05 — kontrakty (0.2.1)

## Wniosek

**Kontrakty działają mechanicznie: wchodzą w produkcję, płatności, wycenę i kredyt, a rywale i zarządy ich
używają. Nie zmieniają wyraźnie gospodarki ani wyników inwestorów** — różnice wobec `fin01` mieszczą się w rozrzucie
między światami. Nie rozwiązują gromadzenia gotówki: bez daniny gospodarka nadal się załamuje. `fin05` zachowuje
daninę i jest domyślna w nowych karierach.

Opis mechanik: `CONTRACT_SYSTEM_DESIGN.md`, `CONTRACT_SETTLEMENT_DESIGN.md`.

## Przykładowe umowy z kariery bez gracza (seed `k-1`, 156 tyg.)

| Rodzaj | Dostawca → odbiorca | Warunki | Przebieg |
|---|---|---|---|
| Stała cena | Atlas Steel → Metro Construction | 2,29 jedn. stali × 13 tyg. po 7 912 $ | całość, 235 288 $; odbiorca zapłacił 31 716 $ ponad rynek |
| Przedpłata | Apex Utilities → Northstar Oil | 4,53 jedn. energii × 13, 98,9% rynku, 8 929 $ z góry | całość, 58 849 $ |
| Rezerwacja | Helios Energy → Ironstone Mining | 4,63 jedn. energii × 13 po 1 130 $ | całość, 67 990 $ |
| Inwestycyjny | UrbanWorks → Nord Energy | 0,82 jedn. usług budowlanych × 4 | całość, 51 834 $ |
| Z brakami | Hale Hutnictwo 92 → UrbanWorks | 1,54 jedn. stali × 13 | brakło 4,03 jedn.; odbiorca wyszedł bez opłat |
| W grupie | Raman Hutnictwo 117 → Apex Motors | indeks 100%, bez kar | całość, 120 998 $ |

`npx tsx scripts/lab/contract-examples.ts 156 k-1`.

## Gospodarka: `fin01` i `fin05` na tych samych seedach

Indeksy: ostatnie 26 tygodni wobec tygodni 2–9.

| Miara | 52 tyg. (4 światy) fin01 / fin05 | 156 tyg. (4 światy) | 520 tyg. (2 światy, każdy osobno) fin01 | fin05 |
|---|---|---|---|---|
| Produkcja | 107 / 106 | 123 / 122 | 131 · 123 | 123 · 124 |
| Realna konsumpcja | 133 / 132 | 160 / 159 | 154 · 143 | 146 · 145 |
| Płace | 102 / 102 | 106 / 105 | 108 · 101 | 102 · 102 |
| Niezaspokojone zamówienia, % | 2,5 / 2,7 | 1,7 / 1,7 | 0,3 · 2,8 | 0,5 · 1,7 |
| Spółkotygodnie ze stratą, % | 1,2 / 1,2 | 1,5 / 0,9 | 2,0 · 8,5 | 0,8 · 5,1 |
| Spółkotygodnie z zaległościami, % | 0,2 / 0,2 | 0,1 / 0,1 | 1,6 · 6,2 | 0,1 · 2,6 |
| Rozrzut marży (odch. std., pkt) | 3,3 / 3,5 | 2,6 / 3,2 | 3,1 · 2,7 | 5,8 · 4,2 |
| Kredyty spółek łącznie, tys. $ | 23 / 12 | 72 / 59 | 69 · 99 | 145 · 86 |
| Krajowe zakupy inwestycyjne, tys. $/tydz. | 139 / 142 | 126 / 129 | 49 · 47 | 59 · 45 |
| Gotówka inwestorów, mln $ | 2,4 / 2,2 | 13,7 / 14,7 | 24,1 · 26,5 | 23,9 · 25,2 |

- Mniej tygodni ze stratą i zaległościami w tych próbach, ale **mniej stabilne marże**; po 10 latach produkcja raz
  wyższa, raz niższa. Nie ma podstaw, by mówić o poprawie.
- **Popyt na kredyt spółek** nie wzrósł w sposób widoczny.
- **Obieg pieniądza** bez zmian.

### Bez daniny (`fin05+noInvestors`, 520 tyg., 2 światy)

Konsumpcja 14 i 65, produkcja 10 i 43, płace 12 i 40; inwestorzy trzymają 60 i 54 mln $ z ok. 74, zagranicy zostaje
0,3–0,5 mln $. Załamanie jak w FIN-01. **Kontrakt handlowy nie jest ujściem oszczędności.**

## Jak używają kontraktów zarządy (520 tyg., świat 1 / 2)

| Miara | Wynik |
|---|---|
| Zawarte umowy | 1866 / 1756 (przeciętnie ok. 50 trwających) |
| Propozycje, kontrpropozycje, odrzucenia | 3702 / 3334 · 1075 / 890 · 754 / 679 |
| Udział produkcji w umowach (cały przebieg) | 9,7 / 9,6% |
| Stała cena · przedpłata · rezerwacja | 70 / 170 · 18 / 19 · 12 / 27 |
| Inwestycyjne (4 tyg.) · w grupie | 78 / 52 · 315 / 296 |
| Dostarczona część należnej ilości | 99,8 / 99,2% |
| Tygodnio-umowy z brakiem: nie potrzebował · moce · surowce · awaria | 228 / 283 · 48 / 74 · 29 / 25 · 26 / 25 |
| Brak gotówki odbiorcy | 0 / 5 tygodnio-umów |
| Kary i opłaty łącznie | 29 / 94 tys. $; na końcu nic nie zalega |
| Przedpłaty łącznie | 104 / 194 tys. $ |
| Największy odbiorca w umownym wolumenie towaru (średnio) | 40 / 31% |

## Strategie gracza (156 tyg.; majątek w tys. $ · miejsce z 16; świat 1 / 2)

Wszystkie poza `voss` najpierw przejmują małą spółkę wezwaniem i dalej działają jak automat przejęć.

| Strategia | Majątek | Umowy spółek gracza | Kary i opłaty, tys. $ |
|---|---|---|---|
| bez aktywnych umów | 1874 (10) / 1873 (9) | 4 / 12 (przejęte i zastane) | 0 |
| delegacja zarządom | 1871 (10) / 2097 (8) | 11 / 21 | 0 |
| integracja pionowa | 1944 (9) / 2104 (8) | 23 / 2 | 0 |
| stałe ceny | 1885 (10) / 1820 (12) | 38 / 44 | 0 |
| przedpłaty za rabat | 1880 (10) / 1967 (9) | 60 / 77 | 0,1 |
| zajmowanie mocy (rezerwacje) | 2240 (5) / 1840 (9) | 59 / 42 | 96 / 57 |
| funkcja rywala Voss (dla porównania) | 3178 (1) / 2541 (4) | 0 | 0 |

**Żadna strategia kontraktowa nie ma tu przewagi.** Rezerwacje płacą wysokie opłaty za nieodebraną ilość i raz
pomagają, raz nie. Automaty są proste; dwa światy to za mało na wniosek o strategii.

## D-39: skąd wysokie zwroty z udziałów

`scripts/lab/returns.ts` (104 tyg., 2 światy; pomiar przed ostatnią korektą zachowań zarządów). Zmiana na 8 tygodni,
średnia spółek:

| Tygodnie (świat 1) | Razem | Dywidendy | Wzrost uznanej rentowności | Gotówka i reszta |
|---|---|---|---|---|
| 1–8 | 14% | 5 | 5 | 4 |
| 9–40 (cztery okna) | 26–40% | 8–14 | 13–24 | 1–5 |
| 49–104 | 2–35% | 8–12 | −4 do 16 | −3 do 8 |

- **Początkowe wyceny są systematycznie niskie:** tygodniowy wynik operacyjny w tygodniach 9–52 to mediana 1,8–1,9
  szacunku startowego (powyżej niego 48 i 46 z 48 spółek). Szacunek pochodzi z jednego tygodnia po cenach bazowych;
  przez pierwsze ok. 40 tygodni wycena go dogania. Mnożnik wyceny wobec zysku się nie zmienia (ok. 59–60 tygodni).
- **Po normalizacji zostają dywidendy ok. 8–14% na 8 tygodni**, a kredyt kosztuje ok. 5–9% na 8 tygodni (31–56%
  rocznie). Dźwignia opłaca się strukturalnie, nie tylko na starcie.
- Ceny transakcji: na początku 5–11% poniżej wyceny, później od −1 do +8%.
- Ta sama strategia (pięć najlepszych z prognozy) bez kredytu i z wybiórczą dźwignią (do 25% majątku), 3 światy:
  1150 / 1972 / 1015 tys. $ bez, 1172 / 3204 / 2340 z kredytem; koszt finansowania 122–274 tys. $, żadnej egzekucji.
  Rozrzut jest ogromny (różne przejęcia po drodze), ale kredyt ani razu nie zaszkodził.

Nie znaleziono błędu księgowego ani wycenowego, więc **balansu i stóp nie zmieniono**. Do kompleksowego balansu:
szacunek startowy, mnożnik wyceny lub wypłata dywidend, koszt kredytu.

## Testy i wydajność

- `typecheck` i build bez błędów. Końcowa regresja po ostatniej poprawce: **Vitest 401/401, Playwright 32/32**.
- Nowe: 29 testów silnika (`fin05.test.ts`), 6 ścieżek w przeglądarce (`contracts.spec.ts`, w tym 5 wymaganych) i 3
  testy zgodności z 0.2.0. Zmienione oczekiwania starych testów: domyślny balans `fin05`, schemat 12.
- Wydajność (48 spółek, 52 tyg., jeden wątek): mediana 266 ms, p95 400 ms (`fin01`: 229 / 329); zapis 6,3 MB (6,0).

## Błędy znalezione i naprawione w trakcie

- Zarządy nigdy nie płaciły z góry i zamawiały według mocy, nie zużycia (setki tygodni z nieodebranym towarem).
- Oferta wiążąca sprzedawcy mogła zostać przyjęta przez odbiorcę bez pieniędzy na pełną przedpłatę.
- Odrzucona przez zarząd oferta wiążąca wyświetlała się jako wygasła.
- Szeroka tabela kontraktów ucinała szczegóły dostaw.

## Ograniczenia

- 10 lat tylko na 2 światach, strategie na 2 światach przez 3 lata.
- Budowy nowych spółek nie zawierają kontraktów.
- Zarządy nie renegocjują z własnej woli, nie rezygnują za opłatą, proponują jedną umowę na 6 tygodni; rezerwacje i
  przedpłaty są u nich rzadkie.
- Prognozy spółek (Perspektywy) znają z umów tylko to, co publiczne; własnych poufnych cen nie uwzględniają.
- Ochrona udziałowców to pasmo cen i zakaz przedpłat i kar między spółkami powiązanymi oraz ocena niezależnych
  zarządów; nie prowadzono szerokiego szukania nadużyć.
- Brak regulacji antymonopolowych. Opłata za nieodebraną ilość nie ma osobnego limitu poza wolumenem.
- Niezapłacone roszczenia są obsługiwane tylko z bieżącej gotówki (FIN-07, FIN-13).
- Nikt nie ocenił przyjemności z gry; tylko Chromium.

## Następny krok

Playtest właściciela. Dalsza rozbudowa zatrzymana; następne w kolejce FIN-07.
