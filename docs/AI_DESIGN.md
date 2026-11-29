# Rywale AI

Kod: `src/engine/ai/`. Bez modeli językowych i bez losowych sztywnych skryptów.

## Zasady

Ten sam kapitał, ceny, limit 3 działań, walidacja i wykonanie co gracz. Wejście: `PublicView` (bez seeda,
harmonogramu wydarzeń i pamięci innych). Losowy jest tylko błąd oceny (±2,5–4% prognozy), osobny dla
rywala, tygodnia i spółki.

## Jak myśli

1. **Przekonania** (`beliefs.ts`): z wiadomości. Ostrzeżenie → prawdopodobieństwo zależne od charakteru,
   gaśnie po 2 tygodniach. Awaria → pewna, z własnym założeniem o czasie trwania.
2. **Prognoza** (`forecast.ts`): ten sam solver co gra, bez wahań popytu: wariant spokojny i wariant dla każdego
   przekonania; wynik ważony prawdopodobieństwem. Kane (bez analizy drugiego rzędu) przecenia tylko spółkę, której wiadomość dotyczy.
3. **Ocena działań:**
   `zwrot + strategia + synergia + okazja cenowa − ryzyko − płynność − koncentracja − koszt`,
   składowe znormalizowane do ok. [−1, 1], wagi per rywal.
4. **Sprzedaż:** ucieczka od spodziewanej straty albo rotacja do dużo lepszej okazji, gdy brakuje gotówki.
5. **Zarząd:** dla kontrolowanej spółki porównuje prognozy limitów produkcji 100/75/50%.
6. **Pamięć:** ostatnie zakupy/sprzedaże (bez szarpania portfelem) i tryb: akumulacja / obrona / odbudowa.

Każda decyzja ma uzasadnienie złożone z liczb, które ją wywołały; widać je po rozliczeniu tygodnia.

## Żywa gospodarka (DOM-01)

- Prognoza startuje od warunków obserwowanych (`domino/outlook.ts`): zmierzony popyt, trwające zdarzenia
  z typowym pozostałym czasem, raty napraw i wstrzymane dywidendy.
- Przekonania: cztery najsilniejsze otwarte sygnały; trafność z wiadomości × ufność osobowości (0,45–1,3).
- Ryzyko awarii liczone z publicznego stanu zakładu obniża oczekiwany zwrot.
- Ostrożność: recesja w ogłoszeniu ekonomistów albo duże zagrożenie posiadanych pakietów.
- Właściciel: pełna produkcja spółki w naprawie; po niedawnej awarii wzmożona konserwacja.

Rywale nie znają `state.world`, seeda ani przyszłych zdarzeń. Architektura oceny nie została przebudowana.

## Rynek kapitałowy (MKT-01)

Decyzje zarządu jak dotąd; handel w `engine/capital/investor.ts`: zlecenia z limitem, odpowiedzi na oferty,
najwyżej jedna własna oferta pakietowa tygodniowo. Opis ocen: `MARKET_DESIGN.md`. Rywale nie widzą zleceń gracza
z bieżącego tygodnia; oferty skierowane do nich oceniają po złożeniu, z tego samego widoku otwarcia. Ograniczenie:
oferta przyjęta w ocenie może przepaść, bo gotówkę rezerwują własne zlecenia rywala.

## Inwestycje i zarządy (CORP-01)

`corp/board.ts`: przegląd co 4 tygodnie dla spółek bez właściciela lub z delegacją; strategie i progi zwrotu w
`CORPORATE_MANAGEMENT.md`. Rywal-właściciel deleguje zarządowi (Kane: wzrost; Voss, Crowe: rentowność) i sam
zarządza limitem, dywidendą i konserwacją. Rywale sprzedają pakiety (także po modernizacji). Ograniczenie: Kane nie
planuje rozbudowy przeciw importowi ani konkurentom — reaguje tylko przez ceny widziane w prognozach.

## Kalibracja do balansu

Progi zwrotu są skalowane przez `balance.ai.returnScale / 0,2`, a horyzont wydłużany o `extraHorizon`
(`bal01`: 0,064 i +4), bo zwroty są tam ok. trzykrotnie niższe. Właściciel-AI ustawia też konserwację: wzmożoną,
gdy majątek zużyty, ograniczoną przy braku gotówki. Nie dławi produkcji spółki zużytej lub bez gotówki i nie
wybiera limitu, przy którym spółka traci. W karierze horyzont nie jest przycinany końcem gry. Sprzedaje najwyżej
tyle, ile fundusz może zapłacić.

## Charaktery

| | Kane | Voss | Crowe |
|---|---|---|---|
| Horyzont | 5 | 4 | 4 |
| Wiara w ostrzeżenie (niskie/podwyższone) | 10% / 25% | 35% / 65% | 45% / 75% |
| Rezerwa gotówki (zwykle/w obronie) | 5% / 5% | 3% / 12% | 12% / 50% |
| Maks. pozycja | 75% | 30% | 45% |
| Analiza łańcucha | nie | tak | tak |
| Szuka kontroli | tak | nie | nie |
| Wyróżnik | energia, ruda, transport | dywersyfikacja | kupuje spadki |

Crowe docelowo handluje wierzytelnościami (M2). Arthur Sterling i Adrian Wolfe wymagają kredytu (M2/M3).

## Znane słabości

- Prognoza zakłada, że inni nic nie zrobią; rywale nie modelują się nawzajem.
- Crowe gromadzi gotówkę, ale kupuje podobne spółki co Voss.
- Kane przegrywa, bo kontrola jest nieopłacalna (BALANCE_REPORT F-04).
- Brak poziomów trudności.
