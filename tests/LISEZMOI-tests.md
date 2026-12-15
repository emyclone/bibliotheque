# Tests automatiques de l'appli

Ces fichiers servent à vérifier l'appli après une modification. **Ils ne sont pas utilisés par l'appli elle-même**, et GitHub Pages les ignore sans risque.

Ils tournent dans l'environnement de travail de Claude (Linux, Python 3, Playwright avec Chromium). Ils supposent que ce dossier est copié dans `/home/claude/test` et que l'appli se trouve dans `/home/claude/livres`.

| Fichier | Rôle |
|---|---|
| `fbmock.js` | Faux Firebase sans réseau. Il simule un « serveur » et la copie locale de l'appareil, conservés tous deux entre deux rechargements, ainsi qu'un utilisateur fictif `test@example.com`. Il **compte les lectures facturées** (`__reads()`) comme le vrai Firebase. `sync.sh` le copie à la place de `firebase.js`. |
| `testconfig.js` | Fausse configuration Firebase, copiée à la place de `firebase-config.js`. |
| `sync.sh` | Copie l'appli dans `site/` (variable `SRC` pour choisir le dossier de l'appli), avec les deux faux fichiers. |
| `runall.sh <dossier>` | Lance tous les scénarios `run*.py` et range leurs sorties. On compare ensuite deux dossiers avec `diff`. |
| `lot1.py` | Contrôles du lot 1 (renommage, fusion, icône, membres). Il affiche `RÉSULTAT : tout est bon` si tout passe. |
| `recherche.py` + `searchmock.py` | Contrôles du lot 3 : recherche par édition, fautes, auteur, numéro de tome, homonymes, mobile. La BnF et Google Books sont simulés, avec un jeu de données calqué sur les trois Léviathan. |
| `synchro.py` | Synchronisation par différence avec 3 000 livres : lectures à la réouverture, modifications faites depuis un autre appareil (appli ouverte ou fermée), marques de suppression, resynchro hebdomadaire, nouvel appareil, rattrapage des dates manquantes. Avec `--mesure`, affiche seulement le nombre de lectures. |
| `jdr.py` | Livres sans numéro de tome (jeux de rôle, hors-séries) : une case par titre sur la page de la série ; les vraies versions (normale / collector) restent regroupées. |
| `sauvegarde.py` | Rappel de sauvegarde sur l'accueil, puis aller-retour CSV (export et ré-import) de 3 000 livres avec des pièges : accents, guillemets, points-virgules, notes sur plusieurs lignes, dates d'ajout. |
| `cssnap.py` + `cssdiff.py` | Relèvent le style calculé de chaque élément sur 35 écrans, puis comparent deux relevés. Utiles pour vérifier qu'un changement de styles ne déplace rien. |
| `perf2.py` | Mesure le temps de calcul des écrans avec 3 000 livres. |

Tous les scénarios `run*.py` vont jusqu'au bout. `run15` à `run17` ont été mis à jour le 15/12/2026 pour la navigation actuelle : page d'accueil, et vérification des nouveautés sur « À acheter ».

Les sites des bases de livres (BnF, Google Books, Open Library, Amazon) sont simulés ou bloqués dans les tests. Leurs vraies réponses doivent être vérifiées sur un vrai téléphone.
