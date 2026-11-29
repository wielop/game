# Model ekonomiczny

Parametry: `src/engine/config/balance.ts` (wersja 0.1.0), scenariusze: `config/scenarios.ts`.

## Kolejność tygodnia (`engine/turn.ts`)

1. Rywale decydują na podstawie publicznego widoku z początku tygodnia (nie widzą zleceń gracza).
2. Walidacja wszystkich zleceń względem stanu otwarcia (gotówka, udziały, limit 3 działań).
3. Decyzje zarządów wchodzą w życie.
4. Giełda: wszystkie sprzedaże, potem wszystkie zakupy, po kursie z poprzedniego zamknięcia.
5. Wydarzenia ustalają moce. Plan popytu (od końca łańcucha), potem dostawy i produkcja (od energii).
   Płatności: zaległości, koszty stałe, towary, płace.
6. Księgi spółek: wynik, zapasy, amortyzacja.
7. Dywidendy.
8. Nowe ceny towarów, wyceny, kontrola, raporty, wiadomości, ranking.
9. Niezmienniki. Jakikolwiek błąd unieważnia cały tydzień.

## Produkcja

- Kolejność: energia → ruda → transport → stal → żywność → budownictwo.
- Popyt przemysłowy wynika z receptur i planów (moce, gotówka, opłacalność), popyt końcowy z konfiguracji.
- Plan sektora dzielony między firmy proporcjonalnie do mocy, z limitami (water filling).
- Niedobór: gospodarstwa mają pierwszeństwo dla energii i transportu, reszta proporcjonalnie.
- Energia, transport i budownictwo wygasają; ruda, stal i żywność mogą leżeć w zapasach.
- Surowiec dostarczony, a niewykorzystany z powodu innego braku: opłacony; nietrwały jest stratą, trwały zapasem.
- Firma płaci najpierw zaległości i koszty stałe. Produkcję ogranicza gotówka z początku tygodnia.
  Nieopłacone koszty stałe to zaległość (jedyne zobowiązanie w M1), blokuje dywidendy.

## Popyt końcowy

`popyt = baza × clamp((cena/bazowa)^−e, 0,5, 1,5) × (1 ± 4%)`, ograniczony gotówką kupującego.
Elastyczności: żywność 0,25, energia gospodarstw 0,15, budownictwo 0,9, eksport stali 0,8.

## Ceny

```
niedobór:   presja = zamówienia / dostawy − 1
nadpodaż:   presja = zamówienia / oferta − 1      (oferta = produkcja + zapas producenta)
presja     = clamp(presja, −0,5, 2)
cel        = bazowa × exp(0,7 × presja)
nowa       = clamp(stara + 0,55 × (cel − stara), 0,8 × stara, 1,3 × stara)
```

Transakcje tygodnia rozliczają się po cenie z jego początku. Wolne moce nie są podażą.

## Rachunkowość spółek

```
EBITDA        = przychody − surowce − płace − straty − koszty stałe
wynik netto   = EBITDA − amortyzacja (2% majątku z początku tygodnia)
kapitał       = gotówka + zapasy po koszcie + majątek − zaległości
Δ kapitału    = wynik netto − dywidendy          (sprawdzane co tydzień dla każdej spółki)
```

## Wycena

```
EBITDAn  = średnia z 4 ostatnich tygodni (start: estymata spokojnego tygodnia)
EV       = max(0,55 × majątek, 16 × max(0, EBITDAn))
wartość  = max(0, EV + gotówka + 0,7 × zapasy − zaległości)
kurs     = wartość / 100
```

Gotówka obrotowa jest liczona raz (w „gotówce”); EV nie zawiera osobnej korekty kapitału obrotowego.

## Giełda

- Kupno k-tego udziału: `kurs × (1 + 0,02 + 0,005 × max(0, k − 5))`; sprzedaż analogicznie w dół.
- Kontrahentem jest Fundusz rynku; udziały i gotówka muszą istnieć. Transakcje nie zmieniają kursu fundamentalnego.
- 51 udziałów daje kontrolę od następnego tygodnia.

## Wynik inwestora

- **Realizowalny** (ranking): gotówka + przychód ze sprzedaży każdego pakietu dziś jednym blokiem.
- **Papierowy**: gotówka + udziały po kursie.

## Pieniądz

Zamknięta pula 19,03 mln $ na 22 kontach (w M1 sektor publiczny i dwie instytucje finansowe są nieaktywne).
Płace → gospodarstwa; koszty stałe → rynek zewnętrzny; rynek zewnętrzny płaci za budownictwo i stal.
Każdy ruch to transakcja: płatnik, odbiorca, kwota, powód, referencja, tydzień, numer.

## Scenariusz

Tydzień 2: ostrzeżenie o zaległościach Nord Energy. Tydzień 3: raport o ryzyku. Produkcja tygodni 4–6: −60% mocy
Nord (140 → 95 jednostek energii). Tydzień 7: pełne moce. Informacja o awarii pojawia się dopiero po rozliczeniu
tygodnia 4 — wcześniej gracz ma tylko sygnały.

## Zweryfikowane względem referencji

`reference-baseline` i `reference-shock` (bez finansów, elastyczności, zapasów, dywidend i wahań) odtwarzają
`stress_test_results.csv` we wszystkich 12 tygodniach z odchyleniem ≤ 0,00005.
Rozszerzenia (elastyczność, zapasy, dywidendy, wahania) **nie** mają zewnętrznej referencji — chronią je tylko
testy niezmienników i symulacje.
