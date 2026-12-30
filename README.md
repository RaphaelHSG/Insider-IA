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
6. Mesure des performances nettes de frais et comparaison IA vs règle (`insider/outcomes.py`). Entrée : première
   ouverture de Wall Street au moins 30 minutes après la notation, donc un prix vraiment accessible. Sortie : clôture du
   5e, 21e ou 63e jour de bourse, lue une fois la séance finie (`insider/sessions.py`, protocole v1.2 du 24/12/2026).
   Les résultats de la v1.1 restent dans `docs/data/research_v1.1.json` et dans le champ `outcome_v1_1` des achats.
7. Les résultats sont écrits dans `data/` (complet) et `docs/data/` (pour l'app), puis l'app est publiée sur GitHub Pages.

## Réglages (Settings > Secrets and variables > Actions)

- Secret `ANTHROPIC_API_KEY` : clé API Claude (sans elle, seule la règle simple est calculée).
- Secret `FINNHUB_API_KEY` : clé gratuite finnhub.io (indispensable pour la collecte).
- Variable `MAX_AI_PER_RUN` (facultatif, 60 par défaut) : plafond de notations IA par jour, pour maîtriser le coût.

Lancement manuel : onglet Actions > « Collecte quotidienne » > Run workflow.

## Agent 4 : « dette d'hypothèses » (mode shadow, recherche)

Un 6e agent note chaque nouvel achat **à côté** des agents actuels. Il ne change ni les alertes (qui restent sur
Agent 2 ≥ 65), ni le filtre, ni les trades, et ne passe aucun ordre. Il sert à mesurer la calibration et à collecter
des données propres pour un article.

Méthode (`insider/dette.py`, version `dette-v1.1`) : au lieu de demander une probabilité, Claude écrit 3 récits « le
trade a GAGNÉ » et 3 récits « le trade a PERDU » (consigne identique à un mot près, 120 mots max). Un vérificateur
séparé (Sonnet 5.5 par défaut), qui ne sait pas quel récit il lit (mots d'issue neutralisés, ordre mélangé), découpe
chaque récit en affirmations F (dans le dossier) ou H (inventées, invraisemblance 1 à 3). Dette d'un récit = somme des
invraisemblances de ses H. `logit P(gain) = b0 + b1 × (dette_perte − dette_gain)`. Score Meridian = 100 × P(gain).
Un appel séparé donne la probabilité verbalisée classique `p_verbal`, référence de l'article, jamais mélangée au score.

- Règle de succès : `net21 > 0` (l'action bat IWM sur 21 séances, frais de 0,6 % déduits), comme le protocole Research.
  Seules les issues mesurées avec la règle actuelle (`"mesure": "1.2"`) servent à la calibration et à l'analyse ; les
  69 lignes plus anciennes de `dette_issues.jsonl` restent dans le journal, sans être utilisées.
- Calibration : `b0 = 0`, `b1 = 0,15`, p borné entre 0,2 et 0,8 (valeurs de départ prudentes, non estimées) tant
  qu'il y a moins de 200 trades résolus ; ensuite régression logistique mensuelle, uniquement sur les issues connues
  avant la date du réajustement. Chaque jeu de coefficients est versionné dans `data/research/dette_calib.json`.
- Prompts : fichiers séparés dans `insider/prompts/dette/`, leur hash est journalisé avec chaque trade.
- Journal de l'article, jamais réécrit : `data/research/dette.jsonl` (une ligne par trade : dossier, modèles exacts,
  N, efforts, hash des prompts, calibration, récits bruts, JSON du vérificateur, dettes par tirage, p_verbal, p_gain,
  score) et `data/research/dette_issues.jsonl` (issue, rendement, rendement de l'indice, date de résolution, ajoutés
  par le job de résolution à chaque passage). Échecs : `data/research/dette_echecs.jsonl`.
- Garde-fous : aucun accès web pendant la génération ; tout élément daté après la date de décision est retiré du
  dossier ; l'id réel du modèle de chaque appel est journalisé, avec un drapeau `apres_coupure` (date de décision
  postérieure à la coupure déclarée du narrateur) pour filtrer l'échantillon de l'article.
- Analyse : `python scripts/dette_analyse.py` (AUROC, Brier, ECE, IC bootstrap, courbe de fiabilité pour p_verbal et
  p_gain, dans `data/research/dette_analyse/`). `export-annotation` sort 100 récits à annoter F/H, `kappa FICHIER.csv`
  mesure l'accord humain/vérificateur. Il faut environ 2 000 trades résolus avant de conclure.
- Règle de succès, fixée le 30 décembre 2026 avant tout résultat v1.2 : `data/research/regle_succes.md`.
- Jauge de l'onglet Research (`insider/criteres.py`) : les 11 critères fixés par Raphael le 30 décembre 2026, 11 cochés =
  100 %. Les critères 2, 4 et 5 sont mesurés à chaque passage. Les autres se cochent dans `data/research/criteres.json`
  et ne comptent qu'avec une date et une preuve (`done`, `date`, `evidence`).
- Tests : `python -m unittest discover tests`.
- Réglages (variables Actions) : `DETTE_ACTIF` (1/0), `MAX_DETTE_PER_RUN` (20), `DETTE_N` (3), `DETTE_NARRATEUR`,
  `DETTE_VERIFICATEUR`, `DETTE_CALIB_DISPERSION` (1 = ajoute la dispersion à la régression). Coût : 13 appels par
  trade, environ 0,40 $ (estimation).
