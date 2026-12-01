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

Kane, Voss i Crowe są w obu światach; pozostali tylko w dużym. Nowych dodaje się jako dane (`variant` w
`ai/personalities.ts`).

| Rywal | Typ | Cel | Preferowane sektory | Kontrola | Rezerwa (zwykle / obrona) | Horyzont |
|---|---|---|---|---|---|---|
| Marcus Kane | Monopolista | Kontrola nad wąskimi gardłami gospodarki | Energetyka, Wydobycie, Logistyka, Ropa i gaz, Paliwa | tak | 5% / 5% | 5 |
| Eleanor Voss | Analityczka makro | Najlepszy zwrot skorygowany o ryzyko | wszystkie | nie | 3% / 12% | 4 |
| Victor Crowe | Łowca okazji | Kupować przecenione aktywa po wstrząsie | Hutnictwo, Budownictwo, Wydobycie, Motoryzacja, Nieruchomości | nie | 12% / 50% | 4 |
| Richard Hale | Przemysłowiec | Własny, zintegrowany przemysł | Hutnictwo, Elektronika, Motoryzacja, Budownictwo | tak | 4% / 15% | 6 |
| Sophia Mercer | Negocjatorka | Wybrane przejęcia po rozsądnej cenie | Handel detaliczny, Żywność, Elektronika, Nieruchomości | tak | 18% / 15% | 4 |
| Arthur Sterling | Inwestor defensywny | Spokojny dochód bez dużych strat | Energetyka, Żywność, Handel detaliczny, Nieruchomości | nie | 20% / 45% | 6 |
| Adrian Wolfe | Spekulant | Najszybszy wzrost | wszystkie | nie | 1% / 3% | 3 |
| Dante Cross | Agresor korporacyjny | Kontrola nad jak największą liczbą spółek | wszystkie | tak | 3% / 15% | 4 |
| Nadia Brandt | Rentierka | Stały strumień gotówki | Nieruchomości, Handel detaliczny, Logistyka | tak | 10% / 45% | 6 |
| Oscar Lindqvist | Inwestor w wartość | Zysk z niedoszacowanych spółek | Ropa i gaz, Paliwa, Żywność | nie | 8% / 30% | 6 |
| Priya Raman | Strateg technologiczna | Nowoczesny łańcuch technologiczny | Elektronika, Motoryzacja, Logistyka | tak | 3% / 12% | 4 |
| Tomas Reyes | Konsolidator | Portfel wielu kontrolowanych spółek | Budownictwo, Wydobycie, Żywność | tak | 6% / 15% | 4 |
| Ingrid Falk | Strażniczka infrastruktury | Bezpieczna kontrola infrastruktury | Energetyka, Paliwa, Logistyka | tak | 12% / 45% | 6 |
| Marek Zieliński | Potentat spożywczy | Od pola do sklepu | Żywność, Handel detaliczny, Logistyka | tak | 4% / 15% | 6 |
| Camille Duval | Deweloperka | Imperium budowlane | Budownictwo, Nieruchomości, Hutnictwo | tak | 4% / 15% | 6 |

Różnią się też polityką zarządów (mandat, dywidenda), progiem i premią ofert pakietowych oraz tym, jak łatwo
sprzedają. Crowe docelowo handluje wierzytelnościami (M2); Wolfe nie ma dźwigni do czasu kredytów.

## Wydajność w dużym świecie (WORLD-01)

- Prognoza jest liczona raz na publiczny widok i zestaw fizycznych wstrząsów, potem współdzielona (informacje są
  publiczne; osobowość tylko inaczej waży wyniki).
- Wspólny horyzont prognozy: 8 tygodni.
- Właściciel przegląda w tygodniu jedną z kontrolowanych spółek (po kolei).
- Limit produkcji rywal ustawia tylko przy co najmniej 45% mocy sektora.

## Konkurencja o klientów (CORP-02)

Rywal co tydzień przegląda jedną swoją spółkę i ustawia jej politykę cen i dostawców (`marketStance`): Kane — przy
połowie mocy sektora marża, inaczej zdobywanie rynku; Hale, Raman, Reyes, Cross — zdobywanie rynku przy wolnych
mocach i dostawy z własnych spółek; Crowe i Lindqvist — poprawa marży i najtańsi dostawcy; Sterling, Brandt, Falk —
marża i niezawodni dostawcy; pozostali reagują na obciążenie. Przy stratach lub braku gotówki każdy wraca do cen
automatycznych. Korzystają tylko z publicznych danych; nie planują wielu tur naprzód.

## Przejęcia, nowe spółki i rynek pierwotny (WORLD-02)

