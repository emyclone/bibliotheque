# Ma bibliothèque — guide d'installation

Durée : 20 à 30 minutes, une seule fois. Tout est gratuit, sans carte bancaire.

À la fin, l'appli sera à l'adresse **https://emyclone.github.io/bibliotheque/**
(si tu donnes un autre nom au dépôt, remplace `bibliotheque` par ce nom partout ci-dessous).

---

## Étape 1 — Mettre les fichiers sur GitHub

1. Va sur https://github.com et connecte-toi.
2. En haut à droite, clique sur **+** puis **New repository**.
3. **Repository name** : `bibliotheque`. Laisse **Public** coché (GitHub Pages gratuit l'exige).
   Le site sera visible, mais **pas tes données** : elles restent protégées dans Firebase.
4. Clique sur **Create repository**.
5. Sur la page suivante, clique sur le lien **uploading an existing file**.
6. Décompresse `bibliotheque.zip` sur ton PC, ouvre le dossier, sélectionne **tout son contenu**
   (les fichiers **et** les dossiers `js` et `tests`), puis glisse le tout dans la page GitHub.
7. En bas, clique sur **Commit changes**.

## Étape 2 — Activer le site (GitHub Pages)

1. Dans ton dépôt, onglet **Settings** (en haut), puis **Pages** (menu de gauche).
2. **Source** : choisis **Deploy from a branch**.
3. **Branch** : choisis **main** et **/ (root)**, puis **Save**.
4. Après 1 à 2 minutes, l'adresse du site s'affiche en haut de cette page.
   Pour l'instant, il affichera « Configuration manquante » : c'est normal.

## Étape 3 — Créer le projet Firebase

1. Va sur https://console.firebase.google.com et connecte-toi avec ton compte Google.
2. Clique sur **Créer un projet** (ou **Ajouter un projet**). Nom : `bibliotheque`.
3. Tu peux désactiver Google Analytics et l'assistant Gemini : ils ne servent pas ici.
4. Clique sur **Créer le projet**, attends, puis **Continuer**.

## Étape 4 — Activer la connexion Google

1. Menu de gauche : **Créer** (ou **Build**) → **Authentication** → **Commencer**.
2. Onglet **Méthode de connexion** : clique sur **Google**, active l'interrupteur,
   choisis ton adresse comme e-mail d'assistance, puis **Enregistrer**.
3. Onglet **Paramètres** → **Domaines autorisés** → **Ajouter un domaine** →
   tape `emyclone.github.io` → **Ajouter**.

## Étape 5 — Créer la base de données

1. Menu de gauche : **Créer** → **Firestore Database** → **Créer une base de données**.
2. Emplacement : choisis un emplacement en Europe (par exemple `europe-west9 (Paris)`).
   ⚠️ Ce choix est définitif.
3. Choisis **Démarrer en mode production**, puis **Créer**.
4. Onglet **Règles** : efface tout le texte, colle le contenu du fichier
   `firestore.rules` (ouvre-le avec le Bloc-notes), puis clique sur **Publier**.
   Ces règles font que seules les adresses ajoutées à une collection peuvent la voir.

## Étape 6 — Relier l'appli à Firebase

1. En haut à gauche, clique sur la roue ⚙️ → **Paramètres du projet**.
2. En bas, section **Vos applications**, clique sur l'icône **`</>`** (Web).
3. Surnom : `bibliotheque`. Ne coche **pas** Firebase Hosting. Clique sur **Enregistrer l'application**.
4. Firebase affiche un bloc de code qui contient `const firebaseConfig = { ... };`.
   Copie uniquement ce qui est entre les accolades `{` et `}` (apiKey, authDomain, etc.).
5. Sur GitHub, ouvre le fichier `firebase-config.js`, clique sur le crayon ✏️ (**Edit this file**),
   remplace les valeurs d'exemple par les tiennes, puis **Commit changes**.
   (Ces valeurs ne sont pas des mots de passe : c'est normal qu'elles soient publiques,
   la sécurité vient des règles de l'étape 5.)

## Étape 7 — Premier lancement

1. Attends 1 à 2 minutes, puis ouvre https://emyclone.github.io/bibliotheque/
2. **Se connecter avec Google** → **Créer ma collection**.
3. Roue ⚙️ (en haut à droite) → **Personnes qui partagent cette collection** →
   ajoute l'adresse Gmail de ta femme → **Ajouter**.
4. Ta femme ouvre la même adresse et se connecte avec ce compte Google : elle voit la collection.

## Étape 8 — Sur le téléphone

1. Ouvre l'adresse dans **Chrome**.
2. Menu **⋮** → **Ajouter à l'écran d'accueil** (ou **Installer l'application**).
3. Le bouton **Scanner** utilise la caméra : autorise-la la première fois.

---

## Bon à savoir

- **Hors ligne** : l'appli garde la collection sur l'appareil. Les ajouts faits sans réseau
  sont envoyés automatiquement au retour de la connexion. La recherche des infos d'un livre,
  elle, a besoin d'Internet.
- **Autres personnes** : quelqu'un d'autre peut utiliser la même adresse avec son propre compte
  Google et créer **sa** collection. Il ne voit pas la vôtre (et inversement) sauf si vous
  ajoutez son adresse.
- **Sauvegarde** : Réglages → **Télécharger (CSV)** de temps en temps.
- **Mettre à jour l'appli** : sur GitHub, **Add file** → **Upload files**, puis glisse tout le contenu du zip (dossiers `js` et `tests` compris) **sauf `firebase-config.js`**, et termine par **Commit changes**.
