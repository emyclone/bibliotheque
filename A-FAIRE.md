# Ma bibliothèque : travaux à faire

Ce fichier fait suite à l'audit du 15 décembre 2026. Il sert de feuille de route pour reprendre plus tard, y compris dans une nouvelle conversation : il suffit de le joindre avec le zip de l'appli.

## Règles du chantier

- **Ne pas changer le format des données Firestore.** La collection existante doit continuer à marcher sans migration (champs des `items`, `catalogue`, `prefs` inchangés).
- **Aucun changement visible non demandé.** Sauf la recherche (lot 3) et la vitesse.
- **Après chaque étape**, repasser toute la série de tests automatiques (Playwright + faux Firebase, dans `/home/claude/test` côté Claude) et regarder les captures en mobile et sur PC.
- **Avant chaque livraison**, refaire le zip et lister précisément les fichiers à renvoyer sur GitHub, ainsi que les règles à recoller dans Firebase si elles ont changé.

État de départ : `app.js` (1 693 lignes), `index.html` (758 lignes, dont 421 lignes de styles en 10 blocs), `firestore.rules`, `sw.js`.

---

## Lot 1 : corrections et nettoyage — ✅ fait le 15 décembre 2026

Résumé : frappe ≈ 900 ms → 40 ms et écrans 160–490 ms → moins de 40 ms (3 000 livres, PC) ; renommage et fusion gardent la liste des tomes ; règles resserrées ; icône rangée à part (150 Ko max) ; styles regroupés dans `style.css` (affichage identique vérifié sur 35 écrans). Le point 1.6 a été fait avec le lot 3.

### 1.1 Vitesse avec une grosse collection
Mesure faite avec 3 000 livres répartis sur 300 séries, sur PC :
- une frappe dans la recherche prend environ 200 ms ;
- l'ouverture de la liste prend 440 ms ;
- l'accueil prend 290 ms.

Les causes, mesurées au profileur :
- `norm` compte pour 30 % du temps, `similar` pour 17 % et `duplicatePairs` pour 13 % ;
- `duplicatePairs` compare toutes les séries entre elles à chaque affichage ;
- `groups()` est appelé 22 fois dans le code et recalculé plusieurs fois par affichage ;
- le filtre local calcule `fuzzyScore` sur chaque livre à chaque frappe.

Ce qu'il faut faire :
- [x] Mettre en cache le résultat de `groups()` et ne le recalculer que quand `items` ou `cats` changent.
- [x] Précalculer pour chaque série et chaque livre son texte normalisé, une seule fois par modification des données.
- [x] Ne calculer `duplicatePairs` qu'au changement des données, jamais à la frappe. Pré-trier par les 3 premières lettres pour éviter de tout comparer.
- [x] Attendre environ 150 ms après la dernière frappe avant d'afficher le filtre local.
- [x] Objectif : moins de 50 ms par frappe avec 3 000 livres. Refaire la mesure avec `perf.py`.

### 1.2 Bug : renommer une série qui a des livres
Dans le gestionnaire `#sr-form`, le renommage appelle `renameSeries`, qui réécrit les livres, mais le document `catalogue/{ancien-slug}` n'est pas déplacé.

Conséquences :
- la série perd sa liste de tomes, ses dates de sortie, son `suivie` et son `achatsMasque` ;
- l'ancien document reste orphelin.

Ce qu'il faut faire :
- [x] Recopier le catalogue vers `catalogue/{nouveau-slug}`, en fusionnant s'il en existe déjà un (cas d'une fusion vers une série existante), puis supprimer l'ancien.
- [x] Faire de même lors de la fusion de doublons (bandeau « séries en double »).
- [x] Ajouter un test : renommer, puis vérifier que les tomes connus et le masquage sont conservés.

### 1.3 Règles de sécurité Firebase
Constat : n'importe quel membre peut modifier `members`. Il pourrait donc retirer le propriétaire. Un membre peut aussi écrire dans les `prefs` d'un autre.

