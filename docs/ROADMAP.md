# Roadmapa

Źródła: `CODEX_SPEC.md`, prompt główny, `PLAYTEST_001.md`, `BALANCE_01.md`.
Gra jest **karierą bez limitu czasu** (decyzja właściciela, 2026-11-29). Każdy etap kończy się oceną właściciela.

## Zrobione

- **M0** silnik, **M1** pierwszy grywalny scenariusz (0.1.0).
- **BAL-01** (0.1.1): wersjonowany balans, konserwacja, laboratorium, kariera bez limitu ze stabilną gospodarką.
- **CORP-01** (0.1.4): inwestycje, magazyny, import rudy, zarządy, „Moje imperium”.
  `CORPORATE_MANAGEMENT.md`, `CORP_01_REPORT.md`.
- **MKT-01** (0.1.3): handel między inwestorami, aukcja z limitami, oferty pakietowe, nowa wycena, ranking po
  majątku netto. `MARKET_DESIGN.md`, `MKT_01_REPORT.md`.
- **DOM-01** (0.1.2): żywa gospodarka — koniunktura, dynamiczne awarie i naprawy, zdarzenia popytowe i sektorowe,
  skalibrowane sygnały, reguła uprawnień zarządu. Szczegóły: `DOMINO_SYSTEM.md`, `DOM_01_REPORT.md`.

## Następne — kolejność wynika z tego, co dziś psuje karierę

| # | Zadanie | Cel | Co rozwiązuje |
|---|---|---|---|
| 1 | **WORLD-01** większy świat | ok. 40–50 spółek, 12 sektorów, 8 rywali; silnik na 200+ spółek (`WORLD_EXPANSION_PLAN.md`) | świat za mały (uwaga właściciela) |
| 2 | **M2** finanse | kredyty, kontrakty dostaw, wierzytelności, upadłość i aukcje | THE CONTRACT; realne bankructwo (zastąpi ochronę gotówki obrotowej). Warunek: rentowność niższa niż koszt kredytu |

Danina od gotówki to dług projektowy (właściciel jej nie akceptuje jako docelowej): zastąpić naturalnym obiegiem
kapitału (ECO-13) przed ostatecznym balansem finansowania.

## Dalej (M3)

Pięciu rywali, scenariusze proceduralne, negocjacje, restrukturyzacje, dodatkowe instrumenty.
Dla długiej kariery: przewijanie tygodni do następnego istotnego zdarzenia, cele pośrednie i kamienie milowe,
archiwum historii (IndexedDB).
