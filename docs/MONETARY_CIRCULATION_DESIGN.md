# Obieg pieniądza (ECO-13B, balans `eco13b`)

Kod: `engine/institutions.ts`, `engine/households.ts`, parametry `engine/config/savings.ts`, konfiguracja
`engine/config/eco13b.ts`. Wyniki i ograniczenia: `ECO_13B_REPORT.md`.

Zasada: **każdy przelew ma płatnika, odbiorcę i świadczenie** (towar, praca, usługa, udział, prawo majątkowe).
Suma pieniędzy w symulacji jest stała; nie zmieniono definicji tego niezmiennika.

## 1. Audyt obiegu w `world02`

Średnie tygodniowe z pierwszego roku (2 światy), tys. $. Grupy: gospodarstwa, spółki, inwestorzy, animator
(dawny Fundusz rynku), zagranica, depozyt ofert, sektor publiczny i dwie instytucje finansowe (nieaktywne).

| Przepływ | Skąd → dokąd | Tys. $ / tydz. | Świadczenie | Czy wraca do obiegu |
|---|---|---|---|---|
| Surowce i półprodukty | spółki → spółki | 1241 | towar | tak, od razu |
| Eksport | zagranica → spółki | 1081 | towar | tak (płace, koszty, dywidendy) |
| Zakupy ludności | gospodarstwa → spółki | 813 | towar | tak |
| Wynagrodzenia | spółki → gospodarstwa | 811 | praca | tak |
| Dywidendy | spółki → animator | 391 | własność | tylko przez sztuczny transfer |
| Nadwyżka funduszu | animator → zagranica | 391 | **brak** | tak, jako eksport |
| Koszty stałe | spółki → zagranica | 316 | zakładane usługi zagraniczne | przez eksport |
| Zakup udziałów | inwestorzy → animator | 222 | udziały | przez transfer nadwyżki |
| Konserwacja | spółki → zagranica | 214 | części i usługi | przez eksport |
| Sprzedaż udziałów | animator → inwestorzy | 108 | udziały | tak |
| Inwestycje krajowe / sprzęt | spółki → spółki / zagranica | 106 / 37 | dostawy i sprzęt | tak |
| Dywidendy | spółki → inwestorzy | 75 | własność | dopiero gdy inwestor coś kupi |
| Pakiety między inwestorami | inwestorzy → inwestorzy | 35 | udziały | tak, w obrębie grupy |
| Rundy, emisje, wezwania | przez depozyt | ok. 10 | udziały / prawa | tak |
| Naprawy, magazyn, zaległości | spółki → zagranica | 8 | usługi | przez eksport |
| Import towarów | spółki → zagranica | 11 | towar | przez eksport |
| Daniny gospodarstw i spółek | → zagranica | 0 w próbach | **brak** | — |
| Danina inwestorów (5% ponad 1 mln $) | inwestorzy → zagranica | rośnie po 3–4 latach | **brak** | przez eksport |

Kto gromadzi gotówkę: **animator** (próg 14 mln $ osiągany w pół roku), **inwestorzy** (od 3.–4. roku, ok. 20–25 mln $
mimo daniny). Kto traci płynność: **zagranica** (50 → ok. 22 mln $ w 10 lat), a w długim okresie część spółek
(18 z zaległościami w jednym z dwóch światów po 10 latach).

Wniosek z audytu: zagranica płaci za eksport ok. 1,1 mln $ tygodniowo, a z tytułu rzeczywistych zakupów odbiera ok.
0,6 mln $. Różnicę (ok. 0,5 mln $) domykał transfer nadwyżki funduszu — przelew bez świadczenia, który w praktyce
udawał własność zagraniczną i finansował eksport.

## 2. Nowy układ

```
spółki ──płace, usługi krajowe──► gospodarstwa ──zakupy──► spółki
  │                                   ▲      └──zakupy za granicą──► zagranica
  │                                   │ wypłaty dochodu (i zwrot kapitału)
  ├──dywidendy──► fundusz oszczędnościowy ◄──zyski──  animator rynku
  ├──dywidendy──► właściciele zagraniczni = zagranica
  ├──dywidendy──► inwestorzy ──zakup udziałów, zakładanie spółek──► fundusze / spółki
  └──koszty zagraniczne──► zagranica ──eksport (z zarobków i części rezerw)──► spółki
```