- [x] Seul le propriétaire (`owner`) peut modifier `members`. Les autres membres peuvent modifier le nom, les types, les versions et l'icône.
- [x] Interdire à quiconque de retirer l'e-mail du propriétaire de `members`.
- [x] `prefs/{uid}` ne doit être modifiable que par l'utilisateur `uid` lui-même.
- [x] Dans l'appli, masquer « Ajouter / retirer un membre » pour un non-propriétaire, avec une phrase explicative.
- [x] Livraison : prévenir qu'il faut recoller `firestore.rules` dans Firebase (Firestore Database → onglet **Règles** → **Publier**).

### 1.4 Icône personnalisée stockée dans la collection
L'image de l'icône, jusqu'à 400 Ko, est rangée dans le document `collections/{cid}`. Elle est rechargée à chaque ouverture et à chaque modification de la collection.

- [x] La déplacer dans `collections/{cid}/meta/icone`.
- [x] Garder la lecture de l'ancien emplacement par compatibilité, puis l'effacer après la copie.
- [x] Réduire la taille de l'image : 192 px en PNG ou WebP suffit.

### 1.5 Code mort et styles
- [x] Supprimer la fonction `verBtn`, qui n'est plus utilisée.
- [x] Supprimer les classes inutilisées `lu-t`, `ok-badge`, `readl`, `tc-a`, `tc-i` et `tools`, en vérifiant chacune d'elles avant.
- [x] Supprimer les variables inutilisées dans la construction des cartes de série (`open`, `meta`, `suivie`, `count`). À vérifier une par une.
- [x] Sortir les 10 blocs `<style>` dans un seul `style.css`, en fusionnant les règles écrites deux fois :
  - `header .wrap`, `header h1`, `.stat-btn span`, `.bar`, `.bar input` ;
  - `.hint`, `.lbtn`, `.sortl`, `#list-count`, `.serie` ;
  - `.sv-ps span`, `.lbl-m`, `.more-btn`, `.more-p`, `#sv-title` ;
  - `#sv-grid.cv-s`, `#sv-grid.cv-l`, `.tc .vers`, `.kpi b`, `#f-pos`, `.x`.
- [x] Ajouter `style.css` à la liste des fichiers mis en cache dans `sw.js`, et passer le cache en `biblio-v3`.
- [x] Vérifier par captures que rien n'a bougé : clair, sombre, mobile, PC, les trois tailles de couverture.

### 1.6 Petit point en attente
- [x] Renommer la case « Séries suivies » en « Inclure les séries sans tome ». C'était une proposition, **à confirmer par l'utilisateur**.

---

## Lot 2 : découpage du code — ✅ fait le 15 décembre 2026

Résumé : `app.js` est découpé en 17 modules dans `js/`. L'état partagé est dans `js/etat.js` (objet `S`). Les scénarios et le relevé de styles sur 35 écrans sont identiques avant et après. Les tests sont rangés dans `tests/`.

- [x] Découper `app.js` en modules ES (`<script type="module">`, sans outil de construction) :
  - `donnees.js` : Firestore, groupes, catalogue ;
  - `bases.js` : BnF, Google Books, Open Library, couvertures ;
  - `recherche.js` ;
  - `scan.js` : lot, caméra, litiges ;
  - les pages : `accueil.js`, `liste.js`, `serie.js`, `stats.js`, `achats.js` ;
  - `fiche.js` : le formulaire ;
  - `reglages.js` ;
  - `outils.js` : `norm`, `lev`, `esc`, etc.
- [x] Remplacer les 24 variables globales par un petit objet `etat` partagé.
- [x] Mettre la liste de tous les nouveaux fichiers dans `sw.js`.
- [x] Mettre les tests dans le dépôt (dossier `tests/` avec le faux Firebase), plus une note qui explique comment les lancer.
- [x] Livraison : il y aura beaucoup de nouveaux fichiers à envoyer sur GitHub. Prévoir les consignes pas à pas, avec glisser-déposer du dossier entier.

---

## Lot 3 : refonte de la recherche — ✅ fait le 15 décembre 2026

