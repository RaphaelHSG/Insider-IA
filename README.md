# Insider IA

Outil de recherche : les achats d'initiés en bourse (SEC Form 4, code P) sur les small caps US (300 M$ à 2 Md$),
notés chaque jour par une IA (Claude) et par une règle statistique simple, puis suivis à 5, 21 et 63 jours de bourse
contre le Russell 2000 (IWM). Le but est de mesurer, sur ~3 600 événements (12 à 24 mois), si l'IA classe mieux
les achats que la règle simple.

**Signaux de recherche uniquement. Aucun ordre n'est passé. Ce n'est pas un conseil financier.**

## Comment ça marche

1. `run.py` tourne chaque matin sur GitHub Actions (`.github/workflows/daily.yml`).
2. Univers : actions US de 300 M$ à 2 Md$ de capitalisation (screener Nasdaq), puis pour chacune les Form 4
   récents via Finnhub, qui republie les dépôts SEC (la SEC bloque les machines de GitHub). On garde les achats
   en bourse, code P (`insider/collect.py`).
3. Il fige le contexte connu le jour du dépôt : comportement du cours (Yahoo), dépôts récents dont S-1/S-3/424B
   (risque de dilution), news des 30 derniers jours, ratios financiers (`insider/enrich.py`).
5. Note simple fixée à l'avance + note IA avec thèse, signaux pour/contre (`insider/score.py`).
6. Mesure des performances nettes de frais et comparaison IA vs règle (`insider/outcomes.py`).
7. Les résultats sont écrits dans `data/` (complet) et `docs/data/` (pour l'app), puis l'app est publiée sur GitHub Pages.

## Réglages (Settings > Secrets and variables > Actions)

- Secret `ANTHROPIC_API_KEY` : clé API Claude (sans elle, seule la règle simple est calculée).
- Secret `FINNHUB_API_KEY` : clé gratuite finnhub.io (indispensable pour la collecte).
- Variable `MAX_AI_PER_RUN` (facultatif, 60 par défaut) : plafond de notations IA par jour, pour maîtriser le coût.

Lancement manuel : onglet Actions > « Collecte quotidienne » > Run workflow.