### Własność i gotówka na starcie

Ze 100 udziałów dawnego funduszu w każdej spółce: **animator 30, fundusz oszczędnościowy 50, właściciele zagraniczni
20**. Z 8 mln $ funduszu: 5 mln $ animator, 3 mln $ fundusz oszczędnościowy. Nic nie powstaje przy podziale.
Kontrola nie jest dostępna z jednego pakietu; przejmuje się ją **wezwaniem** do wszystkich (instytucje odpowiadają
według publicznej premii), pakietami od animatora i funduszu oraz zakupami na aukcji.

### Animator rynku

Kwotuje jak dawny fundusz, tylko z posiadanych udziałów i wolnej gotówki; bierze udział w emisjach poniżej wyceny.
Kapitał ponad 4 mln $ oddaje właścicielom (25% nadwyżki co 4 tygodnie) w proporcji ich pakietów startowych: funduszowi
oszczędnościowemu i zagranicy. Część pochodząca ze zrealizowanego dochodu to `distribution`, reszta zwrot kapitału
(`redemption`).

### Fundusz oszczędnościowy gospodarstw

- Dostaje dywidendy proporcjonalnie do udziałów.
- **Dochód** = dywidendy + wypłaty zysku animatora + zysk ze sprzedaży wobec średniego kosztu (strata pomniejsza
  przyszły dochód). Wzrost wyceny nie jest dochodem.
- Co 4 tygodnie wypłaca gospodarstwom 75% dochodu, nie schodząc poniżej rezerwy 500 tys. $; resztę reinwestuje.
- Gotówkę ponad 3 mln $ (pochodzącą ze sprzedaży udziałów) zwraca jako kapitał: 10% nadwyżki co 4 tygodnie. To
  zmienia oszczędności ludności, ale nie jest liczone jako ich dochód.
- Na giełdzie: oferta sprzedaży po wycenie +10% (4 udziały tygodniowo, nigdy poniżej 20) oraz zlecenia kupna po
  wycenie dla 12 najrentowniejszych spółek, do 70 udziałów. Nigdy nie sprawuje kontroli.
- W wezwaniu i przy pakiecie żąda premii animatora +2 pkt.
- Nie ma gwarantowanej stopy zwrotu, jednostek uczestnictwa ani systemu emerytalnego.

### Właściciele zagraniczni

Konto zagranicy trzyma udziały, bierze dywidendy i sprzedaje tylko w wezwaniu (premia jak fundusz). Nie handluje na
giełdzie i nie kupuje udziałów.

### Gospodarstwa

- Dochód z pracy = płace + płace za usługi (wygładzony); dochód kapitałowy = wypłaty funduszu (wygładzony).
- Plan wydatków = 0,98 × praca + 0,8 × kapitał + 2,5% oszczędności ponad cztery tygodnie dochodu.
- Popyt krajowy to mnożnik wobec skalibrowanego budżetu startowego (granice 0,70–1,30). Z wydatków ponad ten budżet
  połowa (więcej przy drogim koszyku: × indeks cen²) idzie na **zakupy za granicą**, podobnie jak wszystko, czego
  popyt krajowy nie obejmie z powodu górnej granicy. Zakupy za granicą kosztują 115% ceny bazowej i liczą się do
  realnej konsumpcji po tej cenie.
- Więcej automatyzacji to nadal niższe płace; konsumpcja nie ma gwarancji wzrostu.
- Lokowania nowych oszczędności w funduszu nie wprowadzono.

### Koszty spółek: co jest krajowe

Po 50% kosztów stałych, konserwacji, magazynowania i napraw to **usługi kupowane w kraju** (obsługa, administracja,
ekipy serwisowe) — płatność dla gospodarstw z tytułem `services`. Reszta (licencje, części, ubezpieczenia) pozostaje
zagraniczna. Rachunek spółki się nie zmienia; zmienia się tylko odbiorca.

