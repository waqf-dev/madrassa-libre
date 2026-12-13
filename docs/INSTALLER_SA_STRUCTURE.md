# Installer l'application Madrassa pour votre structure

Ce guide permet à une madrassa, une école ou une association d'avoir **sa propre application** : son site, sa base de données, son appli Android, avec ses familles, son nom et son logo. Elle reçoit ensuite **automatiquement chaque mise à jour**, sans rien refaire.

- **Durée :** environ 1 h 30 la première fois.
- **Compétences :** aucune en programmation. Il suffit de savoir copier-coller.
- **Coût :** 0 € avec les offres gratuites de GitHub, Supabase et Vercel, suffisantes pour une école de quelques centaines d'élèves.

> **Mise à disposition gratuite et sans contrepartie.** Si l'application vous rend service, vous pouvez, si vous le souhaitez,
> faire un don : il est versé directement à une mosquée, sans intermédiaire : https://www.helloasso.com/associations/association-cultuelle-musulmane-vendomoise/formulaires/8

> **Ce qui est mis à disposition, c'est l'application (l'interface), vide.** Vos données (familles, élèves, notes, paiements) restent **chez vous**,
> dans **votre propre** base Supabase, que vous créez à l'étape 2 et que vous remplissez vous-même (étape 6 : import Excel ou saisie).
> Seul **l'administrateur de votre structure**, titulaire des comptes GitHub, Supabase et Vercel, y a accès. Ni les auteurs de l'application,
> ni les autres structures ne peuvent les voir. Dans l'application, chaque compte ne voit que ce que son rôle permet
> (voir [Les comptes et leurs droits](#6-bis-les-comptes-et-leurs-droits)).
> Seule exception, que vous pouvez désactiver : le texte des suggestions (bugs, idées) est transmis aux auteurs, **sans le nom de la personne**.

---

## En bref : ce que vous allez faire

1. **Créer un compte GitHub** et copier le dépôt : GitHub garde **votre copie du programme** et la met à jour chaque nuit.
2. **Créer un compte Supabase** : c'est **votre base de données** (familles, élèves, notes, paiements) et la gestion des connexions.
3. **Créer un compte Vercel** : il **met votre site en ligne** à une adresse propre à votre structure.
4. **Relier les trois** (quelques codes à copier-coller dans GitHub) pour que les mises à jour arrivent toutes seules.
5. **Créer le compte administrateur** puis **personnaliser** : nom, logos, cotisations, classes.
6. **Créer les comptes** des professeurs et du secrétariat, et **importer les familles** (modèle Excel fourni).
7. **Fabriquer l'appli Android** en un clic, que les familles installent depuis la page de connexion.
8. **Options**, si vous le souhaitez : e-mails automatiques (Gmail), paiement en ligne (HelloAsso, PayPal), notifications sur téléphone.

## Sommaire

0. [Ce qu'il vous faut](#0-ce-quil-vous-faut)
1. [Copier le dépôt sur GitHub](#1-copier-le-dépôt-sur-github)
2. [Créer la base de données (Supabase)](#2-créer-la-base-de-données-supabase)
3. [Créer le site (Vercel)](#3-créer-le-site-vercel)
4. [Régler GitHub (mise à jour automatique)](#4-régler-github-mise-à-jour-automatique)
5. [Première installation et compte administrateur](#5-première-installation-et-compte-administrateur)
6. [Personnaliser l'application](#6-personnaliser-lapplication) — puis [Les comptes et leurs droits](#6-bis-les-comptes-et-leurs-droits)
7. [L'application Android](#7-lapplication-android)
8. [Options : e-mails, paiement en ligne HelloAsso et PayPal, notifications](#8-options)
9. [Protection des données (RGPD)](#9-protection-des-données-rgpd)
10. [Les mises à jour automatiques](#10-les-mises-à-jour-automatiques)
11. [Dépannage](#11-dépannage)
12. [Licence](#12-licence)
13. [Annexe : faire toute l'installation avec Claude (assistant IA)](#13-annexe-faire-toute-linstallation-avec-claude)

Tout au long du guide, notez les valeurs demandées dans un document **privé**, par exemple un coffre-fort de mots de passe. Elles sont marquées 📝.

---

## 0. Ce qu'il vous faut

- **Une adresse e-mail de la structure**, par exemple `madrassa.mamosquee@gmail.com`. Elle servira pour les trois comptes ci-dessous.
- **Trois comptes gratuits**, à créer avec cette adresse :
  - [github.com](https://github.com) : il garde le code et fait les mises à jour ;
  - [supabase.com](https://supabase.com) : la base de données ;
  - [vercel.com](https://vercel.com) : le site. Choisissez « Continue with GitHub ».
- **Activez la double authentification** sur ces trois comptes (dans leurs réglages de sécurité). Ils donnent accès aux données de vos familles.

Choisissez dès maintenant :

- 📝 **le nom court du site**, en minuscules et avec des tirets, par exemple `madrassa-mamosquee`. Votre adresse sera `https://madrassa-mamosquee.vercel.app`. On l'appelle **APP_URL** dans la suite.
- 📝 **l'identifiant Android**, unique au monde : `org.` suivi de votre nom en minuscules sans tiret, puis `.madrassa`. Par exemple `org.mamosquee.madrassa`. On l'appelle **ANDROID_ID**.
- 📝 **le nom de l'application** affiché sous l'icône du téléphone, par exemple `Madrassa`. On l'appelle **NOM_APPLI**.

---

## 1. Copier le dépôt sur GitHub

1. Connecté à GitHub, ouvrez **https://github.com/waqf-dev/madrassa-libre**.
2. Cliquez **Fork** (en haut à droite), puis **Create fork**.
   - **Variante privée :** si vous préférez que votre copie ne soit pas publique, utilisez plutôt **https://github.com/new/import**. Collez l'adresse du dépôt, choisissez **Private**, puis cliquez **Begin import**. Les mises à jour automatiques fonctionnent de la même façon.
3. 📝 Notez l'adresse de votre copie, par exemple `https://github.com/mamosquee/madrassa`.

> ⚠️ **Ne modifiez jamais les fichiers de votre copie.** Tous vos réglages se font dans Vercel, GitHub et l'application. Si vous modifiez un fichier, les mises à jour automatiques s'arrêtent (voir [Dépannage](#11-dépannage)).

---

## 2. Créer la base de données (Supabase)

1. Sur [supabase.com/dashboard](https://supabase.com/dashboard), cliquez **New project** et remplissez :
   - **Name :** `madrassa` ;
   - **Database Password :** cliquez **Generate a password**. 📝 Notez-le : c'est **SUPABASE_DB_PASSWORD** ;
   - **Region :** **West EU (Paris)**, pour que les données restent en France ;
   - puis **Create new project**, et attendez environ 2 minutes.
2. 📝 Dans l'adresse de la page (`supabase.com/dashboard/project/abcdefghijklmnop`), la suite de 20 lettres est l'**identifiant du projet** : c'est **SUPABASE_PROJECT_REF**.
3. Allez dans **Project Settings → API Keys**. 📝 Copiez la clé **anon / public** (ou **publishable**) : c'est **SUPABASE_ANON_KEY**.
   > ⛔ Ne copiez **jamais** la clé `service_role` / `secret` ailleurs que là où le guide le demande : elle donne tous les droits sur vos données.
4. Allez dans **Authentication → Sign In / Providers → Email** :
   - désactivez **Allow new users to sign up**. Seule l'école crée les comptes ;
   - laissez **Confirm email** activé ;
   - cliquez **Save**.
5. Allez dans **Authentication → URL Configuration**. Dans **Site URL**, mettez votre **APP_URL**, puis cliquez **Save**.
6. Allez dans **Authentication → Multi-Factor** et vérifiez que **TOTP (App Authenticator)** est activé. La double authentification est obligatoire pour les comptes administration et secrétariat.
7. Créez une clé d'accès pour GitHub :
   - cliquez sur votre avatar (en bas à gauche), puis **Account preferences → Access Tokens → Generate new token** ;
   - nommez-la `github-mise-a-jour` ;
   - 📝 copiez-la : c'est **SUPABASE_ACCESS_TOKEN**.

---

## 3. Créer le site (Vercel)

1. Sur [vercel.com/new](https://vercel.com/new), dans **Import Git Repository**, choisissez votre copie `madrassa` et cliquez **Import**. Si elle n'apparaît pas : **Adjust GitHub App Permissions** → autorisez ce dépôt.
2. Dans **Project Name**, mettez le nom court choisi à l'étape 0 (`madrassa-mamosquee`).
3. Ouvrez **Environment Variables** et ajoutez ces 5 lignes, avec vos valeurs. Le nom est à gauche, la valeur à droite :

   | Nom | Valeur |
   |---|---|
   | `VITE_SUPABASE_URL` | `https://<SUPABASE_PROJECT_REF>.supabase.co` |
   | `VITE_SUPABASE_ANON_KEY` | votre **SUPABASE_ANON_KEY** |
   | `VITE_APP_URL` | votre **APP_URL** (sans `/` à la fin) |
   | `VITE_NOM_APPLI` | votre **NOM_APPLI** |
   | `VITE_ANDROID_ID` | votre **ANDROID_ID** |

4. Cliquez **Deploy**. Au bout de 1 à 2 minutes, le site est en ligne.
5. Vérifiez que l'adresse affichée par Vercel est bien votre **APP_URL**. Si Vercel a choisi une autre adresse :
   - notez la vraie ;
   - corrigez `VITE_APP_URL` (**Settings → Environment Variables**) ;
   - relancez le déploiement : **Deployments → … → Redeploy**.

À ce stade, le site s'ouvre mais la base est encore vide : c'est normal.

---

## 4. Régler GitHub (mise à jour automatique)

### 4.1 Autoriser les actions automatiques

Dans votre copie sur GitHub, ouvrez l'onglet **Actions**. Si GitHub affiche « Workflows aren't being run on this forked repository », cliquez **I understand my workflows, go ahead and enable them**.

### 4.2 Créer le jeton GitHub (JETON_GITHUB)

Ce jeton permet à la mise à jour de modifier votre dépôt et de ranger la clé de l'appli Android.

1. Cliquez sur votre avatar, puis **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. Remplissez :
   - **Token name :** `madrassa-mise-a-jour` ;
   - **Expiration :** la durée la plus longue proposée. Notez la date d'expiration dans votre agenda ; il faudra en recréer un avant cette date ;
   - **Repository access :** **Only select repositories** → votre `madrassa` ;
   - **Permissions → Repository permissions**, à régler sur **Read and write** : **Actions**, **Contents**, **Secrets**, **Workflows**.
3. Cliquez **Generate token**. 📝 Copiez le jeton : c'est **JETON_GITHUB**.

### 4.3 Enregistrer vos réglages dans le dépôt

Dans votre dépôt, ouvrez **Settings → Secrets and variables → Actions**.

**Onglet Secrets** (valeurs cachées), bouton **New repository secret**, une ligne à la fois :

| Name | Secret |
|---|---|
| `SUPABASE_ACCESS_TOKEN` | votre **SUPABASE_ACCESS_TOKEN** |
| `SUPABASE_DB_PASSWORD` | votre **SUPABASE_DB_PASSWORD** |
| `JETON_GITHUB` | votre **JETON_GITHUB** |

**Onglet Variables** (valeurs visibles), bouton **New repository variable** :

| Name | Value |
|---|---|
| `SUPABASE_PROJECT_REF` | votre **SUPABASE_PROJECT_REF** |
| `SUPABASE_ANON_KEY` | votre **SUPABASE_ANON_KEY** |
| `APP_URL` | votre **APP_URL** |
| `NOM_APPLI` | votre **NOM_APPLI** |
| `ANDROID_ID` | votre **ANDROID_ID** |

---

## 5. Première installation et compte administrateur

1. **Créez le compte administrateur** dans Supabase :
   - **Authentication → Users → Add user → Create new user** ;
   - saisissez l'e-mail de l'administrateur et choisissez son mot de passe (au moins 10 caractères) ;
   - cochez **Auto Confirm User**, puis cliquez **Create user**.
2. **Lancez l'installation** dans GitHub :
   - onglet **Actions** → **Mise à jour automatique** (à gauche) → **Run workflow** ;
   - dans le champ « Première installation seulement », saisissez **l'e-mail de l'administrateur** ;
   - cliquez **Run workflow**.
3. Attendez la coche verte ✅, environ 5 minutes. L'action a alors :
   - créé toutes les tables et les règles de sécurité ;
   - installé les fonctions serveur ;
   - créé les clés internes des notifications ;
   - donné le rôle administrateur au compte créé.
4. Ouvrez votre **APP_URL** et connectez-vous avec ce compte. L'application demande de **relier une application d'authentification**, par exemple Google Authenticator ou Microsoft Authenticator : scannez le QR code et saisissez le code à 6 chiffres.

> Une croix rouge ❌ ? Cliquez dessus pour lire le message en français, puis voyez la section [Dépannage](#11-dépannage).

---

## 6. Personnaliser l'application

Dans l'application, ouvrez **Administration → Structure** et remplissez :

- **nom de l'école**, **association** (responsable des données), **adresse**, **téléphone**, **e-mail de contact** ;
- **IBAN** et **lien de paiement en ligne** (facultatifs) : ils apparaissent dans les relances de cotisation ;
- **paiement en ligne proposé aux familles** : HelloAsso et/ou PayPal (cases à cocher, voir [étape 8](#8-options)) ;
- **logos** : ils s'affichent sur les fiches d'inscription et les bulletins ;
- **règlement intérieur** : un PDF et, si vous voulez, ses pages en images pour une lecture confortable sur téléphone ;
- **personnes habilitées à recevoir un paiement** (une par ligne) : proposées à l'encaissement ; un paiement reçu par quelqu'un d'autre est signalé. Laissez vide pour ne pas contrôler ;
- **partage des suggestions** (coché par défaut) : les bugs et améliorations signalés dans l'application sont aussi transmis aux auteurs, **sans le nom de la personne** (nom de l'école, type et texte seulement), pour que les corrections profitent à toutes les écoles. Décochez pour ne rien transmettre.

Réglez ensuite, dans **Réglages**, le **barème des cotisations**. Puis créez les classes, les professeurs, et importez les familles : **Administration → Import**, avec le modèle Excel fourni.

Ces réglages ne sont **jamais écrasés** par les mises à jour.

---

## 6 bis. Les comptes et leurs droits

L'administrateur crée les comptes dans **Comptes** (un par personne, jamais partagé). Chacun ne voit que ce que son rôle permet :
c'est la base de données elle-même qui l'impose, pas seulement l'affichage.

| Compte | Onglets (barre du bas) | Ce qu'il peut faire | Ce qu'il ne peut pas faire |
|---|---|---|---|
| **Famille** (parents) | Accueil · Présences · Notes · Scolarité · Profil | Voir **ses** enfants : absences, retards, notes, bulletins ; payer en ligne ; télécharger ses reçus ; demander une correction de sa fiche | Voir les autres familles ; modifier une note ou un appel |
| **Professeur** | Classes (appel) · Notes · Demandes · Accueil & do'as | Faire l'appel et saisir les notes de **ses** classes ; préparer les bulletins ; demander l'ajout, la modification ou le retrait d'un élève | Voir les paiements ; modifier une fiche sans validation |
| **Direction** (directeur et 2 adjoints au plus : un compte professeur avec des droits en plus) | Les onglets professeur + **Vie scolaire** | Valider les demandes des professeurs ; traiter les écarts d'appel (enfant marqué présent puis absent…) ; recevoir les alertes ; donner ou retirer les droits d'adjoint | Voir les paiements |
| **Secrétariat** | Paiements · Familles · Élèves · Relances · Validation | Encaisser et éditer les reçus ; **valider les paiements en ligne** ; relancer les familles ; tenir les fiches familles et élèves ; valider les demandes des familles | Créer des comptes ; modifier les réglages de la structure ; supprimer seul un paiement (il faut 2 validations du secrétariat) |
| **Administrateur** | Vue d'ensemble · Validation · Comptes · Mode test, et le menu **ADMIN** | Tout ce que fait le secrétariat, plus : comptes, réglages, import, mode test | — |

**Le menu ADMIN** (bouton rond en haut à droite sur téléphone, barre de gauche sur ordinateur) donne accès à tous les écrans :
Familles · Élèves · Inscriptions · Classes · Cotisations (barème) · Structure (nom, logos, paiements en ligne…) · Import Excel ·
Planning & effectifs · Paiements · Relances · Appel · Vie scolaire.

**Mode test :** l'administrateur peut voir l'application « comme » un parent ou un professeur, en lecture seule, pour vérifier ce qu'il voit.

**Double authentification :** obligatoire pour l'administrateur et le secrétariat (code à 6 chiffres d'une application d'authentification).

Un **vademecum** d'une page par profil est fourni, à distribuer : `docs/VADEMECUM_PARENTS.md`, `docs/VADEMECUM_PROFESSEURS.md`,
`docs/VADEMECUM_DIRECTION_SECRETARIAT_ADMIN.md` (versions PDF dans le dossier `docs/pdf`).

---

## 7. L'application Android

1. Dans GitHub : **Actions → Application Android (APK) → Run workflow**. Comptez 10 à 15 minutes.
2. À la première fois, l'action crée **la clé de signature** de votre appli et la range dans les secrets du dépôt (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`).
   > ⛔ Ne supprimez jamais ces deux secrets : sans eux, les familles devraient désinstaller puis réinstaller l'appli.
3. L'APK est publiée automatiquement à cette adresse :
   `https://<SUPABASE_PROJECT_REF>.supabase.co/storage/v1/object/public/structure/madrassa.apk`
   Sur le site, le bouton **« Télécharger l'application Android »** de la page de connexion pointe déjà dessus.
4. Les familles l'installent une fois. Ensuite, **l'appli se met à jour seule** à chaque mise à jour de votre site. Une nouvelle APK n'est nécessaire que rarement : la mise à jour automatique la reconstruit alors elle-même.

**Google Play Store (facultatif) :**
- il faut un compte développeur Google, payant une seule fois, au nom de l'association ;
- la démarche est décrite dans `docs/PLAY_STORE_PAS_A_PAS.md` ;
- utilisez votre **ANDROID_ID**, et l'adresse `APP_URL/confidentialite.html` comme politique de confidentialité ;
- une fois l'appli publiée, ajoutez dans Vercel la variable `VITE_PLAY_STORE_URL` avec le lien de la fiche Play Store.

---

## 8. Options

Les secrets se règlent dans **Supabase → Edge Functions → Secrets → Add new secret**. Ces options sont indépendantes : l'application fonctionne sans elles.

### E-mails (identifiants, rappels, suggestions)

Avec une adresse Gmail de la structure :

1. Activez la validation en deux étapes du compte Google.
2. Créez un **mot de passe d'application** sur [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords).
3. Ajoutez ces secrets dans Supabase :

| Secret | Valeur |
|---|---|
| `SMTP_HOST` | `smtp.gmail.com` |
| `SMTP_PORT` | `465` |
| `SMTP_USER` | l'adresse Gmail |
| `SMTP_PASS` | le mot de passe d'application (16 lettres) |
| `SMTP_FROM` | `Nom de l'école <adresse@gmail.com>` |

### Paiement en ligne : HelloAsso et/ou PayPal

**Le principe :**
- la famille paie depuis l'onglet **Scolarité**, sur la page sécurisée de HelloAsso ou de PayPal ;
- **la structure ne voit ni ne manipule aucune donnée bancaire** : la carte est saisie chez HelloAsso ou PayPal, jamais dans l'application ;
- le paiement **arrive tout seul** dans l'application, avec son reçu, et le solde de la famille est mis à jour ;
- il reste **« à valider »** : l'administrateur ou le secrétariat le contrôle sur le compte HelloAsso ou PayPal de l'association,
  puis clique **Valider** (écran **Paiements**, bloc « paiements en ligne à valider »). En cas d'erreur, il le supprime depuis son reçu.

Vous pouvez proposer l'un, l'autre ou les deux : **Administration → Structure → Paiement en ligne proposé aux familles**.

| | HelloAsso | PayPal |
|---|---|---|
| Frais pour l'association | 0 € (HelloAsso propose aux familles une contribution volontaire, qu'elles peuvent mettre à 0 €) | Frais PayPal à chaque paiement (voir le tarif « associations » sur paypal.com) |
| Paiement en plusieurs fois | Oui (jusqu'à 12 mois) | Non, en une fois |
| Moyen de paiement de la famille | Carte bancaire | Compte PayPal ou carte bancaire |

#### HelloAsso, pas à pas

1. **Créez le compte de l'association** sur [helloasso.com](https://www.helloasso.com) (gratuit), si ce n'est pas déjà fait, et faites-la vérifier (pièces demandées par HelloAsso).
2. **Créez une clé API :** dans HelloAsso, **Mon compte → Intégrations et API → Générer une clé**. 📝 Notez le **Client ID** et le **Client Secret**.
3. 📝 Notez le **nom de votre association dans l'adresse HelloAsso** : dans `https://www.helloasso.com/associations/ma-mosquee`, c'est `ma-mosquee`.
4. **Inventez un secret de notification :** une longue suite de 40 lettres et chiffres au hasard (un gestionnaire de mots de passe sait le faire). 📝
5. **Dans Supabase → Edge Functions → Secrets → Add new secret**, ajoutez :

| Secret | Valeur |
|---|---|
| `HELLOASSO_CLIENT_ID` | le Client ID (point 2) |
| `HELLOASSO_CLIENT_SECRET` | le Client Secret (point 2) |
| `HELLOASSO_ORG_SLUG` | le nom de l'association dans l'adresse (point 3) |
| `HELLOASSO_WEBHOOK_SECRET` | le secret de notification (point 4) |

6. **Dans HelloAsso → Mon compte → Intégrations et API → Notifications**, collez l'adresse :
   `https://<SUPABASE_PROJECT_REF>.supabase.co/functions/v1/helloasso-webhook?cle=<HELLOASSO_WEBHOOK_SECRET>`
7. **Dans l'application → Administration → Structure**, cochez **HelloAsso**, puis **Enregistrer**.
8. **Essai :** avec un compte famille, payez 1 €. Le paiement doit apparaître « à valider » dans **Paiements** en moins d'une minute. Validez-le.
   Remboursez-le ensuite depuis HelloAsso et supprimez-le dans l'application.
9. **Si HelloAsso bloque les serveurs Supabase** (message « bloqué par le pare-feu »), activez le relais :
   - mettez une même longue valeur dans le secret Supabase `HELLOASSO_RELAIS_SECRET` **et** dans la variable Vercel `HELLOASSO_RELAIS_SECRET` ;
   - ajoutez le secret Supabase `HELLOASSO_RELAIS_URL` avec la valeur `APP_URL/api/helloasso`.

*Facultatif :* un formulaire HelloAsso fixe (« lien de paiement ») peut aussi être saisi dans **Structure → Lien de paiement en ligne** :
il est cité dans les relances, et le secrétariat rattache chaque paiement reçu à la bonne famille (écran **Validation**).
Le détail technique est dans `docs/HELLOASSO_ET_RELANCES.md`.

#### PayPal, pas à pas

1. **Ouvrez un compte PayPal Business au nom de l'association** sur [paypal.com/fr/business](https://www.paypal.com/fr/business) et faites-le vérifier
   (PayPal demande les statuts et un justificatif ; comptez quelques jours).
2. **Créez les clés :** connectez-vous avec ce compte sur [developer.paypal.com](https://developer.paypal.com) → **Apps & Credentials**.
   - Choisissez l'onglet **Live** (et non « Sandbox »), puis **Create App**, type **Merchant**, nom par exemple `Madrassa`.
   - 📝 Notez le **Client ID** et le **Secret** affichés.
3. **Dans Supabase → Edge Functions → Secrets**, ajoutez :

| Secret | Valeur |
|---|---|
| `PAYPAL_CLIENT_ID` | le Client ID |
| `PAYPAL_CLIENT_SECRET` | le Secret |

4. **Dans l'application → Administration → Structure**, cochez **PayPal**, puis **Enregistrer**.
5. **Essai :** avec un compte famille, payez 1 € par PayPal. Au retour dans l'application, le paiement est enregistré « à valider » :
   validez-le, puis remboursez-le depuis PayPal et supprimez-le dans l'application.

Il n'y a **rien à régler côté notifications** pour PayPal : l'argent n'est débité qu'au moment où **votre** serveur confirme la commande,
après avoir vérifié son montant. Si la famille ferme la page avant, rien n'est débité.

*Pour des essais sans argent réel :* utilisez les clés de l'onglet **Sandbox** et ajoutez le secret `PAYPAL_API_URL` = `https://api-m.sandbox.paypal.com`.
Supprimez ce secret et remettez les clés **Live** ensuite.

### Notifications sur téléphone (Android)

Il faut un projet Firebase gratuit (détails dans `docs/NOTIFICATIONS_PUSH.md`) :

1. Dans Firebase, ajoutez une appli Android avec votre **ANDROID_ID** et téléchargez `google-services.json`.
2. Dans GitHub (**Settings → Secrets and variables → Actions → New repository secret**), créez le secret `GOOGLE_SERVICES_JSON` et collez-y **tout le contenu** de ce fichier.
3. Dans Supabase, créez le secret `FCM_SERVICE_ACCOUNT` : le contenu du fichier JSON du compte de service Firebase, sur une seule ligne.
4. Relancez **Actions → Application Android (APK)**, puis faites réinstaller l'appli aux familles (une seule fois).

---

## 9. Protection des données (RGPD)

C'est votre association qui est **responsable** des données de ses familles. L'application vous aide, mais certaines démarches vous reviennent :

- **Politique de confidentialité :** elle est publiée à `APP_URL/confidentialite.html` et reprend automatiquement le nom, l'adresse et l'e-mail saisis à l'étape 6. Relisez-la.
- **Notice aux parents :** elle est sur `APP_URL/notice-rgpd.html`, à imprimer pour les inscriptions sur papier. Dans l'application, les familles la valident en ligne avant toute inscription ; la preuve est conservée.
- **Registre des traitements :** tenez le vôtre. Le modèle `docs/REGISTRE_TRAITEMENTS.md` peut vous servir de base.
- **Sous-traitants :** acceptez les accords de traitement des données de Supabase et de Vercel (dans leurs réglages d'organisation, rubrique *Legal* ou *DPA*).
- **Comptes :** désactivez les comptes des personnes qui quittent l'école. La purge des données anciennes est automatique (chaque semaine).

---

## 10. Les mises à jour automatiques

Chaque nuit, vers 3 h, l'action **Mise à jour automatique** :

1. regarde si une nouvelle version est sortie ;
2. vérifie les règles de sécurité de la base (tests automatiques). En cas d'échec, **rien n'est installé** ;
3. met à jour votre base, **sans toucher à vos données**, puis vos fonctions serveur ;
4. publie le nouveau code dans votre dépôt. Vercel republie alors le site, et l'appli Android se met à jour au démarrage suivant.

**Pour suivre les mises à jour :**
- l'onglet **Actions** liste chaque passage : une coche verte = tout va bien ;
- GitHub vous envoie un e-mail en cas d'échec ;
- pour lancer une mise à jour tout de suite : **Actions → Mise à jour automatique → Run workflow**, en laissant les champs vides.

**Ce qu'il ne faut jamais faire :**
- modifier un fichier du dépôt ;
- supprimer les secrets ou les variables de l'étape 4 ;
- laisser expirer `JETON_GITHUB` sans le remplacer.

---

## 11. Dépannage

| Message ou problème | Solution |
|---|---|
| « Votre dépôt contient des modifications qui ne viennent pas du dépôt d'origine » | Un fichier a été modifié dans votre copie. Allez sur la page de votre dépôt, cliquez **Sync fork → Discard commits**. Vos réglages n'y sont pas, rien n'est perdu. Copie importée (variante privée) : demandez de l'aide, voir ci-dessous. |
| « Secrets SUPABASE_ACCESS_TOKEN et SUPABASE_DB_PASSWORD manquants » | Reprenez l'étape 4.3 : les noms doivent être écrits exactement ainsi. |
| « Publication refusée… JETON_GITHUB » | Le jeton manque ou a expiré : refaites l'étape 4.2, puis remplacez le secret `JETON_GITHUB`. |
| « Un administrateur existe déjà » | La première installation est déjà faite : relancez sans e-mail. |
| « Aucun compte … : créez-le d'abord dans Supabase » | Faites le point 1 de l'étape 5 avec exactement le même e-mail. |
| Le site affiche « Configuration Supabase absente » | Variables Vercel manquantes ou mal écrites (étape 3), puis **Redeploy**. |
| L'appli Android ne se met plus à jour | Vérifiez que `VITE_APP_URL` (Vercel) et la variable GitHub `APP_URL` sont bien l'adresse exacte du site, puis relancez **Application Android (APK)**. |
| La mise à jour automatique ne passe plus depuis longtemps | **Actions → Mise à jour automatique** : si GitHub indique qu'elle est désactivée, cliquez **Enable workflow**. |
| Un secrétaire a perdu son téléphone (double authentification) | Supabase → **Authentication → Users** → le compte → **supprimer le facteur MFA**. À la connexion suivante, il en reliera un nouveau. |

**Besoin d'aide ?** Ouvrez une demande (« Issue ») sur le dépôt d'origine. Joignez le message d'erreur de l'onglet Actions, **sans jamais y coller de clé ni de mot de passe**.

---

## 12. Licence

L'application est distribuée sous licence **GNU AGPL v3** (fichier `LICENSE`).

- **Vous pouvez :** l'utiliser, la copier et l'installer librement pour votre structure.
- **Si vous la modifiez** et la mettez à disposition d'autres personnes, y compris en ligne : vous devez publier votre code modifié sous la même licence, en conservant la mention des auteurs.

---

## 13. Annexe : faire toute l'installation avec Claude

Plutôt que de suivre ce guide à la main, vous pouvez le confier à **Claude**, l'assistant d'Anthropic. Avec **Claude Code** sur l'ordinateur
et l'extension **Claude in Chrome**, il ouvre lui-même les sites (GitHub, Supabase, Vercel, Firebase, HelloAsso…), fait les réglages,
lance l'installation, et **remplit le fichier Excel d'import à partir de vos fichiers existants**. Vous restez à côté pour les
mots de passe, les codes et les validations.

### Ce que ça coûte

- **Abonnement Claude Pro :** 20 $ par mois en paiement mensuel (17 $ par mois en paiement annuel), prix affiché en euros, taxes comprises, au moment de payer. Claude Code est inclus.
- **Résiliable à tout moment :** sur claude.ai, **Paramètres → Facturation → Annuler**. L'abonnement reste actif jusqu'à la fin du mois payé, puis s'arrête. Pour éviter le mois suivant, annulez au moins 24 h avant la date de renouvellement.
- **Un mois suffit** pour l'installation : vous pouvez souscrire, installer, puis résilier aussitôt.
- Les offres gratuites de GitHub, Supabase, Vercel et Firebase restent gratuites.

### Préparer l'ordinateur (une seule fois, 15 minutes)

1. **Créez le compte Claude** sur [claude.ai](https://claude.ai) avec l'adresse e-mail de la structure, puis souscrivez **Pro**.
2. **Installez Claude Code.**
   - **Windows :** ouvrez **PowerShell** (menu Démarrer → tapez « PowerShell ») et collez :
     `irm https://claude.ai/install.ps1 | iex`
   - **Mac :** ouvrez le **Terminal** et collez :
     `curl -fsSL https://claude.ai/install.sh | bash`
   - *Plus simple encore :* l'application **Claude pour ordinateur** ([claude.com/download](https://claude.com/download)) contient Claude Code (onglet **Code**).
3. **Installez l'extension Claude in Chrome** depuis le Chrome Web Store (cherchez « Claude »), puis connectez-la avec **le même compte** Claude.
4. **Préparez un dossier** `Installation_Madrassa` sur le bureau, et mettez-y :
   - vos fichiers actuels : listes d'élèves et de familles (Excel, Word, PDF, photos de cahiers…), paiements déjà reçus, liste des classes et des professeurs ;
   - votre logo et votre règlement intérieur (PDF) ;
   - un fichier texte avec : nom de l'école, association, adresse, téléphone, e-mail de contact, barème des cotisations.
5. **Dans Chrome, connectez-vous** à la boîte e-mail de la structure (Claude ne saisit jamais de mot de passe).
6. **Lancez Claude dans ce dossier :** dans PowerShell (ou le Terminal), tapez `cd "$HOME\Desktop\Installation_Madrassa"`
   (Mac : `cd ~/Desktop/Installation_Madrassa`), puis `claude --chrome`. La première fois, tapez `/login` pour vous connecter.

### Le prompt à coller

Copiez tout le bloc ci-dessous dans Claude, en remplaçant ce qui est entre crochets :

```text
Tu vas installer pour notre structure l'application libre Madrassa, en suivant le guide officiel :
https://github.com/waqf-dev/madrassa-libre/blob/main/docs/INSTALLER_SA_STRUCTURE.md
Lis-le en entier avant de commencer, et suis-le étape par étape, dans l'ordre.

Notre structure : [nom de l'école], association [nom de l'association].
E-mail de la structure (déjà ouvert dans Chrome) : [adresse e-mail].
Nom court du site souhaité : [madrassa-mastructure]. Nom de l'application Android : [Madrassa].
Administrateur de l'application : [prénom, nom, e-mail].

Ce que j'attends :
1. Dans Chrome, crée et règle les comptes et projets décrits dans le guide : GitHub (copie du dépôt),
   Supabase (base de données, région Europe), Vercel (site), puis la mise à jour automatique et la première installation.
   Ensuite les options : e-mails Gmail, paiement en ligne [HelloAsso / PayPal / aucun], notifications Android (Firebase).
2. À chaque fois qu'il faut un mot de passe, un code reçu par e-mail ou SMS, une double authentification,
   l'acceptation de conditions ou un paiement, arrête-toi et demande-moi de le faire moi-même.
   Range chaque clé et chaque secret directement dans le service concerné (Supabase, Vercel, GitHub) ;
   ne les écris jamais dans un fichier ni dans la conversation. Note seulement leur nom et où ils sont rangés.
3. Lis tous les fichiers du dossier courant (listes d'élèves, de familles, paiements, classes, professeurs)
   et reporte ces données dans le modèle d'import :
   https://github.com/waqf-dev/madrassa-libre/raw/main/public/modele_import_madrassa.xlsx
   Respecte exactement ses colonnes. Signale-moi les doublons, les informations manquantes ou douteuses,
   et attends mon accord avant d'importer.
4. Dans l'application : remplis Administration → Structure (avec le fichier texte, le logo et le règlement du dossier),
   le barème des cotisations, crée les classes et les comptes professeurs et secrétariat, puis importe le fichier Excel.
5. Vérifie que tout fonctionne : connexion administrateur, un appel de test, un compte famille de test.
   Supprime ensuite les données de test.
6. Termine par un récapitulatif : adresses du site et de l'application Android, comptes créés,
   et la liste de ce que je dois encore faire moi-même.
Réponds-moi en français, avec des phrases simples.
```

### Ce que vous faites vous-même

Claude s'arrête et vous laisse la main pour :
- créer les **mots de passe** et saisir les **codes** (e-mail, SMS, double authentification) ;
- **accepter les conditions** des services et les éventuels paiements (aucun n'est nécessaire avec les offres gratuites) ;
- **vérifier le fichier Excel** avant l'import : Claude peut se tromper, en particulier sur une écriture manuscrite ou une photo floue ;
- valider les étapes qu'il vous présente.

Comptez **2 à 3 heures** en tout, dont l'essentiel sans rien faire.

### Protection des données

- Pendant l'installation, Claude lit les fichiers de vos familles : ces données passent par les serveurs d'Anthropic, le temps du traitement.
  Dans **claude.ai → Paramètres → Confidentialité**, désactivez l'utilisation de vos conversations pour améliorer les modèles.
- Mentionnez cet usage dans votre registre des traitements (sous-traitant ponctuel).
- Une fois l'import fait, vous pouvez supprimer la conversation et le dossier `Installation_Madrassa`.
