# Znane problemy

## Wysoki priorytet

| # | Problem | Źródło | Zadanie |
|---|---|---|---|
| KI-01 | Rywale grają głównie giełdą, rzadko budują gospodarkę; analizują cały rynek, a gracz klika wszystko ręcznie — „nigdy z nimi nie wygram”. Brak celów długoterminowych, poziomów trudności, delegowania i rankingów gospodarczych | `PLAYTEST_002.md`, `RIVAL_DIAGNOSTICS.md` | AI-01A |
| KI-02 | Wyceny startowe zaniżone (wynik operacyjny 1,8–1,9× szacunku), dywidendy przewyższają koszt kredytu — udziały są zbyt atrakcyjne wobec wszystkiego innego (D-39) | `FIN_05_REPORT.md` | **obowiązkowy kompleksowy balans CORE** |
| KI-03 | Danina od gotówki inwestorów nadal potrzebna (D-37) | `FIN_01_REPORT.md`, `FIN_07_REPORT.md` | reforma obiegu pieniądza |

## Pozostałe

- Kontrakty (D-40) i rynek wierzytelności mają mały wolumen wobec rynku udziałów.
- Bardzo mało naturalnych niewykonań: rynek zagrożonych długów jest w zwykłej karierze prawie pusty.
- Brak bankructw, umorzeń i likwidacji (FIN-13); limit 24 nowych spółek (D-35).
- Wagi scenariuszy wyceny wierzytelności nie są skalibrowane.
- Oferty i kontroferty są technicznie we wspólnym widoku (interfejs i komputer czytają tylko własne).
- Wydajność powyżej 75 spółek (D-36); testy tylko w Chromium.
- Nikt nie ocenił jeszcze przyjemności z gry po FIN-07.