### Zagranica

Zarobek zagranicy tutaj (towary, usługi, dywidendy) jest wygładzany. Budżet eksportu = zarobek + 1,5% rezerw ponad
20 tygodni zarobku; mnożnik zamówień wobec eksportu startowego w granicach 0,5–1,3, dalej ograniczony gotówką.
Pieniądze ze sprzedaży udziałów zasilają rezerwy, nie są zarobkiem. Salda nikt nie ustawia.

### Danina, która została

Z czterech automatycznych potrąceń `eco13b` zachowuje jedno: **5% tygodniowo od gotówki inwestora (gracza i rywali)
ponad 1 mln $**, płatne zagranicy jak dotąd i liczone jako jej zarobek (wraca jako zamówienia eksportowe). Usunięte:
transfer nadwyżek funduszu, transfer nadwyżek gospodarstw, danina spółek. Powód i pomiar: `ECO_13B_REPORT.md`
(„Blocker”). To nadal opłata za bezczynność — dług projektowy do zastąpienia (D-37). Interfejs w nowej karierze
pokazuje tylko tę jedną pozycję; starsze kariery pokazują zasady, na których grają.

## 3. Równe prawa (parity)

W nowych karierach żadna reguła silnika nie zależy od tego, czy właścicielem jest gracz: zarząd pomaga każdemu w
niezabranych obszarach; kolejność rozliczania konkurujących wezwań, odpowiedzi, zapisów i rund losuje seed.
Szczegóły: `AI_PARITY_AUDIT.md`.

## 4. Punkt integracji dla FIN-01

- `engine/balanceSheet.ts`: gotówka wolna, zarezerwowana, aktywa finansowe i rzeczowe, **należności**, **zobowiązania**,
  kapitał własny. Dziś należności zawsze wynoszą zero.
- Kredyt = należność kredytodawcy i zobowiązanie kredytobiorcy; wypłaty i spłaty jako przelewy w księdze, rozliczane w
  `turn.ts` przed dywidendami; kapitał własny spółki w `companies.bookEquity` musi odjąć zobowiązanie.
- Instytucje `unionBank` i `sterlingCapital` mają gotówkę i czekają nieaktywne.
- Nie ma kredytów, depozytów ani kreacji pieniądza. Gdyby bank miał tworzyć pieniądz, trzeba osobną decyzją zmienić
  niezmiennik sumy pieniędzy (dziś: suma stała).

## 5. Czego mechanizm nie rozwiązuje

Jedyne drogi powrotu gotówki inwestorów to zakup udziałów od instytucji, emisje i zakładanie spółek. Gdy rywale
wykupią większość udziałów, a nowych spółek jest najwyżej 24, dywidendy zostają na ich kontach — dlatego została
danina inwestorów. Naturalne ujście (depozyty pożyczane dalej) wymaga bankowości z FIN-01.

## 6. FIN-01 (`fin01`)

Dodane drogi powrotu bezczynnej gotówki: lokaty (inwestor → bank) i kredyty (bank lub inwestor → spółka lub inwestor).
Tylko kredyt dla spółki lub budowy finansuje popyt produkcyjny (zamówienia ECO-13A); kredyt na zakup istniejących
udziałów przekłada gotówkę między inwestorami i instytucjami. Pomiar: `FIN_01_REPORT.md`.

## Kontrakty (FIN-05)

Przedpłaty i roszczenia przesuwają pieniądze między spółkami, nie tworzą ich i nie wyprowadzają od inwestorów.
Pomiar bez daniny (`FIN_05_REPORT.md`): załamanie jak wcześniej.

## FIN-07

Sprzedaż długu między inwestorami nie dokłada pieniędzy gospodarce; faktoring przenosi gotówkę do spółki wcześniej,
ale ten sam odbiorca płaci ją później nabywcy. Pomiary i wniosek o daninie: `FIN_07_REPORT.md`.
