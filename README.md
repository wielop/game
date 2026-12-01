# Capital Wars

Turowa gra ekonomiczno-strategiczna. Wersja 0.2.2: **rynek wierzytelności** — handel kredytami i fakturami,
odroczone płatności, faktoring i finansowanie ratunkowe. Od 0.2.1: **kontrakty dostaw** — negocjacje, ceny stałe i indeksowane, przedpłaty,
rezerwacje mocy, kontrakty inwestycyjne i kary. Od 0.2.0: **finanse** — dwa banki, lokaty, kredyty dla spółek i inwestorów,
pożyczki prywatne, zastawy na udziałach i ranking perspektyw. Od 0.1.9: **obieg kapitału** — animator rynku i fundusz oszczędnościowy
gospodarstw, dochody kapitałowe ludności, jawna wymiana z zagranicą. Od 0.1.8 **zakładanie spółek, emisje, debiuty giełdowe i wezwania**; **spółki konkurują cenami i dostawcami** o udział w rynku; inwestycje zamawiają dostawy u krajowych producentów. Duży świat — 48 spółek w 12 sektorach, 15 rywali AI i
250 000 $ na start, popyt zależny od płac, inwestycje, import, rynek kapitałowy i żywa gospodarka w karierze bez
limitu czasu. Starsze kariery grają dalej w świecie 12 spółek.

## Uruchomienie

Wymagany Node 22+.

```bash
npm install
npm run play      # potem otwórz http://localhost:4190
```

Gra zapisuje się automatycznie w przeglądarce. Menu → „Kontynuuj” wznawia rozgrywkę.

## Dokumentacja

- `docs/DEVELOPMENT_STATUS.md` — co działa, wyniki testów, znane braki
- `docs/DOMINO_SYSTEM.md` — zdarzenia, koniunktura, sygnały, parametry
- `docs/DOM_01_REPORT.md` — pomiary, problemy i otwarte decyzje po DOM-01
- `docs/MARKET_DESIGN.md`, `docs/MKT_01_REPORT.md` — rynek kapitałowy i wyniki
- `docs/CORPORATE_MANAGEMENT.md`, `docs/CORP_01_REPORT.md` — inwestycje, magazyny, import i wyniki
- `docs/DEBT_MARKET_DESIGN.md`, `docs/FACTORING_DESIGN.md`, `docs/FIN_07_REPORT.md` — wierzytelności i faktoring
- `docs/KNOWN_ISSUES.md`, `docs/PLAYTEST_002.md`, `docs/RIVAL_DIAGNOSTICS.md`, `docs/AI_01A_DIRECTION.md` — rywale
- `docs/CONTRACT_SYSTEM_DESIGN.md`, `docs/CONTRACT_SETTLEMENT_DESIGN.md`, `docs/FIN_05_REPORT.md` — kontrakty dostaw
- `docs/FINANCIAL_SYSTEM_DESIGN.md`, `docs/CREDIT_AND_COLLATERAL_DESIGN.md`, `docs/FIN_01_REPORT.md` — banki i kredyty
- `docs/MONETARY_CIRCULATION_DESIGN.md`, `docs/ECO_13B_REPORT.md`, `docs/AI_PARITY_AUDIT.md` — obieg pieniądza i audyt rywali
- `docs/COMPANY_FOUNDATION_DESIGN.md`, `docs/PRIMARY_MARKET_DESIGN.md`, `docs/WORLD_02_REPORT.md` — rosnący świat
- `docs/PRODUCT_MARKET_DESIGN.md`, `docs/CORP_02_REPORT.md` — konkurencja spółek
- `docs/INVESTMENT_DEMAND_DESIGN.md`, `docs/ORDER_BACKLOG_SYSTEM.md`, `docs/ECO_13A_REPORT.md` — popyt inwestycyjny
- `docs/WORLD_DESIGN.md`, `docs/SECTOR_MODEL.md` — duży świat, sektory i spółki
- `docs/WORLD_01_REPORT.md`, `docs/PERFORMANCE_REPORT.md` — raport i wydajność
- `docs/WORLD_EXPANSION_PLAN.md` — plan większego świata
- `docs/BALANCE_01.md` — korekta ekonomii: przyczyny, eksperymenty, wybrana konfiguracja
- `docs/PLAYTEST_001.md`, `docs/ROADMAP.md` — wnioski z gry i plan
- `docs/BALANCE_REPORT.md` — punkt odniesienia 0.1.0
- `docs/DECISION_LOG.md` — decyzje i pytania do właściciela
- `docs/GAME_DESIGN.md`, `ECONOMY_MODEL.md`, `ARCHITECTURE.md`, `AI_DESIGN.md`
- `AGENTS.md` — polecenia testowe i niezmienniki
