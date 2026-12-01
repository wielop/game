# AI-01A — Strategic Rivals: kierunek (nie zaimplementowane)

Propozycja przygotowana w FIN-07 na podstawie `PLAYTEST_002.md` i `RIVAL_DIAGNOSTICS.md`. Szczegółowy prompt dostarczy
właściciel. Zasady bez zmian: te same polecenia, `checkOrders` i `PublicView`; **żadnych ukrytych informacji, darmowych
pieniędzy ani uprzywilejowanych reguł**.

## Najpierw ekonomia (inaczej AI nie ma po co budować)

Dopóki udziały są systematycznie niedowartościowane na starcie, a dywidendy przewyższają koszt kredytu (KI-02),
rozsądny gracz i rozsądny komputer będą handlować udziałami. Nie wymuszać nierentownych inwestycji: najpierw zmierzyć
zwrot z budowy, rozbudowy i integracji wobec zwrotu z udziałów na tych samych seedach (D-34, D-39) i dopiero potem
zmieniać charaktery.

## Docelowy podział 15 rywali (propozycja przydziału)

| Rola | Liczba | Rywale | Na co idzie kapitał |
|---|---|---|---|
| Przemysłowcy i przedsiębiorcy | 8 | Hale, Raman, Reyes, Zieliński, Duval, Mercer, Kane, Lindqvist | budowa spółek, emisje własnych, rozbudowa, łańcuchy dostaw, strategiczne przejęcia, reinwestycja |
| Inwestorzy giełdowi | 3 | Wolfe, Cross, Voss | handel udziałami |
| Finansiści i rentierzy | 2 | Sterling, Brandt | lokaty, pożyczki, faktury, zdrowe długi |
| Przejęcia, restrukturyzacje, negocjacje | 2 | Crowe, Falk | długi zagrożone, ratunek, wezwania, oferty pakietowe |

Rola ma być **budżetem i planem**, nie wagą w ocenie jednej akcji: każdy rywal dostaje plan wieloletni (cel, np.
„łańcuch ruda → stal → budownictwo”), etapy z kamieniami milowymi i udział majątku, który może trafić na rynek wtórny
(np. przemysłowiec najwyżej 20% poza własną specjalizacją). Plan przeglądany co kwartał, z uzasadnieniem w „Rywalach”.
Zmiana planu tylko z powodu zdarzeń publicznych albo nierentowności.

## Cztery poziomy trudności

Różnią się **starannością i tempem decyzji**, nie zasadami:

| Poziom | Ile rynku analizuje rywal w tygodniu | Błąd prognozy | Opóźnienie reakcji | Planowanie |
|---|---|---|---|---|
| Łatwy | lista obserwowana (ok. 25%) i własne spółki | ×2 | 2 tygodnie | jeden cel naraz |
| Normalny | ok. 40% | ×1,3 | 1 tydzień | cel i etapy |
| Trudny | ok. 65% | ×1 | — | pełny plan |
| Ekspert | cały publiczny rynek (dzisiejszy stan jest bliski temu poziomowi) | ×0,8 | — | pełny plan i reakcja na plany rywali |

Poziom zapisany w karierze; kapitał startowy, ceny i uprawnienia identyczne na każdym.

## Narzędzia gracza (równe „analityce” komputera)

1. **Skaner okazji:** ta sama ocena, której używa komputer (perspektywy, `appraiseReceivable`, `valueTerms`,
   `assessCredit`), jako lista z filtrami i alertami.
2. **Polecenia stałe:** kup poniżej X% wyceny, sprzedaj powyżej, reinwestuj dywidendy, utrzymuj rezerwę, kupuj faktury
   o stopie ≥ Y i ryzyku ≤ Z, odnawiaj lokaty.
3. **Delegat portfela** z charakterem i limitami, z listą wykonanych decyzji i możliwością cofnięcia delegacji.
4. **Skrzynka decyzji:** w jednym miejscu to, co czeka na odpowiedź (kontrakty, pożyczki, wierzytelności, wezwania).
5. **Przewijanie tygodni** do następnej sprawy wymagającej decyzji.

## Rankingi gospodarcze (obok majątku netto)

Przychody i produkcja kontrolowanych spółek; zainstalowane moce i udział w branży; liczba założonych i działających
spółek; zatrudnienie (płace); kontrola łańcuchów dostaw; portfel finansowy (wierzytelności, pożyczki, odzyski);
dochód pasywny tygodniowy; stabilność (zmienność majątku, dług). Zwycięstwo specjalisty ma być widoczne.

## Kryteria do zaproponowania w prompcie

Przemysłowiec po 5 latach: większość kapitału w spółkach, które kontroluje lub założył; mierzalny wzrost mocy;
udział handlu wtórnego poniżej progu; gracz na poziomie normalnym wygrywa co najmniej jedną z kilku strategii na
większości seedów.
