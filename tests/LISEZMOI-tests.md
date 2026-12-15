# Tests automatiques de l'appli

Ces fichiers servent à vérifier l'appli après une modification. **Ils ne sont pas utilisés par l'appli elle-même**, et GitHub Pages les ignore sans risque.

Ils tournent dans l'environnement de travail de Claude (Linux, Python 3, Playwright avec Chromium). Ils supposent que ce dossier est copié dans `/home/claude/test` et que l'appli se trouve dans `/home/claude/livres`.

| Fichier | Rôle |
|---|---|
| `fbmock.js` | Faux Firebase en mémoire : un utilisateur fictif `test@example.com`, sans réseau. `sync.sh` le copie à la place de `firebase.js`. |
| `testconfig.js` | Fausse configuration Firebase, copiée à la place de `firebase-config.js`. |
| `sync.sh` | Copie l'appli dans `site/` (variable `SRC` pour choisir le dossier de l'appli), avec les deux faux fichiers. |
| `runall.sh <dossier>` | Lance tous les scénarios `run*.py` et range leurs sorties. On compare ensuite deux dossiers avec `diff`. |
| `lot1.py` | Contrôles du lot 1 (renommage, fusion, icône, membres). Il affiche `RÉSULTAT : tout est bon` si tout passe. |
| `recherche.py` + `searchmock.py` | Contrôles du lot 3 : recherche par édition, fautes, auteur, numéro de tome, homonymes, mobile. La BnF et Google Books sont simulés, avec un jeu de données calqué sur les trois Léviathan. |
| `cssnap.py` + `cssdiff.py` | Relèvent le style calculé de chaque élément sur 35 écrans, puis comparent deux relevés. Utiles pour vérifier qu'un changement de styles ne déplace rien. |
| `perf2.py` | Mesure le temps de calcul des écrans avec 3 000 livres. |

Il y a des échecs connus et anciens : `run14` à `run17` s'arrêtent avant la fin. Ils datent d'avant la page d'accueil, qui a changé la navigation. Leurs sorties restent comparables jusqu'au point d'arrêt.

Les sites des bases de livres (BnF, Google Books, Open Library, Amazon) sont simulés ou bloqués dans les tests. Leurs vraies réponses doivent être vérifiées sur un vrai téléphone.