Choix validés avec l'utilisateur :
- une ligne par **édition** (titre + éditeur), plus de tomes dans les résultats ;
- tout mélangé et classé par ressemblance, avec des **pastilles de type** ;
- **homonymes** : la question « même série ou autre édition ? » n'est posée qu'au moment d'ajouter. Avec « autre édition », la série est nommée « Série (Éditeur) » ;
- pas de bloc « autres éditions » ; seulement un lien discret « Chercher d'autres éditions » dans le menu de la série ;
- case renommée en « Inclure les séries sans tome ».

Fait en plus :
- les fiches BnF sans éditeur sont rattachées par **auteur commun** ;
- un même code EAN présent dans plusieurs bases est fusionné en une seule fiche ;
- **correction de la liste des tomes** : une fiche sans éditeur n'entre plus dans une série dont l'auteur diffère. Ce défaut existait avant le lot 3.

Ajustements après le premier test réel (15/12) :
- BnF limitée aux livres en français publiés depuis 1970 ;
- classement favorisant les séries, les éditions récentes et les éditeurs connus ;
- type « Manga » plus attribué à tort quand l'éditeur est inconnu ;
- « Dargaud-Bénélux-Kana » reconnu comme Kana ;
- moins d'appels à Google, avec une pause de 3 minutes après un refus de quota ;
- « pika » et « roman » servent au classement au lieu de filtrer ;
- « naruto 12 » cherche aussi le tome 12 ;
- correction automatique des fautes.

À surveiller : le quota de Google Books sans clé reste **inconnu**. Si les refus sont fréquents, une clé d'API Google gratuite est possible (à étudier).

Ressenti de l'utilisateur : la recherche est « laborieuse et stricte ».

### Constats tirés de la lecture du code
Les vraies réponses de la BnF et de Google ne sont pas testables depuis l'environnement de Claude. Ces constats sont donc **déduits du code**, pas observés.

1. **Il faut appuyer sur Entrée.** Rien ne se passe dans les bases de livres pendant la frappe. Seul le filtre local réagit.
2. **On attend la source la plus lente.** `Promise.allSettled` attend toutes les requêtes. Une BnF lente fait donc attendre jusqu'à 8 s, même si Google a déjà répondu.
3. **Les requêtes sont très strictes.**
   - BnF : `bib.title all "…"` exige tous les mots dans le titre.
   - Google : `intitle:` est appliqué à chaque mot, ce qui coupe sa tolérance aux fautes.
   - Une seule faute, ou un mot en trop, et il n'y a plus de résultat.
4. **Les petits mots sont envoyés aux bases.** La liste `STOP` (`l`, `de`, `tome`…) n'est utilisée que pour le tri, pas pour construire les requêtes. « Les carnets de l'apothicaire » envoie ainsi `intitle:l`.
5. **Recherche par auteur ou éditeur impossible.** Tout passe par `intitle:`, et le score (`fz`) ne regarde ni l'auteur ni l'éditeur. « Dandadan Tatsu » ou « Oda » ne trouvent rien.
6. **Une faute sur un seul mot n'est jamais rattrapée.** La recherche élargie (on retire un mot à la fois) ne démarre qu'avec 2 mots ou plus, et seulement si le premier essai ne donne rien. « Frerien » donne « Rien trouvé ». « Tu voulais dire » ne propose que des séries déjà vues (collection, catalogue, anciennes recherches).
7. **Le numéro de tome est traité comme un mot du titre.**
   - « naruto 12 » cherche « 12 » dans le titre au lieu de filtrer sur le tome 12.
   - Côté filtre local, « naruto 12 » ne correspond à aucune série, car le numéro n'est pas dans le texte comparé.
8. **Les titres alternatifs ne sont pas gérés.** Titre japonais ou anglais, « Spy x Family » contre « Spy×Family »… Comportement à vérifier : est-ce que `norm` traite le `×` ?
9. **Il n'y a pas de cache.** Relancer la même recherche réinterroge les bases.
10. **La présentation est lourde.** « Séries trouvées » et « Livres un par un » s'affichent en deux longues listes. Les séries de la collection ne sont pas mises en avant dans les résultats.

