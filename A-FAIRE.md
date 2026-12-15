# Ma bibliothèque : travaux à faire

Mis à jour le 15 décembre 2026, après l'audit de la version « 15/12/2026 · 10 ».
Pour reprendre dans une nouvelle conversation, joindre ce fichier et le zip de l'appli.

## Règles du chantier

- **Ne pas changer le format des données Firestore** sans migration annoncée et validée.
- **Aucun changement visible non demandé.**
- **Après chaque étape**, repasser les tests du dossier `tests/` (mode d'emploi dans `tests/LISEZMOI-tests.md`) :
  - `recherche.py` : 44 contrôles ;
  - `lot1.py` : 24 contrôles ;
  - les scénarios `run*.py` ;
  - `cssnap.py` pour tout changement de styles.
- **À chaque livraison** :
  - augmenter `VERSION` dans `js/outils.js` et `CACHE` dans `sw.js` ;
  - refaire le zip ;
  - rappeler d'envoyer sur GitHub **tout sauf `firebase-config.js`** (dossiers `js` et `tests` compris) ;
  - signaler si `firestore.rules` est à recoller dans Firebase.

## État actuel (rien à refaire)

- **Code** : 17 modules dans `js/`. L'état partagé est dans `js/etat.js` (objet `S`), les styles dans `style.css`. Aucun code mort.
- **Vitesse** : moins de 50 ms par écran avec 3 000 livres (PC).
- **Hors ligne** : l'appli s'ouvre sans réseau après une première visite.
- **Accessibilité** : aucun défaut WCAG A/AA sur les 5 écrans principaux.
- **Sécurité** :
  - seul le créateur de la collection gère les membres ;
  - les réglages d'affichage sont personnels ;
  - la clé Google Books est restreinte au site `emyclone.github.io`.
- **Recherche** :
  - une ligne par édition, en direct, avec pastilles de type ;
  - tolérante aux fautes, recherche par auteur, numéro de tome compris ;
  - livres édités en français uniquement (ISBN 978-2 / 979-10) ;
  - question « même série ou autre édition ? » pour les homonymes ;
  - préfixes éditeurs d'après les plages ISBN officielles ;
  - ligne « Sources » en bas des résultats.

---

## 1. Lectures Firebase avec une grosse collection — ✅ fait (version 12)

**Mesure** (simulateur, 3 000 livres et 300 listes de tomes, réouverture après une longue absence) : **3 301 lectures → 1 lecture**. Après des modifications faites depuis un autre appareil, seules les fiches changées sont relues.

**Fonctionnement** (`js/synchro.js`) :
- la copie locale de l'appareil s'affiche tout de suite ;
- seuls les documents modifiés depuis la dernière synchronisation de l'appareil sont demandés au serveur (`maj` pour les livres, `modif` pour les listes de tomes), avec une marge de 2 minutes ;
- les suppressions sont des **marques de suppression** (`{ supprime: true, maj }`), et non des effacements ;
- une **resynchro complète** a lieu une fois par semaine, et sur un nouvel appareil ;
- les anciennes fiches sans date sont complétées automatiquement à la première ouverture.

**Contrôle** : Réglages → Sauvegarde indique le type de la dernière synchro et le nombre de fiches reçues du serveur.

**À savoir** :
- `firebase.js` a été reconstruit (ajout de `getDocsFromCache`) : même version de Firebase (13.4.0). Le fichier `build/entry.js` liste les fonctions incluses.
- Les marques de suppression s'accumulent sans gêner. Un **nettoyage** (effacer les marques de plus de 3 mois) pourra être ajouté si un jour il y en a des milliers.
- **Retour arrière** vers la version 11 : possible, mais les livres supprimés entre-temps y apparaîtraient comme des fiches vides (« Sans série »). Il faudrait alors les effacer.

## 2. Sauvegarde des données — ✅ fait (version 11)

- [x] Rappel sur l'accueil : jamais faite (dès 20 livres) ou plus d'un mois. « Plus tard » laisse une semaine de répit. La date est partagée avec la collection (`meta/sauvegarde`).
- [x] Aller-retour CSV vérifié sur 3 000 livres : tous les champs identiques. La **date d'ajout** est maintenant exportée et réimportée.
- [x] Bug corrigé : « Nouvelle collection » laissait l'appli sans collection courante, et l'import ou l'ajout plantaient.

## 3. Petits rangements — ✅ fait (version 11)

- [x] `editions()` découpée en 5 étapes : `recordScore`, `groupRecords`, `attachOrphans`, `describe`, `rank`.
- [x] Exports inutiles retirés. L'analyse ne trouve plus aucun code mort.
- [x] Tests `run15` à `run17` adaptés à la navigation actuelle.
- [x] Scan : « Problème de réseau » au lieu de « Livre non trouvé » quand aucune base ne répond. Nouvel essai automatique au retour du réseau, au prochain lancement, ou après 30 s.

## 5. Retours d'usage du 15/12/2026

- [x] Accueil sur PC : les cases remplissent la largeur ; « Prochaines sorties » et « À lire » côte à côte (version 13).
- [x] Étiquettes de type (« Manga »…) et « Suivie » retirées des couvertures : elles passent en texte dans la carte (version 13).
- [x] Statistiques : bouton « Voir la liste d'achats » retiré, car il faisait doublon avec le chariot et la tuile de l'accueil (version 13).
- [x] Mobile : bandeau « Séries peut-être en double » remis en page, les boutons sous le texte (version 13).
- [x] **Filtre « En cours / Terminées »** : décision du 15/12/2026, **on ne fait rien**. (La BnF et Google n'indiquent pas si une série est terminée ; un filtre « Complètes / À compléter » reste possible si le besoin revient.)

- [x] **Bug (16/12)** : deux livres de jeu de rôle sans numéro de tome apparaissaient comme deux versions du même tome. Désormais, chaque livre sans numéro a sa propre case, d'après son titre (ou son code EAN si le titre manque). Fonction `tomeKey` dans `donnees.js` (version 14).

## 4. Facultatif

- [ ] **Alléger `firebase.js`** : 733 Ko, soit 202 Ko compressés, environ 75 % du téléchargement. Reconstruire le paquet avec seulement les fonctions utilisées. Gain **inconnu** tant qu'on n'a pas essayé.
- [ ] **Couvertures** : l'adresse d'images Amazon utilisée n'est pas officielle et peut cesser de marcher. Prévoir de s'appuyer davantage sur Google Books (avec la clé) si c'est le cas.
- [ ] **Open Library** comme source de recherche « bonus » : seulement si des manques sont constatés malgré la clé Google. Accès direct depuis l'appli **non vérifié**.

## Décisions déjà prises (ne pas reposer la question)

- **Pas de réécriture de zéro** : le code a été rangé (lot 2) et la recherche refondue (lot 3). Chaque règle de recherche correspond à un piège réel de la BnF ou de Google, couvert par un test.
- **Homonymes** : suffixe « (Éditeur) » au moment de l'ajout, plutôt que des identifiants de série. Pas de migration.
- **Pas de bloc « autres éditions »** sur la page d'une série : seulement le lien « Chercher d'autres éditions ».
- **Recherche** : tous types mélangés, classés par ressemblance, avec pastilles. Seulement les livres édités en français.
- **Clé Google Books** : facultative, saisie dans Réglages → Collection, partagée avec la collection.
- **Pas de filtre « En cours / Terminées »** (décision du 15/12/2026).
