# Zarządzanie przedsiębiorstwami (CORP-01, wersja 0.1.4)

> **CORP-02 (0.1.7, `corp02`)**: właściciel ustala politykę cenową (automatyczna, marża, zdobywanie rynku, stabilna,
> ręczna), sposób wyboru dostawców i preferowanych dostawców; nowe ekrany „Konkurencja” i „Pozycja na rynku”.
> Polityki obowiązują do zmiany. Spółka przejęta przez gracza ma ceny automatyczne, dopóki ich nie zmienisz, i sama
> nie inwestuje bez delegowania zarządu. `PRODUCT_MARKET_DESIGN.md`.

> **ECO-13A (0.1.6, `eco13`)** zmienia projekty: zamiast rat 25/50/25 płaconych za granicę projekt zamawia dostawy i
> płaci przy odbiorze. Koszt początkowy to wycena; zatwierdzony budżet = 115%; ukończenie wymaga dostaw i czasu;
> właściciel może wstrzymać, wznowić, anulować i podnieść budżet. Zarządy patrzą na kolejki u dostawców i moce
> budowane przez konkurentów. Szczegóły: `INVESTMENT_DEMAND_DESIGN.md`. Poniżej opis `corp01` / `world01`.

Konfiguracja `corp01` (`config/corp.ts`), kod `engine/corp/`. Starsze kariery działają po staremu.
Wyniki: `CORP_01_REPORT.md`.

## Stan spółki

Tożsamość (nazwa, sektor, moce bazowe) się nie zmienia. Parametry dnia podaje `profile(balans, spółka)`: moce
nominalne, płaca na jednostkę, receptura, koszty stałe, wartość odtworzeniowa, pojemność magazynu. Korzystają z
tego produkcja, konserwacja, ryzyko awarii, dywidendy, wycena, prognozy, AI i interfejs. `FirmState.corp` trzyma
poziomy modernizacji, projekty, łączne nakłady i inwestycje w budowie.

## Projekty

| Projekt | Efekt po ukończeniu | Koszt | Tygodnie |
|---|---|---|---|
| Rozbudowa mała / średnia / duża | moce +10 / 20 / 35% bazowych (łącznie ≤ 100%) | udział × bazowa wartość × mnożnik sektora × (1 + dotychczasowa rozbudowa) | 6 / 10 / 16 |
| Automatyzacja (3 poziomy) | płaca −10, −7, −4% | 30 / 45 / 60 tyg. oszczędności przy pełnych mocach | 8 |
| Efektywność (3 poziomy) | zużycie surowców −6, −4, −2% | 35 / 45 / 60 tyg. oszczędności | 8 |
| Generalny remont (stan < 92%) | stan 100%; w trakcie moce −25% | 80% ceny odrobienia konserwacją | 4 |
| Magazyn (2 poziomy) | +2 tyg. zapasu | 3 tyg. zakupów surowców magazynowalnych | 5 |

Rozbudowa podnosi koszty stałe (0,7 × udział) i wartość odtworzeniową, a z nią konserwację i koszt awarii.
Modernizacje dodają po 2–3% kosztów stałych i wartości. Mnożniki budowy: energia, ruda, logistyka 4; żywność 3,5;
stal 2,2; budownictwo 1,6.

**Płatności:** 25% na start, 50% w równych ratach, 25% przy ukończeniu — z gotówki ponad pełny tydzień kosztów bieżących, rachunki
za naprawy i zaległości, przed dywidendami. Brak pieniędzy = projekt wstrzymany do ich uzbierania. Właściciel może
wstrzymać, wznowić lub anulować (wydane pieniądze są spisywane, nic nie wraca). Jeden projekt naraz. Projekt
należy do spółki i zostaje po zmianie właściciela. Polecenie przepada, gdy autor traci kontrolę w tym tygodniu.

## Księgowość i wycena