### Ce qu'il faut faire, dans l'ordre
- [x] **Recherche en direct.** À partir de 3 caractères, et 400 ms après la dernière frappe, lancer les bases sans attendre Entrée. Garder Entrée pour forcer la recherche.
- [x] **Affichage progressif.**
  - Afficher d'abord les séries de la collection (instantané), puis les résultats Google dès qu'ils arrivent, puis ceux de la BnF.
  - Annuler la requête précédente si l'utilisateur tape encore (`AbortController`).
- [x] **Requêtes souples.**
  - Retirer les mots de `STOP` avant d'envoyer.
  - Envoyer à Google la requête simple `q=mots` (sans `intitle:`), qui tolère les fautes et cherche aussi dans les auteurs.
  - Garder la requête BnF stricte en complément, et non en premier filtre.
- [x] **Extraire le numéro de tome** de la saisie (« naruto 12 », « naruto t12 », « naruto tome 12 »). Ne pas l'envoyer dans le titre, mais s'en servir pour mettre ce tome en tête.
  - Côté local, « naruto 12 » doit montrer la série Naruto avec le T12 surligné.
- [x] **Rattrapage des fautes sur un seul mot.**
  - Si rien n'est trouvé, relancer Google sans `intitle:`, puis avec le mot tronqué (ses 4 premières lettres + `*` pour la BnF).
  - Proposer « Tu voulais dire » aussi à partir des titres renvoyés par Google.
- [x] **Recherche par auteur et éditeur.**
  - Inclure `auteur` et `editeur` dans le score.
  - Ajouter une section « Auteurs » quand la saisie ressemble surtout à un nom d'auteur connu.
- [x] **Meilleur classement.**
  - Mettre en avant les séries déjà dans la collection ou suivies, ainsi que les éditeurs manga et BD connus (`MANGA_PUB`).
  - Pénaliser les romans, guides et artbooks (mots-clés déjà utilisés pour le catalogue).
- [x] **Cache de session.** Garder en mémoire les résultats des 20 dernières requêtes, pendant 10 minutes.
- [x] **Présentation.**
  - Une seule liste compacte : une ligne par série, avec la couverture du T1, l'éditeur, le nombre de tomes, et un badge « Dans ma collection ».
  - Les livres un par un sont repliés sous un bouton.
- [x] **Titres alternatifs (optionnel).** Champ « Autres titres » dans « Modifier la série », pris en compte par le filtre local et par « Tu voulais dire ».
- [x] **Quota Google Books sans clé : inconnu.** Ne pas multiplier les appels : attente après la frappe, minimum 3 caractères, cache. En cas de réponse `429`, l'afficher clairement et suggérer Entrée plus tard.
- [x] **Jeu de tests de recherche** (réponses BnF et Google simulées), avec les cas réels déjà rencontrés :
  - « World of warcraft chroni » ;
  - « killng me killing you » ;
  - « bakemonogatari 2 » ;
  - « frerien » ;
  - « dandadan » ;
  - « les carnets de l'apothicaire » ;
  - un nom d'auteur seul.
- [x] **Test réel par l'utilisateur** sur son téléphone, avec une liste de 10 recherches à essayer, car Claude ne peut pas joindre la BnF ni Google depuis son environnement.

---

## Plus tard, seulement si le besoin se présente

- **Identifiant stable par série**, au lieu du nom. Le cas des homonymes est désormais réglé par le suffixe d'éditeur ; cette migration n'est donc plus nécessaire tant que ce suffixe suffit.

## Ordre conseillé (historique)

1. Lot 1 (points 1.1 à 1.5), puis une livraison avec les nouvelles règles Firebase.
2. Lot 3 (recherche), puis une livraison et un test réel par l'utilisateur.
3. Lot 2 (découpage), à faire quand plus rien ne bouge côté fonctions.