- Odpowiadają na wezwania ogłoszone tydzień wcześniej (cały pakiet, połowa przy cenie blisko oczekiwań, odmowa) i
  sami ogłaszają wezwanie, gdy mają znaczący pakiet i szukają kontroli.
- Zakładają spółki (po jednym inwestorze rozważającym w tygodniu), dołączają do rund, zapisują się na emisje warte
  ceny, dopłacają do budów albo je porzucają, wprowadzają dochodowe spółki prywatne na giełdę i emitują udziały, gdy
  spółce brakuje gotówki na inwestycje. Warunki: `engine/ai/enterprise.ts`.
- Te same ceny, zlecenia i walidacja co gracz; tylko dane publiczne.

## Znane słabości

- Prognoza zakłada, że inni nic nie zrobią; rywale nie modelują się nawzajem.
- Crowe gromadzi gotówkę, ale kupuje podobne spółki co Voss.
- Kane przegrywa, bo kontrola jest nieopłacalna (BALANCE_REPORT F-04).
- Brak poziomów trudności.

## Finansowanie (FIN-01, `ai/finance.ts`)

Rywale składają te same zlecenia co gracz i przechodzą tę samą ocenę (`assessCredit`) i walidację. Każdy ma profil:
docelowy dług wobec majątku, udział wolnej gotówki na lokaty i na pożyczki, wymaganą nadwyżkę oczekiwanego zwrotu nad
kosztem kredytu, skłonność do finansowania projektów spółek.

| Rywal | Dług docelowy | Lokaty | Pożycza innym | Uwagi |
|---|---|---|---|---|
| Kane | 30% | — | — | przejęcia i spółki strategiczne |
| Hale | 15% | 10% | — | kredyty na projekty swoich spółek |
| Crowe | 10% | 15% | 50% | przyjmuje wyższe ryzyko przy mocnym zastawie |
| Sterling | 0 | 60% | 30% | ostrożny |
| Wolfe | 45% | — | — | największa dźwignia |
| Voss | 20% | 25% | 20% | żąda dużej nadwyżki zwrotu nad kosztem |
| pozostali | 0–35% | 0–50% | 0–30% | według charakteru |

Zasady wspólne: dług tylko przy małej gotówce i oczekiwanym zwrocie ponad koszt, najwyżej 80% tego, co da bank;
najpierw publiczny wniosek, potem bank; przedterminowa spłata po pół roku, gdy gotówka leży bezczynnie; rezerwa na
8 tygodni rat; lokata także po to, by uniknąć daniny (to ta sama możliwość, którą ma gracz). Żaden nie bierze
automatycznie maksimum.

Ranking „Perspektywy” (`prospects.ts`) to ta sama funkcja `assess` z przeciętnym zaufaniem do sygnałów i bez błędu
osądu.

## Kontrakty (FIN-05, `ai/contracts.ts`)

Negocjują zarządy (spółki bez właściciela, spółki rywali z ich charakterem, spółki gracza tylko po delegacji), tymi
samymi ofertami i sprawdzeniem warunków co gracz. Ocena `valueTerms` używa cen, niezaspokojonych zamówień, mocy,
gotówki i zaległości kontrahenta oraz opublikowanej koniunktury — bez prywatnych warunków cudzych umów i bez wiedzy o
przyszłości. Odpowiedź przychodzi najwcześniej tydzień po ofercie. Charaktery: `CONTRACT_SYSTEM_DESIGN.md`.
Słabości: zarząd proponuje najwyżej jedną umowę co 6 tygodni, nie renegocjuje z własnej woli i nie rozwiązuje
niekorzystnej umowy za opłatą.

## Wierzytelności (FIN-07, `ai/debt.ts`)

Rywale kupują, sprzedają, kontrują i ratują spółki tymi samymi poleceniami co gracz, z publicznego widoku i wspólnej
wyceny `appraiseReceivable`. Każdy ma `DEBT_STYLES`: udział wolnej gotówki, limit wobec majątku, wymagany zwrot i
ryzyko, rodzaje długów, skłonność do własnych ofert. Kupują co 2 tygodnie (własne oferty co 4), tylko gdy
oczekiwany zwrot przekracza próg — popytu nie generuje się na pokaz. Zarządy spółek (`boardDebt`) i banki
(`debt/banks.ts`) działają jak w `FACTORING_DESIGN.md` i `DEBT_MARKET_DESIGN.md`.

**Problem grywalności (playtest 002):** równość uprawnień nie daje równej gry; patrz `KNOWN_ISSUES.md` KI-01 i
`AI_01A_DIRECTION.md`.