- Płatność to przelew do rynku zewnętrznego (uproszczony wykonawca; **nie** jest produkcją krajowego budownictwa),
  pozycja `capex`. Nie jest kosztem operacyjnym: powiększa inwestycje w budowie.
- Po ukończeniu trafia do majątku produkcyjnego i jest amortyzowana. Anulowanie to strata (`impairment`).
- Kapitał = gotówka + zapasy + majątek + inwestycje w budowie − zaległości;
  zmiana kapitału = wynik netto − dywidendy (sprawdzane co turę).
- Wycena nie rośnie od samych zakupów: uznaje tylko 50% pieniędzy w otwartych projektach i — przez 26 tygodni po
  ukończeniu — malejącą część tej kwoty. Dalej liczą się faktyczne zyski i próg majątkowy (30% wartości).
- Zapasy w wycenie po niższej z cen: kosztu i rynkowej.

## Magazyny

Zapas docelowy (w tygodniach pełnych mocy, najwyżej pojemność) dotyczy surowców magazynowalnych (ruda, stal,
żywność; nie energia ani transport). Dokupowany jest od prawdziwych dostawców, po zakupach produkcyjnych i tylko za
wolną gotówkę; przy niedoborze zużywa się go sam. Magazynowanie kosztuje 0,4% ceny bazowej tygodniowo.

## Import rudy

Do 8 jednostek tygodniowo (popyt hut to ok. 26) po 135% ceny bazowej (cena zawiera transport zagraniczny — uproszczenie, bez popytu na
krajową logistykę). Odbiorcy przemysłowi kupują z zagranicy najpierw, gdy to tańsze od krajowego kursu, a w
przeciwnym razie tylko brakującą część — jeśli stać ich na dopłatę i nadal zarabiają. Import płacony jest rynkowi
zewnętrznemu, nie liczy się do produkcji ani dostaw krajowych, łagodzi niedobór i przez to cenę. Pozostałych
surowców importować nie można.

## Zarządy i rywale

Spółki bez właściciela i spółki z delegacją przeglądają inwestycje co 4 tygodnie: szacują dodatkowy wynik z
publicznych danych (ostatnie 8 tygodni), wybierają najkrótszy zwrot w granicach strategii (wzrost 70, rentowność
50, bezpieczeństwo 40, dywidendy 20 tyg.) i startują, gdy wolna gotówka pokrywa 70% kosztu; inaczej wstrzymują
dywidendy, by uzbierać. Rozbudowa tylko przy wykorzystaniu mocy ≥ 92%, bez spowolnienia i bez dławienia
produkcji. Strategia autonomiczna: bezpieczeństwo przy zużyciu lub brakach, wzrost przy nieobsłużonym popycie,
inaczej rentowność. Rywale jako właściciele delegują zarządowi (Kane: wzrost, Voss i Crowe: rentowność); te same
zasady i ceny co gracz.

## Analiza przed decyzją

Ten sam solver liczy spółkę z ukończonym projektem i bez niego przez 6 tygodni przy popycie −10%, bez zmian i +10%.
Pokazuje koszt, harmonogram, gotówkę, zmiany parametrów, zysk i produkcję na tydzień oraz zwrot. To prognoza.

## Giełda — poprawki (tylko `corp01`)

- Przyjęta oferta jest pewna: ma pierwszeństwo przed zleceniami aukcyjnymi przyjmującego (te są przycinane).
  Kolejność: odpowiedzi → nowe oferty → aukcja → polecenia zarządów → produkcja → raty inwestycji → dywidendy.
- Rywale proponują też sprzedaż pakietów (brak gotówki, słabe perspektywy, zbyt duża pozycja, zysk po modernizacji).
- Oferty do funduszu: sprzedaje tylko swoje udziały i żąda premii rosnącej z wielkością (od 110% wyceny); kupuje z
  wolnej gotówki do limitu posiadania, poniżej 92% wyceny.
