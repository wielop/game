# DOM-01 — raport (0.1.2)

Seedy walidacyjne `val-*` (strojenie: `tune-*`). Powtórzenie: `bash scripts/lab/dom01-validation.sh`.
Opis systemu: `DOMINO_SYSTEM.md`. Brak błędów technicznych nie dowodzi, że gra jest ciekawa — nikt jej jeszcze nie ocenił.

## Zmiany wobec 0.1.1
Koniunktura, dynamiczne awarie z płatną naprawą, zdarzenia popytowe i sektorowe, skalibrowane sygnały,
reguła uprawnień zarządu, rywale reagujący na publiczne informacje, panel sytuacji, ryzyko i naprawy na karcie
spółki, mapa z ostrzeżeniami. Poprawiony błąd z 0.1.1: łączna sprzedaż kilku inwestorów ponad gotówkę
funduszu przerywała rozliczenie tygodnia (karierę nie dało się kontynuować).

## Gospodarka (BAL-01 → DOM-01)

| Miara | 156 tyg. (24 gry) | 520 tyg. (12 gier) |
|---|---|---|
| zdarzeń / rok (w tym awarii) | 0 → 5,9 (3,0) | 0 → 5,9 (3,0) |
| kryzysy systemowe / 10 lat | 0 → 0,8 | 0 → 1,7 |
| gry statyczne w ostatnim roku | 71% → 0% | 100% → 0% |
| zmienność produkcji | 3,7% → 9,2% | 2,6% → 11,2% |
| tygodnie z produkcją < 90% | 2% → 36% | 1% → 49% |
| tygodnie z niedoborem | 3% → 53% | 3% → 59% |
| przyczyny niedoborów: zdarzenia / limit właściciela | 36% / 64% (DOM-01) | 31% / 69% |
| śr. tyg. zmiana kursów | 1,3% → 3,4% | 1,0% → 3,6% |
| trwałe załamanie | 0% → 4% (1 z 24) | 0% → 0% |
| odbudowa po ciężkim zdarzeniu, mediana / p90 | — → 8 / 24 tyg. (3 z 13 nieodbudowane) | 16 / 45 |
| tygodnie bez transakcji | 7% → 5% | 70% → 32% |
| spółki bez wolnych udziałów (z 12) | 8,9 → 6,3 | 12 → 10,1 |
| zapis / tura | 1,7 MB / ok. 80 ms | 1,6 MB / ok. 105 ms |

Długość zdarzeń: mediana 4, p90 25, maks. 32 tygodnie. Ok. 60% zdarzeń ma ostrzeżenie. Trafność sygnałów przy
520 tyg.: 15 / 35 / 53 / 72% wobec deklarowanych 20 / 35 / 55 / 75% (plotka lekko zawyżona).

### Warianty (156 tyg.)
| | spokojny | standard | burzliwy |
|---|---|---|---|
| zdarzeń / rok | 3,5 | 5,9 | 9,2 |
| produkcja < 90% | 33% | 36% | 47% |
| niedobory | 47% | 53% | 64% |

Wybrany **standard**: żadnych gier statycznych, mniej ciągłych problemów niż w burzliwym. To ocena z liczb,
do potwierdzenia przez gracza.

## Strategie (mediana zwrotu)

| Strategia | 12 tyg. (80) | 52 tyg. (40) | 156 tyg. (16) |
|---|---|---|---|
| gotówka | 0% | 0% | 0% |
| losowa | 15% | 54% | 267% |
| zdywersyfikowana | 20% | 104% | 658% |
| dywidendowa | 21% | 109% | 814% |
| monopolista | 12% | 111% | 746% |
| analityk z sygnałami | 24% | 165% | 1172% |
| analityk bez sygnałów | 23% | 157% | 1231% |
| ucieczka przed sygnałami | 18% | 95% | 701% |
| kupno po naprawie | 0% | 26% | 50% |
| kontrola: ten sam rytm, losowa spółka | 0% | −2% | −7% |

- Dominujący w BAL-01 „gracz wydarzeń” (302% w 52 tyg., 100% wygranych) nie ma już skryptu do ogrania.
- Teraz dominuje **analityk modelujący łańcuch dostaw** (65–94% wygranych od roku wzwyż).
- **Sygnały prawie nic mu nie dają** (z nimi i bez: różnica w granicach rozrzutu). Przewaga pochodzi z prognozy.
- Zwroty długoterminowe są ogromne (rywale ok. +900% w 3 lata) — jak w BAL-01; nierozwiązane.

## Konserwacja (156 tyg., 8 seedów, jedna spółka pod przymusem)
Standard wobec braku: Nord 225% / 96%, Terra 323% / −44%, Atlas 213% / −10%, Metro 213% / 27%.
Brak konserwacji był lepszy w 1 z 48 prób; awarie 6–9 zamiast ok. 1. Wyjątek: **obie kopalnie naraz** —
345% bez konserwacji wobec 175% (8/8), kosztem pozostałych spółek (128% wobec 239%). To siła monopolisty, nie
tanie zaniedbanie. „Wzmożona” nic nie daje zakładowi w stanie 100%.

## Giełda — problemy dla MKT-01
- Kupno po naprawie nadal działa (+26% / rok wobec −2% w kontroli): przewidywalne odbicie 4-tygodniowej średniej.
- Udziały nadal się wyczerpują (pierwsza spółka ok. 20. tygodnia), handel zamiera wolniej.

## Najważniejsze problemy
1. **Rywal Kane wykupuje obie kopalnie i ogranicza wydobycie**: to ok. 2/3 niedoborów w długiej karierze.
   Brakuje przeciwwagi (konkurencja, rozbudowa mocy).
2. **Bez daniny od gotówki gospodarka się zapada**: przy `levy: false` w 520 tyg. 12 z 12 gier z trwałym
   załamaniem (produkcja średnio 66%). Danina pozostaje długiem projektowym, nie można jej dziś wyłączyć.
3. Praca w ograniczonym zakresie z braku gotówki prawie nie występuje w samodzielnej gospodarce (0–0,04 / rok).
4. Dużo tygodni z niedoborami (ponad połowa) — możliwe zmęczenie gracza.
5. Ceny nie spadają poniżej bazy; słaby popyt widać tylko w produkcji i zyskach.

## Ograniczenia pomiarów
Skrócone na polecenie właściciela: 1560 tygodni tylko 2 gry, bez porównania „bez daniny”.

**1560 tygodni (2 gry):** 5,9 zdarzeń / rok, gry statyczne 0%, zapis 1,6 MB, ok. 100 ms na turę, **1 z 2 gier w
trwałym załamaniu** (produkcja średnio 86%), niedobory w 59% tygodni (73% z limitu właściciela), 11 z 12 spółek bez
wolnych udziałów, 64% tygodni bez transakcji. Bardzo długa kariera nie jest więc zdrowa.
Strategie graczy bez równoległego porównania wariantów dynamiki. Nie włączono produkcji na zapas.

## Otwarte decyzje
D-14 częstość zdarzeń (po grze właściciela) · D-15 czy ograniczyć AI w dławieniu produkcji / dodać przeciwwagę ·
D-16 czym zastąpić daninę (CAP-01) · D-17 czy sygnały mają dawać większą przewagę · D-13 MKT-01 pilne.
