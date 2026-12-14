# Gator Blood · bankroll & coaching

App web (mobile et ordinateur) pour suivre la bankroll de Gator Blood room par room, et son coaching.

- **Lien :** https://stachstandel52-sys.github.io/gator-blood/ (interface en anglais ; connexion email + mot de passe, ou lien email la première fois puis mot de passe à définir dans Account).
- **Joueur :** ajoute ses rooms, ses dépôts et retraits, et fait son relevé du soir (solde de chaque room).
- **Coach :** consulte bankroll, graphique, historique ; crée les leaks, saisit la mesure de chaque semaine, publie des reviews de mains. Ajoute les joueurs dans l’onglet Joueurs.

- **Probes turn ratés (BB) :** https://stachstandel52-sys.github.io/gator-blood/probes/ : replayer des mains où il checke la turn depuis la BB après flop check-check, avec la stratégie GTO Wizard (combo exact + matrice de range BB). Données dans `probes/data.json`.

- **Trainer probe turn (BB) :** https://stachstandel52-sys.github.io/gator-blood/trainers/probe-turn/ (version anglaise du trainer d'entretiens-poker). Les deux pages sont listées dans Coaching (Hand reviews et Trainers) via `BUILTIN_REVIEWS` / `BUILTIN_TRAINERS` dans `js/app.js` ; un trainer de `gb_trainers` avec `data.url` s'affiche aussi avec un bouton.

## Fonctionnement

- Site statique servi par GitHub Pages ; aucune dépendance externe (supabase-js et Chart.js sont dans `js/vendor/`).
- Données dans Supabase (même projet que l’app d’entretiens), tables préfixées `gb_` : voir `supabase/schema.sql`.
  Les règles RLS font que le joueur gère seulement ses propres rooms/dépôts/relevés, le coach (email dans le schéma et `js/config.js`) lit tout et gère le coaching, et toute autre personne ne voit rien.
- Résultat = bankroll − (dépôts − retraits). Une room sans relevé compte pour ce qui y a été déposé.
- Prévu pour la suite : `gb_reviews.data` (outil de review GTO Wizard) et `gb_trainers` / `gb_trainer_attempts` (trainers personnalisés).
