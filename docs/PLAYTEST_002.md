# Playtest 002 — właściciel projektu

Zapisano: 2026-12-01, w trakcie FIN-07. **Priorytet: wysoki** (problem grywalności).

## Co zgłosił gracz

> „Przeciwnicy w ogóle nie zajmują się gospodarką i budowaniem firm, a tylko handlem i zarabianiem. Mają lepsze
> możliwości analityczne, więc nigdy z nimi nie wygram.”

Dotychczasowy audyt równości uprawnień (`AI_PARITY_AUDIT.md`) **nie rozwiązuje tego problemu**: równe zasady nie
dają równej gry, gdy komputer co tydzień przegląda wszystko, a człowiek klika każdą czynność osobno.

## Problemy do rozwiązania (KI-01 w `KNOWN_ISSUES.md`)

1. Rywale mimo różnych osobowości zbyt często zachowują się jak inwestorzy giełdowi.
2. Handel udziałami dominuje nad budowaniem przedsiębiorstw.
3. Rywale automatycznie analizują cały rynek; gracz wykonuje wiele czynności ręcznie.
4. Rywale nie mają długoterminowych celów gospodarczych.
5. Brak poziomów trudności.
6. Ranking majątku netto nie pokazuje wszystkich form potęgi gospodarczej.
7. Gracz nie ma narzędzi delegowania rutynowego zarządzania portfelem.

## Postanowienie

Po FIN-07 osobne zadanie **AI-01A — Strategic Rivals**, przed dalszą rozbudową mechanik. W FIN-07 nie
implementowane. Diagnostyka obecnych rywali: `RIVAL_DIAGNOSTICS.md`; kierunek: `AI_01A_DIRECTION.md`.
