# Pharma : guide d'utilisation

Application mobile de **gestion de pharmacie** : stock, ventes, caisse, achats et rapports. Elle s'utilise sur téléphone, en français (l'anglais est disponible dans les réglages). Il faut une connexion internet.

## Sommaire
1. [Premiers pas](#1-premiers-pas)
2. [Qui peut faire quoi](#2-qui-peut-faire-quoi)
3. [L'écran d'accueil](#3-lécran-daccueil)
4. [Le stock](#4-le-stock)
5. [Vendre](#5-vendre)
6. [L'historique des ventes](#6-lhistorique-des-ventes)
7. [Retours et annulations](#7-retours-et-annulations)
8. [La clôture de caisse](#8-la-clôture-de-caisse)
9. [L'inventaire](#9-linventaire)
10. [La liste de réapprovisionnement](#10-la-liste-de-réapprovisionnement)
11. [Fournisseurs, achats et rapports (propriétaire)](#11-fournisseurs-achats-et-rapports-propriétaire)
12. [Gérer l'équipe (propriétaire)](#12-gérer-léquipe-propriétaire)
13. [Étiquettes de lots (facultatif)](#13-étiquettes-de-lots-facultatif)
14. [Questions fréquentes](#14-questions-fréquentes)
15. [Pour les développeurs](#15-pour-les-développeurs)

---

## 1. Premiers pas

### Créer un compte
1. Ouvrez l'application, puis choisissez **S'inscrire**.
2. Choisissez un **nom d'utilisateur** (3 à 30 caractères : lettres minuscules, chiffres, `.` `_` `-`) et un **mot de passe** d'au moins 8 caractères. Il n'y a pas d'adresse e-mail.
3. Le nom d'utilisateur est unique : s'il est pris, choisissez-en un autre.

> **Important : le tout premier compte créé devient automatiquement le PROPRIÉTAIRE.** Le propriétaire doit donc créer son compte **avant** de partager l'application. Les comptes suivants sont des employés.

### Se connecter
Saisissez votre nom d'utilisateur et votre mot de passe. La session est conservée : vous n'avez pas à vous reconnecter à chaque ouverture.

### Mot de passe oublié
Demandez au propriétaire : il peut le réinitialiser dans **Réglages > Équipe**.

### Navigation
- **4 onglets en bas** : **Accueil**, **Stock**, **Vente**, **Historique**.
- Les **Réglages** s'ouvrent en touchant votre pastille (initiales) en haut de l'écran d'accueil. Vous y trouvez la langue, la déconnexion et l'accès aux autres écrans (clôture, inventaire, réapprovisionnement, et pour le propriétaire : fournisseurs, achats, rapports, équipe).

## 2. Qui peut faire quoi

| Action | Employé | Propriétaire |
|---|---|---|
| Vendre, consulter le stock et l'historique | oui | oui |
| Créer un produit, ajouter / retirer du stock | oui | oui |
| Retour client / annuler une vente | seulement les ventes **d'aujourd'hui** | toutes les ventes |
| Inventaire : compter | oui | oui |
| Inventaire : appliquer les corrections | non | oui |
| Liste de réapprovisionnement | oui (sans les coûts) | oui |
| Clôturer la caisse | voir seulement | oui |
| Modifier ou supprimer un produit | non | oui |
| Coûts, marges, achats, fournisseurs, rapports | non | oui |
| Gérer l'équipe, changer la durée d'alerte de péremption | non | oui |

## 3. L'écran d'accueil
- **Ventes du jour** : le total d'aujourd'hui.
- **Stock bas** et **Expire bientôt** : touchez un compteur pour ouvrir le stock déjà filtré.
- Une liste **À surveiller**.

## 4. Le stock

### Vocabulaire
- **Produit** : un médicament (ex. Doliprane 1 g).
- **Lot** : une livraison de ce produit, avec sa **quantité** et sa **date de péremption**. La quantité d'un produit est la somme de ses lots. Chaque lot a son propre **code** (lettre L + 8 caractères, ex. `L7K2M9QXZ`).
- **Stock bas** : la quantité vendable est inférieure ou égale au **stock minimum** du produit.
- **Prix HT** : prix d'achat hors taxe. **PPA** : prix public (celui du client).

### Chercher un produit
Dans l'onglet **Stock**, tapez un nom ou un code-barres, ou touchez l'icône du **scanner**. Les filtres « stock bas » et « expire bientôt » s'ouvrent en touchant les compteurs de l'accueil.

### Créer un produit
1. Dans **Stock**, touchez le bouton rond **+**.
2. Remplissez le nom, le code-barres (vous pouvez le scanner), la classe, les prix (virgule ou point acceptés), le stock minimum, la **date de péremption** (mois/année), la quantité et une **photo** (appareil photo ou galerie).
3. Si vous voulez, saisissez le **numéro de lot du fabricant**.
4. Enregistrez. L'application peut proposer d'imprimer l'étiquette du lot.

### Ajouter du stock (réception d'une livraison)
Ouvrez le produit, touchez **Ajouter** :
- la **quantité**, la **date de péremption**, le **numéro de lot** (facultatif) ;
- le **coût d'une boîte** (facultatif, pré-rempli avec le Prix HT) et le **fournisseur** (facultatif).

Chaque ajout crée un **nouveau lot**, même avec la même date de péremption. Si ce produit était dans la liste de réapprovisionnement comme « commandé », la ligne passe automatiquement à « Reçu ».

### Retirer du stock (Déstocker)
Ouvrez le produit, touchez **Déstocker** (« Retirer du stock »), puis choisissez le motif :
- **Correction** : erreur de comptage, casse, perte.
- **Périmé** : retrait de boîtes périmées.

Par défaut, l'application retire d'abord le lot qui périme le plus tôt. Pour viser **un lot précis**, choisissez-le dans la liste, scannez son étiquette ou tapez son code.

### Fiche produit
Elle montre le stock, les détails, les **lots** (code, numéro de lot, péremption, et pour le propriétaire le fournisseur et le coût) et le **journal des mouvements** (qui a fait quoi, quand).

### Modifier ou supprimer (propriétaire)
Le crayon modifie le produit ; **Supprimer** l'archive : il disparaît des listes et des ventes, mais l'historique des ventes est conservé.

## 5. Vendre
Onglet **Vente** :
1. **Ajoutez les produits** : cherchez par nom, scannez le code-barres, ou tapez un code de lot.
2. Réglez les **quantités** avec les boutons − et +. **Glissez une ligne vers la gauche** pour la retirer.
3. Touchez **Encaisser**, vérifiez la liste, choisissez **Espèces** ou **Carte**, puis **Confirmer**.
4. L'application propose d'**imprimer le reçu** (ticket 58 mm).

Bon à savoir :
- Un **code-barres de produit** prend le lot qui périme **le plus tôt**. Un **code de lot** prend **ce lot précis** (un avertissement s'affiche si un lot plus ancien existe).
- Les lots **périmés** ou **vides** sont refusés. Les prix viennent toujours du produit, jamais de l'écran.
- Si le réseau coupe pendant la validation, vous pouvez réessayer : la vente n'est jamais enregistrée en double.

## 6. L'historique des ventes
Onglet **Historique** : choisissez **Aujourd'hui**, **7 jours** ou **Mois**. Vous voyez le nombre de ventes, le total **net des retours**, et pour chaque vente l'heure, le vendeur et le montant. Le propriétaire peut filtrer par vendeur et voit la **marge** de la période.

Touchez une vente pour le détail : lignes, total, mode de paiement, retours, et le bouton **Imprimer le reçu**.

## 7. Retours et annulations
Ouvrez la vente, puis :
- **Retour client** : choisissez les produits et les quantités rendus.
- **Annuler la vente** : tout est pré-sélectionné.

Dans les deux cas, vous pouvez :
- indiquer un **motif** (facultatif) : erreur de caisse, retour client, produit endommagé, autre ;
- décider, produit par produit, de **remettre en stock** ou non. Pour un produit **endommagé**, laissez désactivé : le client est remboursé mais le stock ne change pas.

Le remboursement se fait toujours **au prix de la vente d'origine**. Une vente n'est jamais modifiée : le retour s'ajoute à elle (badge **Retour partiel** ou **Annulée**). Un employé ne peut traiter que les ventes **du jour**.

## 8. La clôture de caisse
**Réglages > Clôture de caisse** (**Aujourd'hui** ou **Hier**) :
- ventes en **espèces** et par **carte**, remboursements par mode de paiement ;
- **espèces attendues en caisse** = ventes en espèces − remboursements en espèces.

Le **propriétaire** compte l'argent dans le tiroir, le saisit, puis touche **Clôturer la journée** (une seule fois par jour, action définitive). L'**écart** entre le compté et l'attendu est enregistré.

## 9. L'inventaire
**Réglages > Inventaire**. À utiliser quand vous comptez le stock sur les étagères.
1. **Démarrer un inventaire** (un seul à la fois).
2. Cherchez ou scannez un produit : saisissez la **quantité comptée** de chacun de ses lots (laissez vide pour passer un lot). Vous pouvez compter les lots périmés.
3. Vérifiez la liste des **écarts** (+ trouvé, − manquant). Touchez une ligne pour recompter.
4. Le **propriétaire** touche **Appliquer l'inventaire** : les corrections entrent dans le stock (motif « Inventaire », avec son nom). Les ventes faites pendant le comptage sont conservées.

Les lots non comptés ne changent pas. **Annuler l'inventaire** abandonne tout, sans toucher au stock. Une boîte qui n'existe pas dans l'application doit d'abord être reçue avec **Ajouter**.

## 10. La liste de réapprovisionnement
**Réglages > Réapprovisionnement**.
- **À commander** : les produits dont le stock est au minimum ou en dessous, groupés par fournisseur, avec une **quantité conseillée** (le double du minimum, ou les ventes des 30 derniers jours si c'est plus). Modifiez-la avec − et +.
- **Bouton +** : ajoutez à la main un produit qui n'est pas encore dans l'application (nom, quantité, fournisseur, note).
- **Cocher une ligne** = « commandé ». Elle passe dans **Commandés, en attente de livraison**, avec le nombre de jours d'attente (en rouge après 7 jours). **Décochez** pour annuler.
- **Corbeille** : supprime la ligne. Sur un produit conseillé, il est **ignoré** jusqu'à sa prochaine livraison.
- Quand vous **ajoutez le stock** du produit, la ligne se ferme toute seule (« Reçu »). Pour une ligne ajoutée à la main, créer le produit du même nom la ferme.
- **Menu ⋮ > Voir l'historique** : les commandes reçues ou annulées.
- **Partager la liste** (WhatsApp, SMS, e-mail) ou **Imprimer la liste**.

> Une livraison, même partielle, ferme la ligne. Si vous commandez 20 et que 10 arrivent, ajoutez les 10 manquants à la main.

## 11. Fournisseurs, achats et rapports (propriétaire)
- **Réglages > Fournisseurs** : nom et téléphone. Ils se choisissent à la réception du stock et apparaissent dans la liste de réapprovisionnement.
- **Réglages > Achats** : les livraisons reçues par période, avec fournisseur, coût par boîte et total dépensé.
- **Marge** : le coût du lot vendu est enregistré avec chaque vente. La marge s'affiche sur le détail d'une vente et en haut de l'historique. Les boîtes sans coût connu ne sont pas comptées (l'écran l'indique).
- **Réglages > Rapports** (Aujourd'hui, 7 jours, Mois) : ventes nettes, marge, remboursements, achats, **produits les plus vendus** et **pertes** (périmés retirés, corrections négatives, manquants d'inventaire, retours endommagés).
  - **Exporter les ventes (CSV)** : un fichier à ouvrir dans Excel ou Google Sheets (partage par e-mail, Drive, etc.).
  - **Imprimer le rapport (PDF)** : choisissez « Enregistrer au format PDF » dans la fenêtre d'impression.

## 12. Gérer l'équipe (propriétaire)
**Réglages > Équipe** :
- **+** : créer un employé (nom d'utilisateur et mot de passe).
- Touchez un membre pour **réinitialiser son mot de passe**, changer son **rôle** (propriétaire ou employé) ou le **désactiver / réactiver**. Un compte désactivé ne peut plus se connecter (au plus tard environ une heure après si une session est ouverte).
- **Réglages > Alertes de péremption** : le nombre de jours avant la péremption à partir duquel un produit est signalé (par défaut 30).

## 13. Étiquettes de lots (facultatif)
Le code-barres d'un médicament est le même sur toutes les boîtes. Pour retrouver **un lot précis**, l'application peut imprimer une **étiquette** avec le code du lot :
- à la réception (**Ajouter**), ou depuis la fiche produit (icône imprimante d'un lot) ;
- choisissez le nombre de copies : une étiquette par boîte reçue convient bien ;
- l'impression passe par la fenêtre d'impression du téléphone (format conseillé **50 × 30 mm**, imprimante thermique d'étiquettes).

Ensuite, **scanner** l'étiquette ou **taper** son code dans Vente ou Déstocker choisit exactement ce lot. Les étiquettes sont **facultatives** : sans elles, tout fonctionne avec le code-barres du produit.

## 14. Questions fréquentes

**Une vente n'a pas pu être validée.** Lisez le message : stock insuffisant, lot périmé, réseau coupé. Vérifiez la connexion, puis réessayez : il n'y aura pas de doublon.

**Je me suis trompé de mode de paiement.** Annulez la vente et refaites-la (un employé ne peut le faire que le jour même).

**Le stock affiché est trop bas alors qu'il me reste des boîtes.** Les boîtes **périmées** ne comptent pas dans le stock vendable (elles s'affichent à part). Vérifiez aussi les lots du produit.

**Un produit apparaît encore dans « À commander » alors que je l'ai commandé.** Cochez la ligne pour la marquer « commandé ». Elle disparaîtra de la liste dès l'ajout du stock.

**Je ne vois pas les coûts ni les marges.** Ils sont réservés au propriétaire.

**Peut-on vendre sans internet ?** Non, pas pour le moment : chaque action passe par le serveur.

**Où sont mes données ?** Sur le serveur de la pharmacie (Supabase). Le propriétaire doit prévoir des **sauvegardes** : l'offre gratuite n'en fait pas.

---

## 15. Pour les développeurs

Application Expo / React Native (français d'abord), serveur Supabase.

```bash
npm install
npx expo run:android     # build natif (Expo Go ne suffit pas : clavier, impression, partage)
npx expo lint            # doit rester propre
npx tsc --noEmit         # doit rester propre
npm test                 # Jest
```

Tests de la base (en lecture seule, annulés à la fin) :

```bash
npx supabase db query --linked -f supabase/tests/<fichier>.sql   # doit afficher TESTS_PASSED
```

Documentation du projet :
- `CLAUDE.md` : contexte, structure, décisions et règles de la base.
- `DESIGN.md` : langage visuel.
- `docs/DEVICE_TEST.md` : liste de vérification du premier test sur téléphone.
- `docs/BATCH_LABELS.md`, `docs/INVENTORY_COUNT.md`, `docs/REPORTS.md`, `docs/OFFLINE_SELLING.md` : fonctionnalités détaillées.
