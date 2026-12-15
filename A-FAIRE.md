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

## 1. PRIORITAIRE : lectures Firebase avec une grosse collection

La collection compte **plus de 3 000 mangas**, plus d'autres types.

**Constat** :
- À chaque ouverture, l'appli écoute **tous** les livres (`items`) et **toutes** les listes de tomes (`catalogue`).
- **Déduit** : après une absence d'environ 30 minutes, Firebase facture à nouveau la lecture de chaque document. Avec deux personnes et plusieurs ouvertures par jour, cela peut approcher la limite gratuite de **50 000 lectures par jour**. Une fois atteinte, l'appli ne lit plus rien jusqu'au lendemain (vers 9 h, heure de Paris). Cela ne coûte rien, mais l'appli devient inutilisable.
- **À mesurer d'abord** : console Firebase → **Firestore Database** → onglet **Utilisation**. Relever les lectures par jour pendant quelques jours d'usage normal.

**Pistes**, à choisir selon la mesure :
- [ ] **Synchronisation par différence** :
  - garder la copie locale des livres ;
  - ne demander à Firebase que les livres modifiés depuis la dernière ouverture (champ `maj` déjà présent : requête `maj > dernière synchro`) ;
  - les suppressions doivent alors devenir des « marques de suppression » plutôt que de vraies suppressions.
  - **Demande une petite migration** : à valider avant.
- [ ] **Listes de tomes chargées à la demande**, à l'ouverture d'une série, plutôt que toutes au démarrage.
  - Attention : l'accueil, « À acheter » et les statistiques s'en servent. Prévoir un résumé léger.
- [ ] Ajouter un **compteur de lectures approximatif** dans Réglages → Sauvegarde, pour voir la consommation sans ouvrir la console Firebase.

## 2. Sauvegarde des données — ✅ fait (version 11)

- [x] Rappel sur l'accueil : jamais faite (dès 20 livres) ou plus d'un mois. « Plus tard » laisse une semaine de répit. La date est partagée avec la collection (`meta/sauvegarde`).
- [x] Aller-retour CSV vérifié sur 3 000 livres : tous les champs identiques. La **date d'ajout** est maintenant exportée et réimportée.
- [x] Bug corrigé : « Nouvelle collection » laissait l'appli sans collection courante, et l'import ou l'ajout plantaient.

## 3. Petits rangements — ✅ fait (version 11)

- [x] `editions()` découpée en 5 étapes : `recordScore`, `groupRecords`, `attachOrphans`, `describe`, `rank`.
- [x] Exports inutiles retirés. L'analyse ne trouve plus aucun code mort.
- [x] Tests `run15` à `run17` adaptés à la navigation actuelle.
- [x] Scan : « Problème de réseau » au lieu de « Livre non trouvé » quand aucune base ne répond. Nouvel essai automatique au retour du réseau, au prochain lancement, ou après 30 s.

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
