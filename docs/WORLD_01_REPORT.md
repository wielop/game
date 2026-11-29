# WORLD-01 — rozszerzający się świat (0.1.5)

## Co zrobiono

- Świat jako wersjonowana definicja; dynamiczne sektory, inwestorzy i graf produkcji z walidacją i wykrywaniem cykli.
- **48 spółek, 12 sektorów, 15 rywali** (8 z zamówienia i 7 dodanych na prośbę właściciela), 250 000 $ na start.
- Popyt gospodarstw z dochodów i oszczędności, trend popytu eksportowego, 8 nowych typów zdarzeń, import czterech
  towarów, skalibrowane salda i obieg pieniądza.
- Rynek: wyszukiwarka, filtr sektora, sortowanie (kapitalizacja, rentowność, zmiana wyceny, płynność, udziały),
  „Mogę przejąć”, obserwowane; porównanie branżowe w karcie spółki.
- Mapa sektorów z rozwijaniem i filtrem przepływów; ranking 16 inwestorów; wiadomości i zdarzenia wg ważności i
  portfela; wybór sektorów na wykresach.
- Zapisy w IndexedDB z kopią ostatniego dobrego stanu; stare kariery przenoszone i zachowywane; schemat 6.
- Poprawki z 0.1.4: automatyczna cena przy zakupie wielu udziałów, czytelna zmiana wyceny na rynku.

Dokumenty: `WORLD_DESIGN.md`, `SECTOR_MODEL.md` (receptury, parametry, 48 profili, salda), `AI_DESIGN.md`,
`PERFORMANCE_REPORT.md`.

## Testy

`typecheck`, build; Vitest 271/271 (w tym świat, graf, popyt, determinizm, zapis, księgowość); Playwright 16/16;
kariery 0.1.0–0.1.4 odtwarzają się identycznie (wzorce 0.1.4 wygenerowane kodem z tagu `v0.1.4`).

## Gospodarka (3 światy × 156 tygodni, bez gracza, `scripts/lab/world.ts`)

Wartości w tygodniu 26–156 (punkty co 26 tygodni).

| Miara | Zakres |
|---|---|
| Produkcja w cenach bazowych (tydzień 1 = 100) | 67–104 |
| Wykorzystanie mocy | 58–93% |
| Zaspokojone zamówienia | 98–100% |
| Udział importu w dostawach | 0–0,4% |
| Gotówka gospodarstw | 0,56–4,6 mln $ (start 4,2) |
| Mediana tygodniowej rentowności | 1,47–1,65% |
| Spółki ze stratą / zaległościami / bez produkcji | 0 / 0 / 0 |
| Moce wobec startu | 100–103% |
| Projekty otwarte | 100–140 w pierwszym roku, potem 1–52 |
| Spółki kontrolowane przez rywali | 1–2 po pół roku → 18–23 po trzech latach |
| Rywale z kontrolą / największy właściciel | 9–10 z 15 / 3–6 spółek |
| Transakcje | 17–35 na tydzień |
| Danina od gotówki **spółek** | 0 (pomiar nie obejmował funduszu i inwestorów — sprostowanie w `ECO_13A_REPORT.md`) |

## Strategie gracza (104 tygodnie, proste automaty, małe próby)

| Strategia | Światy | Majątek końcowy | Miejsce z 16 |
|---|---|---|---|
| Nic nie robi | 3 | 250 tys. $ | 16 |
| Przejmuje najrentowniejsze dostępne spółki pakietami z premią | 3 | 465–709 tys. $ | 16 |
| To samo + automatyzacja w przejętych | 3 | 493–725 tys. $ | 16 |
| Rozproszony portfel 16 najrentowniejszych | 3 | 662–995 tys. $ | 5, 7, 11 (mediana rywali 695–965 tys.) |

Wniosek: rywale są realnym przeciwnikiem; kto nie inwestuje, przegrywa. **Przejmowanie z premią opłaca się dziś mniej
niż rozproszony portfel** (premia i bezczynna gotówka między zakupami, a kontrola daje mało). Automaty nie wybierają
momentu, nie zmieniają polityki dywidend i nie sprzedają, więc nie mówią, ile osiągnie dobry gracz.

## Kryteria i to, czego nie osiągnięto

| Obszar | Stan |
|---|---|
| 48 spółek, 12 sektorów, rywale, wydajność < 500 ms | spełnione |
| Popyt z dochodów | poprawiony; w głębokiej recesji gospodarstwa mocno uszczuplają oszczędności (D-27) |
| Wzrost warunkowy | **nierozwiązane**: moce rosną o 0–3% w 3 lata, popyt częściej poniżej startu niż powyżej (D-26) |
| Opłacalność rozbudowy i kontroli | **nierozwiązane** (D-24, D-25) |
| Zachowania rywali | na starcie wielu celuje w te same małe spółki; pierwsze przejęcia dopiero po miesiącach (D-28) |
| Krajowe zamówienia inwestycyjne | nie wdrożone; prototyp i uzasadnienie w `ECONOMY_MODEL.md` → ECO-13 |
| Symulacja 520 tygodni dużego świata | nie wykonana (czas); najdłuższa próba 156 tygodni |
| Monopol i danina w dużym świecie | nie badane osobno |
| Ocena przyjemności z gry | wymaga playtestu właściciela; tylko Chromium |

## Poza zakresem

Zakładanie spółek, IPO, emisje, kredyty, bankructwa, fuzje, regiony, multiplayer.

## Następny krok

WORLD-02 (nowe spółki, rynek pierwotny, ewolucja świata) — po decyzji właściciela. Wcześniej warto rozważyć D-24/D-26:
dziś to one najbardziej ograniczają sens budowania imperium.
