# Świat gry (WORLD-01, 0.1.5)

> **WORLD-02 (0.1.8, `world02`)**: lista spółek rośnie w trakcie kariery. `WorldDefinition` opisuje tylko start;
> `GameState.companies` i `ventures` to rejestr kariery, a `balanceOf(stan)` składa z nich świat. Zakładanie:
> `COMPANY_FOUNDATION_DESIGN.md`; udziały i emisje: `PRIMARY_MARKET_DESIGN.md`.

## Definicja świata i stan

`WorldDefinition` (`engine/config/worldTypes.ts`) to niezmienny opis: identyfikator, wersja, sektory, spółki (moce i
odchylenia od parametrów sektora, majątek, stan, gotówka), inwestorzy. **Parametry gospodarcze** tego świata — ceny,
płace, receptury, popyt, import i eksport, zdarzenia, rynek kapitałowy, salda kont systemowych i inwestorów — należą
do konfiguracji balansu, która wskazuje świat polem `worldId`. **Stan dynamiczny** (konta, udziały, spółki, ceny,
historia) trzyma `GameState`; identyfikuje świat przez `balanceVersion`.

| Świat | Spółki / sektory / inwestorzy | Balanse |
|---|---|---|
| `classic-12` | 12 / 6 / 4 | `0.1.0`, `bal01`, `dom01`, `mkt01`, `corp01` |
| `expanded-48` | 48 / 12 / 16 | `world01` |

Balans bez `worldId` oznacza świat klasyczny, więc stare konfiguracje i zapisy nie zmieniły się ani o bit
(testy zgodności 0.1.0–0.1.4).

## Dynamiczny graf produkcji

`engine/world/graph.ts`: kolejność produkcji to sortowanie topologiczne receptur. `validateWorld` sprawdza m.in.
unikalność identyfikatorów, brakujące sektory i dostawców, spółki bez sektora, dodatnie parametry i **cykle** — błąd
jest zdaniem po polsku, a gra na wadliwym świecie nie startuje. W jednym tygodniu nie ma cykli produkcyjnych; nic nie
powstaje bez wsadu i płatności.

## Popyt gospodarstw

Gospodarstwa mają dochód (płace, wygładzone) i oszczędności. Tygodniowy budżet = 98% dochodu + 2,5% oszczędności
powyżej poduszki czterech tygodni. Relacja budżetu do normalnego (ograniczona do 0,75–1,30) skaluje zamówienia:
energia i żywność słabo (elastyczność 0,2–0,25), auta i elektronika mocno (1,3–1,5), a suma zamówień podąża za
budżetem. Zakupy są płacone z konta gospodarstw; **nikt nie dostaje pieniędzy znikąd**. Automatyzacja zmniejsza płace,
a przez to popyt. Dobra trwałe mają większe tygodniowe wahania.

Znane ograniczenie: dolne ograniczenie 0,75 oznacza, że w głębokiej recesji gospodarstwa przez pewien czas wydają
więcej, niż wynika z dochodu, i uszczuplają oszczędności (w próbie z 4,2 mln $ do ok. 0,5 mln $, potem odbudowa).

## Wzrost popytu

Popyt eksportowy ma powolny trend zależny od koniunktury (dryf, powrót do średniej, losowość; 0,85–1,30). Rozbudowa
mocy **nie tworzy popytu**. Rynek zewnętrzny płaci z własnego, ograniczonego konta.

## Rywale i kapitał startowy

Gracz i **15 rywali**, każdy z 250 000 $. Wybór zmierzony (`scripts/lab/rivals.ts`, 40 tygodni, 2 światy):

| Rywale | Kapitał | Przejęte przez rywali | Udziały w funduszu | Transakcje / tydz. |
|---|---|---|---|---|
| 8 | 250 tys. | 3 | 82% | 12 |
| 12 | 250 tys. | 2,5 | 78% | 17 |
| 15 | 250 tys. | 3,5 | 73% | 21 |
| 16 | 250 tys. | 5,5 | 72% | 21 |
| 15 | 150 tys. | 0 | 81% | 19 |
| 15 | 400 tys. | 7 | 64% | 24 |

- 16 uczestników na 48 spółek to 3 spółki na uczestnika: jest o co walczyć, a 3/4 udziałów nadal można kupić.
- 150 tys. $ blokuje przejęcia (żadnego w 40 tygodni, 12 z 48 spółek w zasięgu na starcie).
- 400 tys. $ oddaje na starcie 28–36 spółek w zasięgu i skraca etap budowania.
- 250 tys. $: 20 z 48 spółek da się przejąć na starcie, 15 z zachowaniem 30% rezerwy; największe wymagają ponad
  miliona. Kapitalizacja świata ok. 29 mln $, inwestorzy razem mają 4 mln $ (ok. 14%).

Próby są małe; liczby mówią o kierunku, nie o dokładnych wartościach.

## Dodanie świata

1. Opisać `WorldDefinition` i zarejestrować `registerWorld`. 2. Utworzyć balans przez `deriveBalance` z `worldId`,
sektorami, popytem i zdarzeniami; zarejestrować w `versions.ts`. 3. Dodać scenariusz z listą inwestorów i
osobowości w `ai/personalities.ts`. 4. Uruchomić `validateWorld`, `scripts/lab/world.ts` i `perf.ts`.

Stan trzyma spółki w słownikach po identyfikatorze, a losowania mają klucze po identyfikatorze, więc pojawianie i
znikanie spółek (WORLD-02) nie przesunie losów pozostałych. Do zrobienia wtedy: lista spółek jako część stanu.
