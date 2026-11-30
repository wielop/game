# Roadmapa

Źródła: `CODEX_SPEC.md`, prompt główny, `PLAYTEST_001.md`, `BALANCE_01.md`.
Gra jest **karierą bez limitu czasu** (decyzja właściciela, 2026-11-29). Każdy etap kończy się oceną właściciela.

## Zrobione

- **M0** silnik, **M1** pierwszy grywalny scenariusz (0.1.0).
- **BAL-01** (0.1.1): wersjonowany balans, konserwacja, laboratorium, kariera bez limitu ze stabilną gospodarką.
- **FIN-05** (0.2.1): kontrakty dostaw — negocjacje, ceny stałe i indeksowane, przedpłaty, rezerwacje, kontrakty
  inwestycyjne, kary. `CONTRACT_SYSTEM_DESIGN.md`, `CONTRACT_SETTLEMENT_DESIGN.md`, `FIN_05_REPORT.md`.
- **FIN-01** (0.2.0): banki, lokaty, kredyty spółek i inwestorów, pożyczki prywatne, zastawy, perspektywy; danina
  została. `FINANCIAL_SYSTEM_DESIGN.md`, `CREDIT_AND_COLLATERAL_DESIGN.md`, `FIN_01_REPORT.md`.
- **ECO-13B** (0.1.9): animator i fundusz oszczędnościowy, dochody kapitałowe, jawny obieg z zagranicą, równe prawa
  rywali; danina inwestorów została. `MONETARY_CIRCULATION_DESIGN.md`, `ECO_13B_REPORT.md`, `AI_PARITY_AUDIT.md`.
- **WORLD-02** (0.1.8): zakładanie spółek, zmienna liczba udziałów, emisje, debiuty, wezwania, domyślny zarząd.
  `COMPANY_FOUNDATION_DESIGN.md`, `PRIMARY_MARKET_DESIGN.md`, `WORLD_02_REPORT.md`.
- **CORP-02** (0.1.7): własne ceny, wybór dostawców, udziały w rynku, ekran Konkurencja.
  `PRODUCT_MARKET_DESIGN.md`, `CORP_02_REPORT.md`.
- **ECO-13A** (0.1.6): zamówienia inwestycyjne, portfele zamówień, ekran Gospodarka.
  `INVESTMENT_DEMAND_DESIGN.md`, `ECO_13A_REPORT.md`.
- **WORLD-01** (0.1.5): 48 spółek, 12 sektorów, 15 rywali, popyt z dochodów, zapisy w IndexedDB.
  `WORLD_DESIGN.md`, `SECTOR_MODEL.md`, `WORLD_01_REPORT.md`, `PERFORMANCE_REPORT.md`.
- **CORP-01** (0.1.4): inwestycje, magazyny, import rudy, zarządy, „Moje imperium”.
  `CORPORATE_MANAGEMENT.md`, `CORP_01_REPORT.md`.
- **MKT-01** (0.1.3): handel między inwestorami, aukcja z limitami, oferty pakietowe, nowa wycena, ranking po
  majątku netto. `MARKET_DESIGN.md`, `MKT_01_REPORT.md`.
- **DOM-01** (0.1.2): żywa gospodarka — koniunktura, dynamiczne awarie i naprawy, zdarzenia popytowe i sektorowe,
  skalibrowane sygnały, reguła uprawnień zarządu. Szczegóły: `DOMINO_SYSTEM.md`, `DOM_01_REPORT.md`.

## Następne — kolejność wynika z tego, co dziś psuje karierę

| # | Zadanie | Cel | Co rozwiązuje |
|---|---|---|---|
| 1 | **FIN-07** (kolejność wg właściciela) | handel wierzytelnościami, faktoring, inwestowanie w zadłużone spółki | należności z FIN-01 i FIN-05 mają stałe identyfikatory |
| 2 | **M2** reszta finansów (FIN-13) | upadłość, restrukturyzacja i aukcje | realne bankructwo (zastąpi ochronę gotówki obrotowej). Warunek: rentowność niższa niż koszt kredytu (D-39) |
| 3 | **TIME-01** | czas gry | odłożone przez właściciela |

Danina od gotówki inwestorów to nadal dług projektowy (właściciel jej nie akceptuje jako docelowej): ECO-13B
pokazało, że potrzebne jest ujście oszczędności, a FIN-01, że same lokaty i kredyty nim nie są (D-37).

## Dalej (M3)

Scenariusze proceduralne, negocjacje, restrukturyzacje, dodatkowe instrumenty.
Dla długiej kariery: przewijanie tygodni do następnego istotnego zdarzenia, cele pośrednie i kamienie milowe,
archiwum historii.
