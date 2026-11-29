# CORP-02 — dominacja rynkowa (0.1.7)

## Wniosek

Konkurencja działa: ceny, wybór dostawców, udziały w rynku i straty są prawdziwe, a w długim okresie gospodarka
trzyma się wyraźnie lepiej niż w 0.1.6. **Główny cel pozostaje niespełniony: proste strategie przejęciowe nadal
przegrywają z rywalami.** Czy dobry gracz może dzięki nowym narzędziom zbudować dominującą spółkę, pokaże dopiero
playtest.

## Co powstało

Opis: `PRODUCT_MARKET_DESIGN.md`. Własne oferty cen i pięć polityk; pięć sposobów wyboru dostawców i preferowani
dostawcy; przydział popytu przez atrakcyjność z przekierowaniami; niezawodność i udziały w rynku; polityki zarządów i
rywali; ekran „Konkurencja”, „Ceny i dostawcy” w Moim imperium, „Pozycja na rynku” w spółce; wiadomości z
rozliczeń (zdobyci i utraceni klienci, obniżki rywali, zawiedziony preferowany dostawca, straty). Balans `corp02`,
schemat 8; kariery 0.1.0–0.1.6 identyczne jak wcześniej.

## Testy

`typecheck` i build bez błędów; Vitest 296/296 (w tym 8 testów konkurencji i zgodność 0.1.6); Playwright 18/18, w tym ścieżka:
przejęcie małej spółki → modernizacja → zmiana ceny → udział w rynku 3% → 9,2% → pozycja i imperium po zapisie.

## Gospodarka: `eco13` → `corp02`

Indeksy: ostatnie 26 tygodni wobec tygodni 2–9.

| Miara | 52 tyg. (2 światy) | 156 tyg. (2 światy) | 520 tyg. (1 świat) |
|---|---|---|---|
| Realna konsumpcja | 102,5 → 103,0 | 81,8 → 95,4 | 78,9 → 86,0 |
| Płace | 93,2 → 94,9 | 76,5 → 85,8 | 71,3 → 74,7 |
| Produkcja w cenach bazowych | 98,3 → 100,2 | 85,5 → 94,8 | 81,4 → 86,4 |
| Wykorzystanie mocy | 89,7 → 89,5% | 81,0 → 85,7% | 79,0 → 80,6% |
| Moce wobec startu | 102 → 100% | 103 → 106% | 119 → 143% |
| Rozbudowy | 8 → 1,5 | 14 → 31 | 92 → 204 |
| Tygodnie spółek ze stratą | 0,6 → 1,7% | 0,1 → 1,3% | — → 12,9% |
| Spółki ze stratą na końcu | 0 → 0,5 | 0 → 0,5 | 2 → 9 (48) |
| Rozrzut cen w sektorze (na końcu) | 0 → 1,4% | 0 → 2,7% | 0 → 8,3% |
| Największy udział w rynku sektora (średnio) | — → 40% | — → 40% | — → 44% |
| Średnia zmiana kursu / tydz. | 0,55% | 0,29 → 0,37% | 0,22 → 0,42% |
| Spółki kontrolowane przez rywali | 5,5 → 6,5 | 27,5 → 24,5 | 46 → — (46) |

- Rynek płaci za rozbudowę: spółka pełna i nie droższa od rywali może zdobyć klientów, więc inwestycje nie wygasają
  tak szybko jak w 0.1.6.
- Pojawiło się ryzyko: spółki tracą klientów i bywają na stracie; po 10 latach 4 mają zaległości.
- Po 10 latach wciąż jest stagnacja względem startu (przyczyny z `ECO_13A_REPORT.md` nie zniknęły).
- Próby są małe; przebieg 520-tygodniowy liczono przed drobną poprawką polityki „zdobywanie rynku”.

## Strategie inwestora

Proste automaty (`scripts/lab/takeover.ts`). Majątek końcowy w tys. $, miejsce z 16.

| Strategia | 52 tyg. (3 światy): majątek · miejsca | 156 tyg. (2 światy): majątek · miejsca |
|---|---|---|
| A pasywny portfel | 270 / 478 / 665 · 15, 16, 16 | 1896 / 1368 · 12, 16 |
| B przejęcia + maks. dywidendy | 155 / 621 / 622 · 16, 16, 16 | 964 / 2697 · 16, 10 |
| C przejęcia + modernizacja + rynek | 169 / 360 / 543 · 16, 16, 16 | 723 / 572 · 16, 16 |
| D wojna cenowa (86% kursu) | 137 / 144 / 164 · 16, 16, 16 | 241 / 205 · 16, 16 |
| E integracja pionowa | 141 / 747 / 553 · 16, 14, 16 | 490 / 2449 · 16, 12 |
| F „monopol” w żywności | 282 / 497 / 531 · 14, 16, 16 | 2229 / 1604 · 7, 16 |
| G przejęcia defensywne | 102 / 503 / 711 · 16, 16, 13 | 231 / 847 · 16, 16 |

Mediana rywali: 350–866 tys. $ po roku, 1,7–3,0 mln $ po 3 latach.

- **Wojna cenowa bez wolnych mocy niszczy majątek.** Przy pełnym zakładzie niższa cena nie zwiększa sprzedaży.
- „Monopol” zdobył tylko jedną spółkę żywnościową — fundusz rzadko ma 51 udziałów, o które chodzi.
- Strategie przejęciowe są słabsze od pasywnej, a pasywna też przegrywa z rywalami.

### Dlaczego (obserwacje i hipotezy)

1. **Premia za pakiet** ok. 20% jest stratą od pierwszego dnia.
2. **Bezczynna gotówka:** automat czeka, aż będzie go stać na 51 udziałów, a fundusz je ma (D-33). Rywale mają
   w tym czasie pieniądze w akcjach.
3. **Przejęta spółka przestaje sama inwestować**, dopóki właściciel nie zleci projektu lub nie włączy delegowania;
   rywale rynkowi w tym czasie się rozbudowują (D-32). Automaty B, D i G tego nie robią.
4. **Wycena uznaje 50% nakładów.** Zbadane: przy 80% wynik strategii C rośnie tylko o ok. 1–8% (3 światy po roku),
   więc to nie jest główna przyczyna. Parametru nie zmieniono.
5. Automaty nie wybierają spółki z wolnymi mocami do wojny o klientów, nie reagują na ceny rywali i nie sprzedają.

Punkty 1–3 i 5 są hipotezami z zachowania automatów; nie sprawdzono ich osobnymi wariantami.

## Wydajność

48 spółek, 52 tygodnie: mediana tury 300 ms wobec 182 ms w `eco13` (+65%), p95 447 / 276 ms, zapis 4,9 / 4,8 MB.
Cel poniżej 500 ms zachowany, ale zapas zmalał; koszt to wybór dostawców w każdej turze i w prognozach AI.
Szczegóły: `PERFORMANCE_REPORT.md`.

## Nie zrobiono / ograniczenia

- Przewaga właściciela (D-31) nieosiągnięta.
- Cena jest jedna dla wszystkich klientów; brak cen wewnętrznych, kontraktów i kosztów zmiany dostawcy poza
  „dotychczasową współpracą”.
- Prognoza ceny i zysku w panelu sięga 3 tygodni i nie przewiduje reakcji rywali.
- Wiadomość o udziale w rynku porównuje 4 tygodnie; przyczyny zmiany nie rozdziela między cenę, dostawy i rywali.
- Brak testów ręcznych odczuć z gry; tylko Chromium; strojenie parametrów minimalne.

## Następny krok

Playtest właściciela. Przed WORLD-02 warto rozstrzygnąć D-31–D-33.
