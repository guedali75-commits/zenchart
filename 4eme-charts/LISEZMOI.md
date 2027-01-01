# 4eme Charts, version du 31 décembre 2026

Cette version part de celle qui est en ligne sur ton site (avec l'analyse ICT / SMC ajoutée sur ton ordinateur).

## Ce qui change

1. **Scanner des signaux** : la colonne de droite n'est plus coupée, le texte passe à la ligne.
2. **Niveau du BOS 1H** : le niveau affiché n'était pas faux. C'est le dernier creux (ou sommet) 1H validé, parfois loin du prix après un gros mouvement. Le panneau Signaux donne maintenant la distance en %, et explique quand le niveau est loin.
3. **VWAP en 1J** : en unité journalière, il se remet à zéro chaque mois au lieu de chaque jour, donc ses lignes ne se superposent plus. En 1S et 1M, il ne s'affiche pas.
4. **Erreurs techniques** : l'icône du site manquait (erreur 404 dans la console), c'est corrigé. Un **journal des erreurs** est ajouté dans l'onglet « Données et aide » (bouton ⓘ du panneau), avec un bouton pour le copier.
5. **Filtres des signaux** : j'ai testé 12 filtres sur l'or de 2021 à 2026 (Weekly ou H4 dans le sens, VWAP, Supertrend H1, heures de Londres et New York, taille du stop, etc.). Aucun n'améliore à la fois 2021-2023 et 2024-2026, donc je n'en ai ajouté aucun.
6. **Application installable** : icône, écran plein, et ouverture même sans connexion (les prix en direct demandent toujours internet).
7. **Alertes sur le téléphone** avec ntfy, même application fermée (voir plus bas).
8. **Confort sur téléphone** : barre du haut qui défile au doigt, outils de dessin repliés derrière un bouton crayon, indicateurs de la légende repliés, panneau qui s'ouvre en bas de l'écran, boutons plus grands.

## Mettre la nouvelle version en ligne

Le zip contient deux dossiers à placer à la racine de ton dépôt `zenchart` :

- `4eme-charts/` : remplace l'ancien dossier `4eme-charts`.
- `.github/workflows/4eme-signaux.yml` : la tâche qui envoie les alertes. Le dossier `.github` est caché sur certains ordinateurs : affiche les fichiers cachés pour le voir.

Puis envoie le tout sur GitHub (commit puis push), comme la première fois. Le site se met à jour en une ou deux minutes.

## Recevoir les signaux sur le téléphone

1. Installe l'application **ntfy** depuis le Play Store.
2. Dans ntfy, touche **+** et abonne-toi à un canal au nom difficile à deviner (lettres, chiffres, tirets).
3. Dans 4eme Charts, onglet « Données et aide », écris ce nom et touche **Envoyer un test** : une notification doit arriver.
4. Sur GitHub, dans ton dépôt : **Settings > Secrets and variables > Actions > New repository secret**. Nom : `NTFY_TOPIC`. Valeur : le nom du canal.
5. Sur GitHub, onglet **Actions** de ton dépôt, ouvre « Signaux 4eme Charts » et touche **Run workflow** pour la lancer tout de suite. Ensuite elle se relance seule.

La tâche analyse les 34 marchés toutes les 15 minutes et t'envoie chaque nouveau signal (entrée, stop, objectif, raisons), puis son résultat (objectif, stop ou fin du délai). Elle note ce qu'elle a envoyé dans `4eme-charts/data/4eme-signaux.json` pour ne rien envoyer deux fois. GitHub la lance parfois avec du retard, donc une alerte peut arriver quelques minutes après le signal.

Le nom du canal ntfy est comme un mot de passe : toute personne qui le connaît peut lire tes alertes et t'en envoyer de fausses. Ne l'écris dans aucun fichier du dépôt, car il est public. Pour le changer, modifie le secret et abonne-toi au nouveau nom dans ntfy.

## Supports et résistances majeurs

Indicateur « S/R » (catégorie Niveaux). Il ne garde que les grands points hauts et bas : le prix doit être venu de loin et reparti loin, au moins 8 fois l'ATR jusqu'à 1H, 6 fois en 4H, 5 fois en 1J. Les petits points de la structure interne sont ignorés.

- Une zone va de la mèche au corps de la bougie du point. Deux grands points au même endroit font une seule zone.
- Cassée nettement en clôture, elle change de rôle et passe en pointillé : « ancienne résistance », « ancien support ».
- Traversée 3 fois sans nouveau grand point, elle disparaît.
- Sous 1H, les zones 4H s'ajoutent ; en 1H et 4H, celles du 1J.
- En gris : le dernier sommet ou creux, tant que le prix n'est pas reparti assez loin pour le confirmer.

C'est une carte des niveaux, pas un signal. Sur l'or de 2021 à décembre 2026, le prix rebondit sur ces zones aussi souvent que sur des niveaux pris au hasard (M15 : 49 % contre 50 %, 1H : 49 % contre 48 %, 4H : 44 % contre 47 %). Attends toujours une confirmation.

## Installer l'application sur Android

Ouvre le site dans Chrome, puis touche le menu ⋮ et « Installer l'application » (ou le bouton « Installer 4eme Charts » dans l'onglet « Données et aide » quand Chrome le propose).

## À savoir

Aucun signal n'est garanti. La méthode n'a été testée que sur l'or. Teste-la sur un compte démo avant d'y mettre de l'argent.
