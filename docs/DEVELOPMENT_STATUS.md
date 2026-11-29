# Stan prac — 2026-11-29, wersja 0.1.1

**M0, M1 i BAL-01 gotowe. Gra jest karierą bez limitu czasu.** DOM-01, MKT-01, CAP-01, M2 i M3 nierozpoczęte.

## Zmiany w 0.1.1

- Wersjonowany balans: nowe kariery na `bal01`, stare zapisy dalej na `0.1.0` (migracja zapisu, przebieg co do centa).
- Konserwacja i stan techniczny; wybór poziomu przez właściciela; autonomiczne zarządy.
- Kariera: bez ostatniego tygodnia, obieg pieniądza, roczne okno historii, „Bilans” w każdej chwili.
- „Skąd wzięła się zmiana majątku” w Finansach i Bilansie.
- Laboratorium balansu (`scripts/lab/`).
- Tryby o stałej długości usunięte z gry (zostają w silniku dla testów referencyjnych).

## Kryteria akceptacji pierwszej wersji

| # | Kryterium | Stan |
|---|---|---|
| 1 | Nowa gra | ✅ nowa kariera |
| 2–5 | Analiza spółek, handel, rywale, reakcje łańcuchowe | ✅ (reakcje tylko podczas jednego kryzysu) |
| 6 | Przejęcie kontroli | ✅ działa; opłaca się dopiero w dłuższym horyzoncie |
| 7 | Kontrakty i finansowanie | ❌ M2 |
| 8 | Decyzje z ryzykiem | ⚠️ termin, koncentracja, płynność, konserwacja |
| 9 | Realne straty lub bankructwo | ⚠️ straty możliwe; bankructwo w M2 |
| 10 | Koniec partii i wynik | ➖ zastąpione: kariera bez końca, bilans na żądanie |
| 11 | Kolejna partia | ✅ |
| 12 | Zapis i wznowienie | ✅ |

## Wyniki testów

| Zestaw | Wynik |
|---|---|
| `npm run typecheck` | bez błędów |
| Jednostkowe | 85 / 85 |
| Integracyjne | 89 / 89 |
| Przeglądarka (Playwright, Chromium) | 7 / 7 |
| `npm run sim:m0` vs `stress_test_results.csv` | odchylenie maks. 0,00005 |
| Zgodność z `v0.1.0` | 5 przebiegów i stary zapis identyczne (księga, ceny, kursy, decyzje) |
| Kariera 1560 tygodni | stabilna; zapis 1,6 MB; tura 35–44 ms |
| Walidacja balansu | 3000 gier na osobnych seedach |

Testy istniejące przed BAL-01 zachowały oczekiwane liczby. Zmieniono w nich tylko wywołania (jawna konfiguracja
`0.1.0`) i dodano pole `maintenance` w poleceniach zarządu. Testy przeglądarkowe przepisano z partii
12-tygodniowej na karierę.

## Niezweryfikowane

- Nikt nie grał w 0.1.1: przyjemność, waga decyzji, nużenie klikaniem tygodni.
- Firefox i Safari. Czytnik ekranu.
- Kariery dłuższe niż 1560 tygodni; kariera z graczem aktywnie handlującym — do 400–520 tygodni.

## Znane problemy

Najważniejsze (pełna lista w `BALANCE_01.md`, sekcja 9):

1. Po kryzysie nic nowego się nie dzieje.
2. Po ok. 5 latach wszystkie udziały są wykupione i rynek stoi.
3. Strategia „gracz wydarzeń” nadal dominuje.
4. Przejęcie przegrywa z rozproszeniem; maksymalna dywidenda dominuje.
5. Zaniedbywanie konserwacji działa jak tani monopol.
6. Historia starsza niż rok nie jest dostępna; jeden slot zapisu.
7. Brak wdrożenia online.

## Następny krok

Playtest kariery 0.1.1, potem DOM-01 (`ROADMAP.md`). Nie zaczynać bez polecenia właściciela.
