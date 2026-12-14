# 04 — UX, parcours utilisateurs et périmètre MVP

> Étape 1 (conception). PWA mobile-first : Next.js + Tailwind + Supabase, icônes Lucide.
> Références d'exigence : Apple HIG, Linear (vitesse et clavier d'abord), Things 3 (cocher sans friction).

---

## 0. Principes directeurs

**Critère de réussite n°1 :** l'utilisateur rentre de courses, ouvre l'app, enregistre **8 aliments** et referme son téléphone **en moins d'une minute**.

Ce critère guide tous les arbitrages :

| Principe | Traduction concrète |
|---|---|
| **Le clavier ne se ferme jamais pendant l'ajout** | Entrée valide, garde le focus et prépare l'aliment suivant. Pas de bouton « Suivant », pas de changement d'écran. |
| **Deviner plutôt que demander** | Catégorie et date de conservation déduites du nom. L'utilisateur corrige au lieu de remplir. |
| **Un seul niveau de surcouche** | Au maximum une *bottom sheet* à la fois. Jamais de modale ouverte depuis une modale. Les confirmations passent par un *toast* « Annuler » et non par « Êtes-vous sûr ? ». |
| **Toute action destructrice est réversible** | Annulation possible 5 s (toast), puis restauration depuis l'Historique. |
| **L'urgence d'abord** | Ce qui doit être mangé aujourd'hui est visible sans faire défiler ni taper. |
| **Zéro réglage obligatoire** | Les notifications, les quantités et les catégories ont des valeurs par défaut correctes. |
| **Accessible par défaut** | Cibles ≥ 44×44 pt, toute action par geste a un équivalent par tap, `prefers-reduced-motion` respecté, contraste AA, l'état ne repose jamais sur la seule couleur. |

**Convention de comptage :** un *tap* est une touche sur un élément d'interface (bouton, puce, suggestion, touche Entrée). Les lettres saisies sont comptées à part, en « frappes ». Pour un utilisateur déjà connecté, **l'ouverture de l'app** (tap sur l'icône) **et le verrouillage du téléphone ne sont pas comptés**.

---

## 1. Parcours utilisateurs

### 1.1 Premier lancement et inscription

> **Mise à jour (implémentation)** : connexion classique par e-mail et mot de passe, à la demande du porteur du projet. La comparaison ci-dessous est historique.

#### Magic link, mot de passe ou code OTP ?

| Critère | Magic link (lien par e-mail) | Mot de passe | **Code à 6 chiffres par e-mail (OTP)** |
|---|---|---|---|
| Friction à l'inscription | Faible | Moyenne : créer, confirmer, retenir | Faible |
| Fonctionne dans la PWA installée sur iOS | **Non, de façon fiable.** Le lien s'ouvre dans Safari, dont le stockage est séparé de la PWA installée : la session atterrit au mauvais endroit. | Oui | **Oui** : on reste dans l'app, on colle le code |
| Changement d'appareil | E-mail requis à chaque fois | Mémorisation | E-mail requis, mais rare (session longue) |
| Sécurité | Bonne | Dépend de l'utilisateur (réutilisation) | Bonne |
| Charge de support (mot de passe oublié) | Nulle | Élevée | Nulle |
| Prise en charge Supabase | `signInWithOtp` | `signUp` / `signInWithPassword` | `signInWithOtp` + `verifyOtp` (type `email`) |

**Recommandation : connexion sans mot de passe par code à 6 chiffres envoyé par e-mail**, le même e-mail contenant aussi un magic link de secours, utile sur ordinateur ou dans un navigateur classique.

Justification :
- On garde la simplicité du magic link sans son principal défaut en PWA : sur iOS, le lien ouvre Safari et non l'app installée.
- iOS et Android proposent automatiquement le code reçu au-dessus du clavier (`autocomplete="one-time-code"`), ce qui réduit l'étape à un tap.
- La session est persistante grâce au *refresh token* Supabase : l'utilisateur ne se reconnecte presque jamais. Le critère « < 1 min » suppose que l'app s'ouvre directement sur l'Accueil.
- Pas de mot de passe, donc pas d'écran « mot de passe oublié » ni de règles de complexité.

#### Étapes : premier lancement → foyer prêt

| # | Écran | Action | Taps |
|---|---|---|---|
| 1 | **Bienvenue** : une phrase de valeur, une illustration (Lucide `Refrigerator`), un bouton | « Commencer » | 1 |
| 2 | **E-mail** : champ unique, clavier e-mail ouvert automatiquement | Saisir l'e-mail puis « Recevoir mon code » (ou Entrée) | 1 (+ frappes) |
| 3 | **Code** : 6 cases, remplissage automatique proposé par l'OS | Tap sur la suggestion du clavier ; validation automatique à 6 chiffres | 1 |
| 4 | **Prénom** : champ unique, sert à afficher « ajouté par Léa » dans un foyer partagé | Saisir puis Entrée | 1 (+ frappes) |
| 5 | **Foyer** : deux choix plein écran, « Créer mon foyer » et « J'ai un code d'invitation » | Choisir | 1 |
| 6a | *Créer* : nom pré-rempli « Mon foyer », modifiable | « C'est parti » | 1 |
| 6b | *Rejoindre* : champ code (6 caractères) ; pré-rempli si l'utilisateur arrive par un lien d'invitation | « Rejoindre » | 1 |
| 7 | **Accueil vide**, avec un appel à l'action vers l'Ajout (§ 8) | — | — |

**Total : 6 taps** pour un utilisateur qui crée son foyer (e-mail et prénom en plus). **Par lien d'invitation : 5 taps**, car le lien `/rejoindre/ABC123` saute l'étape 5 et pré-remplit le code.

Ce qui **n'est pas** dans l'onboarding : carrousel de présentation, demande de notifications (proposée plus tard, au moment où elle a du sens, cf. § 6.2), choix des catégories, tutoriel. L'interaction « cocher » s'apprend sur le premier aliment, avec une indication unique (§ 4).

---

### 1.2 Ajout en série (parcours critique)

#### 1.2.1 Anatomie de l'écran

L'écran s'ouvre depuis l'onglet central **Ajouter**. Le champ a le focus immédiatement et le clavier est ouvert. Tout tient **au-dessus du clavier** :

1. **En-tête** : « Fermer » (X) à gauche ; à droite, le compteur « 3 dans le panier ».
2. **Champ nom** (grand, 17 pt) avec le texte d'aide « Ajouter un aliment… ».
   - Il comprend aussi deux raccourcis facultatifs : un nombre en tête (« 6 œufs » donne une quantité de 6) et une date en fin (« lardons 29/10 » donne le 29 octobre). Voir § 1.2.6.
3. **Suggestions** : 3 au maximum, sur une ligne horizontale juste sous le champ. Chacune affiche l'icône de la catégorie et le nom. Taper une suggestion **remplit** le champ, la catégorie et la date par défaut, **sans valider**.
4. **Quantité et date**, toujours visibles sous le champ :
   - **Quantité** facultative : − / +, ou le nombre écrit directement, et l'unité à côté.
   - **Calendrier** : un bouton affiche la date en entier (« ven. 18 déc. ») et ouvre le sélecteur **natif** (`<input type="date">`). Pas de raccourcis « +15 j » : on ne sait pas à quelle date ils tombent.
   - **Sans date** : pour les placards, le congélateur ou une date trop lointaine. L'aliment se trie en dernier et ne déclenche aucune notification. En base, c'est la date `9999-12-31` (`NO_DATE`).
   - La date estimée est présélectionnée ; une puce `Estimée · 14 mars` permet d'y revenir si on a choisi autre chose.
5. **Panier** : la liste des aliments en cours, **les plus récents en haut**. Chaque ligne affiche icône, nom, date relative (« 7 j ») et quantité (« ×6 ») quand elle est renseignée.
   - Tap sur une ligne : elle se déplie sur place (nom, quantité, date). Pas de modale.
   - Bouton × à droite, ou glissement vers la gauche : retire la ligne, avec un toast « Annuler ».
6. **Bouton principal collé au-dessus du clavier** : « **Ranger 8 aliments** », désactivé si le panier est vide. Le libellé suit le nombre d'éléments, ce qui confirme à chaque ajout.

#### 1.2.2 Boucle de saisie d'un aliment

```
taper « yaou »  →  suggestion « Yaourt nature » (Produits laitiers, date estimée à 15 jours)
tap sur la suggestion  →  champ = « Yaourt nature », date estimée affichée
(facultatif) régler la quantité, choisir une date ou « Sans date »
touche Entrée du clavier  →  l'aliment rejoint le panier (petit glissement vers le bas)
                          →  le champ se vide et GARDE le focus ; le clavier reste ouvert
```

Variante rapide : si la première suggestion est la bonne, **Entrée l'accepte directement**. La première suggestion est surlignée ; Entrée sur un texte partiel prend cette suggestion. Pour enregistrer le texte tel quel, l'utilisateur tape « Ajouter "yaou" », toujours affiché en dernière suggestion. Ce comportement suit la palette de commandes de Linear.

Note technique (UX) : la soumission se fait avec `preventDefault` et un `focus()` **synchrone** sur le champ, dans le même gestionnaire d'événement. C'est indispensable pour que Safari iOS ne referme pas le clavier. On utilise `enterkeyhint="enter"`, et le libellé de la touche reste « Entrée » et non « OK » ou « Terminé ».

#### 1.2.3 Autocomplétion intelligente

Les suggestions sont classées dans cet ordre :
1. **Historique du foyer** : les aliments déjà saisis par le foyer, triés par fréquence et récence. On réutilise le nom exact, la catégorie et **la durée que le foyer a réellement choisie la dernière fois** pour cet aliment. Si le foyer met toujours « +7 j » au jambon, c'est ce qui sera proposé.
2. **Base d'aliments courants** : environ 250 aliments en français, livrés avec l'app et donc disponibles hors ligne. Pour chacun : nom, synonymes (« yaourt » / « yoghourt »), catégorie, durée de conservation par défaut au réfrigérateur et indicateur « date imprimée probable » (oui pour les produits emballés).
3. **Texte libre** : « Ajouter "xyz" », avec la catégorie « Autre » et sans date estimée.

La recherche ignore les accents et la casse, et tolère les fautes (« yaour », « oeuf » / « œuf »). Elle trouve aussi un mot au milieu du nom (« nature » trouve « Yaourt nature »).

**Catégories (9, chacune avec une icône Lucide)** : Fruits & légumes (`Carrot`), Viandes (`Beef`), Poissons (`Fish`), Produits laitiers (`Milk`), Œufs (`Egg`), Traiteur (`Sandwich`), Plats préparés (`CookingPot`), Sauces & condiments (`Soup`), Boissons (`CupSoda`), plus Autre (`Package`). La catégorie peut se changer dans la ligne dépliée du panier, mais on ne la demande jamais.

#### 1.2.4 Logique de la date proposée (priorité décroissante)

1. **Choix explicite** de l'utilisateur pour cet aliment (calendrier, « Sans date » ou date saisie dans le nom).
2. **Durée habituelle du foyer** pour cet aliment (historique).
3. **Durée par défaut de la base** : date « estimée ».
4. **Dernière date choisie pendant la session d'ajout en cours** (voir ci-dessous).
5. Aucune proposition : une date à 7 jours est présélectionnée, avec le libellé « par défaut ».

**Faut-il mémoriser la dernière date ?** Oui, mais **seulement pour les aliments sans durée connue** (niveaux 4 et suivants), et **seulement pendant la session d'ajout**. La mémoire est remise à zéro après « Ranger » ou après 30 minutes d'inactivité.
- Pourquoi : les courses arrivent par lots qui se ressemblent (les yaourts achetés ensemble, plusieurs produits emballés avec la même DLC). Quand l'aliment est inconnu, la date précédente est la meilleure estimation disponible.
- Pourquoi pas toujours : faire passer la date mémorisée avant la durée connue d'un aliment donnerait une salade à +15 j parce que l'aliment précédent était un fromage. Ce serait une erreur silencieuse et dangereuse.

#### 1.2.5 Enregistrement immédiat ou validation en bloc

| Critère | Enregistrement immédiat à chaque Entrée | **Panier validé en bloc (« Ranger N aliments »)** |
|---|---|---|
| Risque de perte si l'utilisateur ferme l'app | Nul | Nul **si le panier est conservé localement** (voir plus bas) |
| Taps | 0 tap final | +1 tap final |
| Moment de vérification | Aucun : les erreurs se découvrent plus tard dans le frigo | **Oui** : le panier est relu d'un coup d'œil avant de ranger |
| Bruit pour les autres membres du foyer | 8 évènements en temps réel, 8 lignes « ajouté par… » | 1 évènement : « Léa a rangé 8 aliments » |
| Hors ligne et réseau instable | 8 requêtes, 8 échecs possibles | **1 requête atomique**, facile à mettre en file d'attente |
| Sentiment d'avoir terminé | Faible : quand est-ce fini ? | **Fort** : on range, on voit l'animation, on referme |
| Corriger une erreur | Modifier ou supprimer en base | Modification locale instantanée, aucun appel réseau |

**Décision : panier validé en bloc par « Ranger N aliments », avec conservation locale du panier à chaque Entrée** (IndexedDB).

Garde-fous contre l'oubli du dernier tap :
- Le panier survit à la fermeture de l'app, au verrouillage et au rechargement.
- Si le panier n'est pas vide, une **bannière persistante** apparaît sur l'Accueil : « 3 aliments pas encore rangés · **Ranger** ». Un seul tap règle le problème, sans modale.
- Le × de l'en-tête **ne vide pas** le panier : il ferme l'écran en conservant le brouillon. Pour vider, il faut le faire explicitement (« Vider le panier », avec un toast « Annuler »).

Après « Ranger » : animation brève (les lignes glissent vers le bas et disparaissent dans l'onglet Frigo, 300 ms), retour automatique à l'Accueil, toast « 8 aliments rangés ». Le clavier se ferme. L'utilisateur peut verrouiller son téléphone.

#### 1.2.6 Raccourcis de saisie dans le champ

- **Quantité en tête** : « 6 œufs » donne Œufs ×6, « 2 steaks » donne Steak ×2. La quantité est facultative ; sans elle, rien n'est affiché sur la carte.
- **Date en fin** : « lardons 29/10 », « crème 11/11/26 », « jambon j+5 ». Une date reconnue est surlignée dans le champ et active la puce correspondante. Si la date est passée, l'année suivante est retenue.
- **Saisie multi-lignes** (« lardons 29/10, crème 11/11, 6 œufs ») : quand on colle ou saisit une liste séparée par des virgules ou des retours à la ligne, chaque élément part dans le panier en une seule fois. **Classée en V2** : le traitement réutilise celui de la saisie d'une ligne, mais la gestion des cas ambigus (aliment non reconnu au milieu d'une liste) ajoute une interface de correction qui doit être testée. Le traitement d'une ligne est en MVP : il coûte peu et fait gagner un à deux taps aux utilisateurs avancés.

#### 1.2.7 Calcul : 8 aliments

Hypothèses réalistes pour des courses : 8 aliments dont 5 avec une durée correcte en « Auto » ou dans l'historique (salade, poulet, yaourts, lait ouvert, jambon), et 3 qui demandent une autre puce (produits emballés avec une DLC imprimée éloignée). La quantité est renseignée pour 2 aliments, via le nombre tapé en tête.

| Étape | Taps | Frappes | Temps estimé |
|---|---|---|---|
| Ouvrir l'onglet **Ajouter** (l'app s'ouvre sur l'Accueil, déjà connecté) | 1 | — | 1 s |
| 8 aliments × (taper 3-4 lettres, **Entrée** qui accepte la 1re suggestion) | 8 | ≈ 30 | 8 × 3,5 s = 28 s |
| 2 fois sur 8, la bonne suggestion est la 2e ou la 3e : tap sur la suggestion | 2 | — | 2 s |
| 3 aliments avec une autre puce de date | 3 | — | 4 s |
| 2 quantités tapées en tête (« 6 », « 4 ») | 0 | 2 | inclus |
| **Ranger 8 aliments** | 1 | — | 1 s |
| Coup d'œil sur le panier avant de ranger | — | — | 3 s |
| **Total** | **15 taps** | **≈ 32 frappes** | **≈ 40 s** |

Cas défavorable : aucune suggestion pertinente, chaque date à choisir, noms tapés en entier. On obtient environ 1 + 8 × 2 + 1 = **18 taps** et environ 80 frappes, pour **≈ 55 s**. Le critère reste tenu. Le pire cas, avec `Choisir…` et le calendrier natif pour chaque aliment, le dépasserait : c'est pour cela que les puces relatives et la date en fin de saisie (« 29/10 ») existent.

À titre de comparaison, un formulaire classique (écran « Nouvel aliment », champs nom, catégorie et date, bouton Enregistrer, retour) demande environ 7 taps par aliment, soit **56 taps** et environ 2 min 30 pour 8 aliments.

---

### 1.3 Autres parcours (synthèse en taps)

| Parcours | Étapes | Taps |
|---|---|---|
| Marquer un aliment comme consommé | Accueil, tap sur le cercle | **1** |
| Annuler une consommation | Toast « Annuler » | **1** |
| Jeter un aliment | Glisser à gauche, « Jeter » | **2** (geste + tap) |
| Modifier la date d'un aliment | Tap sur la carte → *bottom sheet* → puce de date (enregistrement automatique) | **2** |
| Transformer 3 aliments en plat | Mon frigo → appui long (sélection) → 2 autres taps → « Transformer en plat » → nommer → « Créer le plat » | **6** (+ frappes) |
| Inviter un membre | Réglages → Inviter → « Partager le lien » (feuille de partage native) | **3** + choix de l'application |
| Restaurer un aliment depuis l'historique | Historique → glisser ou tap sur la ligne → « Remettre au frigo » (ou au congélateur, dans les placards) | **3** |

---

## 2. Tableau de bord (Accueil)

**Rôle :** répondre en 2 secondes à la question « qu'est-ce que je dois manger en priorité ? ».

### 2.1 Structure (de haut en bas)

1. **En-tête** : titre « Frigo » en grand (style *Large Title* iOS) ; à droite, l'icône `Search` (voir § 7) et l'icône `Settings`.
2. **Compteur** : une ligne de texte, pas un graphique.
   « **14 aliments** · 2 à consommer aujourd'hui ». S'il n'y a rien d'urgent : « 14 aliments · rien d'urgent ✓ ».
3. **Bannière du panier en attente**, si besoin (§ 1.2.5).
4. **Sections** dans un ordre fixe. Une section vide n'est pas affichée.

| Section | Règle | Traitement visuel |
|---|---|---|
| **Périmé** | date < aujourd'hui | En tête si elle n'est pas vide, mais **compacte** : repliée sur une ligne « 2 aliments périmés » avec une flèche. Ton rouge sourd, jamais criard. L'action de section « Tout retirer » marque les aliments comme jetés, avec un toast « Annuler ». |
| **Aujourd'hui** | date = aujourd'hui | Section prioritaire, accent orange. |
| **Bientôt** | 1 à 3 jours | Accent ambre. |
| **Tout va bien** | > 3 jours | Neutre. **Repliée par défaut** au-delà de 5 éléments : « Tout va bien · 9 » ; un tap la déplie. |

Pourquoi « Périmé » en premier mais replié : c'est une information de vérité (« il faut s'en occuper »), mais l'écran ne doit pas s'ouvrir sur un mur rouge et culpabilisant. Le libellé « Date dépassée » est préférable dans l'interface, car il est moins anxiogène et plus exact (une DDM dépassée ne rend pas l'aliment dangereux). Le terme « Périmé » est gardé dans cette documentation par commodité.

### 2.2 Carte compacte (hauteur 56 pt)

```
 ○  [🥛] Yaourt nature            ×4     2 j
        Produits laitiers · ven. 15
```

- **Cercle à cocher** à gauche, cible de 44×44 pt (§ 4).
- **Icône de catégorie** (Lucide, 20 px, couleur de la catégorie à faible saturation).
- **Nom** sur une ligne, tronqué si nécessaire.
- **Sous-ligne** en gris : catégorie · date absolue courte (« ven. 15 »).
- **Quantité** (« ×4 ») seulement si elle est renseignée.
- **Jours restants** alignés à droite, chiffres à chasse fixe (`tabular-nums`) : « Auj. », « Demain », « 2 j », « 12 j », « −1 j ». La couleur suit l'urgence et le **texte suffit à lui seul** (accessibilité).
- **Badge « Plat préparé »** : petite pastille avec l'icône `CookingPot` et le texte « Plat », placée après le nom. Le texte reste présent : le badge ne repose pas uniquement sur l'icône.
- Un aliment ajouté par un autre membre dans les dernières 24 h porte un point discret « nouveau ». Pas d'avatar sur chaque carte.

**Tri à l'intérieur d'une section** : date croissante, puis nom.

---

## 3. Mon frigo

**Rôle :** inventaire complet, pour retrouver (« il reste du beurre ? ») et agir en lot.

- **Barre de recherche** toujours visible en haut, filtrage instantané pendant la frappe, insensible aux accents.
- **Puces de catégorie** sur une ligne horizontale : `Tout` · `Fruits & légumes` · `Laitiers` · … · `Plats`. Une seule catégorie sélectionnée à la fois en MVP, ce qui est plus simple et suffit. Seules les catégories présentes dans le frigo sont affichées.
- **Liste** groupée par catégorie (en-têtes fixés en haut pendant le défilement), triée par date dans chaque groupe. Mêmes cartes que l'Accueil.
- **Mode sélection multiple** :
  - On y entre par un **appui long sur une carte** ou par le bouton « Sélectionner » de l'en-tête (le bouton est l'équivalent découvrable et accessible).
  - Les cercles à cocher deviennent des cases de sélection (`CheckSquare`), visuellement distinctes pour éviter toute confusion avec « consommé ».
  - L'en-tête affiche « 3 sélectionnés » et « Annuler ».
  - Une **barre d'actions inférieure** remplace la navigation : **« Transformer en plat »** (action principale, désactivée en dessous de 2 éléments, avec une info-bulle « Sélectionnez au moins 2 aliments »), « Consommé », « Jeter ».

---

## 4. Interaction de consommation

### 4.1 Comparatif

| Option | Rapidité | Découvrabilité | Accessibilité | Risque d'erreur | Verdict |
|---|---|---|---|---|---|
| **Cercle à cocher à gauche** (Things 3) | 1 tap | **Excellente** : affordance universelle de la liste de tâches | Bonne : vrai bouton, libellé « Marquer Yaourt comme consommé » | Moyen, compensé par un délai et l'annulation | **Retenu, action principale** |
| Glissement à droite → consommé | 1 geste | Faible : invisible | Médiocre sans équivalent | Moyen : glissement accidentel pendant le défilement | Rejeté (doublon du cercle) |
| Glissement à gauche → actions | 1 geste + 1 tap | Faible, mais c'est une convention iOS connue | À doubler par un équivalent | Faible (2 temps) | **Retenu, actions secondaires** |
| Bouton texte « Mangé » sur chaque carte | 1 tap | Bonne | Bonne | Faible | Rejeté : alourdit chaque carte et casse la densité de la liste |
| Tap sur la carte → feuille d'actions | 2 taps | Bonne | Bonne | Faible | **Retenu comme voie universelle** (détail + actions), pas comme voie rapide |

### 4.2 Recommandation

1. **Cercle à gauche = « Consommé »** (l'action positive et la plus fréquente).
   - Animation : le cercle se remplit (vert sourd) avec une coche dessinée en 200 ms, le texte passe en gris. La ligne **reste en place 1,5 s** avant de se replier en 250 ms. Ce délai, emprunté à Things 3, laisse le temps de se rendre compte d'une erreur et de taper à nouveau pour annuler sans passer par le toast.
   - Retour haptique léger (`navigator.vibrate(10)` sur Android ; pas d'API sur iOS web, ce qui est acceptable).
   - **Toast « Yaourt nature consommé · Annuler » pendant 5 s**, en bas, au-dessus de la navigation. Plusieurs coches rapides sont regroupées : « 3 aliments consommés · Annuler ».
   - Avec `prefers-reduced-motion`, pas de repli animé : simple fondu.
2. **Glissement vers la gauche**, qui révèle deux actions : `Pencil` **Modifier** (gris) et `Trash2` **Jeter** (rouge). Un glissement complet déclenche « Jeter », avec un toast « Annuler ».
3. **Tap sur la carte** : ouvre une *bottom sheet* de détail (le seul niveau de surcouche). On y trouve le nom modifiable, les puces de date, la quantité, la catégorie, « ajouté par Léa le 12/12 », puis les boutons « Consommé », « Jeter », « Supprimer (erreur de saisie) ». C'est **l'équivalent par tap de tous les gestes** : un utilisateur qui ignore le glissement peut tout faire.
4. **Accessibilité** :
   - Le cercle est un `<button>` avec `aria-label` dynamique et `aria-pressed`.
   - Pour les lecteurs d'écran, les actions de glissement sont exposées comme des **actions personnalisées** (menu de la carte), et l'ordre de focus est cercle → carte.
   - Les toasts sont annoncés via `aria-live="polite"` et restent affichés tant qu'ils ont le focus.
5. **Découvrabilité** :
   - Au tout premier aliment rangé, une indication unique apparaît sous la première carte : « Touchez le cercle quand c'est mangé. Glissez vers la gauche pour jeter ou modifier. » Elle se ferme d'un tap et n'est jamais remontrée.
   - Pas de tutoriel ni de *coach marks* en cascade.

**« Consommé », « Jeté » et « Supprimé » sont distincts.** Consommé et Jeté alimentent l'historique et une future statistique anti-gaspillage. « Supprimé » sert à corriger une erreur de saisie : il ne laisse pas de trace dans l'historique.

---

## 5. Parcours « Transformer en plat »

Cas d'usage : avec des lardons, de la crème et des pâtes, on fait une carbonara dont il reste des portions au frigo.

| # | Écran | Contenu | Taps |
|---|---|---|---|
| 1 | Mon frigo, mode sélection | Sélectionner les ingrédients (appui long sur le premier, puis taps) | 3 pour 3 aliments |
| 2 | Barre d'actions | « Transformer en plat » | 1 |
| 3 | **Écran « Nouveau plat »** (plein écran glissé depuis le bas, sans empilement) | Voir le détail ci-dessous | — |
| 4 | | « Créer le plat » | 1 |
| 5 | Retour à Mon frigo | Le plat apparaît avec le badge « Plat » ; toast « Carbonara créée · Annuler » | — |

**Total : 5 taps** et le nom du plat.

### Contenu de l'écran « Nouveau plat »

1. **Nom du plat**, focus automatique, texte d'aide « Ex. : Carbonara ». Pas de pré-remplissage avec la liste des ingrédients : ce serait plus long à effacer qu'à écrire.
2. **Conserver jusqu'au** : date proposée, **avec son explication sur une ligne** :
   > **Sam. 14 déc.** · Une préparation de ce type se garde environ **2 jours** au frigo.

   Puces de modification : `Demain` · `+2 j` · `+3 j` · `Choisir…`.

   **Règle de conservation (MVP)** :
   - Le point de départ est la date de préparation (aujourd'hui).
   - La durée vient de la règle de conservation du type de plat. Si le type est incertain, elle est de **2 jours** (choix prudent, à 4 °C maximum).
   - Les dates d'emballage des ingrédients n'entrent pas dans le calcul : elles ne s'appliquent plus une fois les aliments cuisinés. Si un ingrédient est déjà périmé, l'application avertit et demande une confirmation.
   - L'utilisateur peut toujours modifier la date : il reste maître.
3. **Ingrédients utilisés** : liste des aliments sélectionnés, chacun avec une case **cochée par défaut** « Retirer du frigo ». On la décoche quand il en reste (par exemple la moitié de la crème). En MVP, on ne gère pas les quantités restantes ; voir le périmètre.
4. **Conseil de sécurité**, en encadré neutre (icône `Info`, pas `AlertTriangle`), d'un ton calme :
   > Laissez refroidir puis rangez au frigo dans les 2 heures. En cas de doute sur l'odeur ou l'aspect, mieux vaut ne pas le consommer.

   Pas de rouge, pas de majuscules, pas de case « J'ai compris ».
5. Bouton **« Créer le plat »** collé au-dessus du clavier.

Résultat en base : un aliment de type `plat`, catégorie Plats préparés, avec le lien vers ses ingrédients. Les ingrédients sont marqués « transformés » et apparaissent dans l'historique sous la forme « → Carbonara ».

---

## 6. Historique et Réglages

### 6.1 Historique

- Liste chronologique inverse, **groupée par jour** (« Aujourd'hui », « Hier », « Lun. 9 déc. »).
- Chaque ligne affiche l'icône d'action (`Check` consommé, `Trash2` jeté, `CookingPot` transformé), le nom, l'auteur s'il y a plusieurs membres (« Léa ») et l'heure.
- Puces de filtre : `Tout` · `Consommés` · `Jetés` · `Plats`.
- Action par glissement ou par tap : **« Remettre au frigo »**, ou dans sa zone (restaure l'aliment avec sa date d'origine). C'est le filet de sécurité après l'expiration du toast de 5 s.
- Une seule ligne de bilan en haut, sans graphique : « Ce mois-ci : 31 consommés, 3 jetés ». Elle donne un retour anti-gaspillage valorisant sans écran de statistiques dédié.
- Les entrées de plus de 90 jours sont regroupées ou purgées ; la règle est à définir avec le modèle de données.

### 6.2 Réglages

Écran en liste groupée, style réglages iOS :

**Foyer**
- Nom du foyer (modifiable sur place).
- **Membres** : liste prénom + e-mail, avec « (vous ») pour l'utilisateur courant. En MVP, tous les membres ont les mêmes droits, sauf le créateur qui peut retirer un membre. Pas de gestion de rôles.
- **Inviter quelqu'un** :
  - « Partager le lien » ouvre la feuille de partage native (Web Share API) avec un lien `…/rejoindre/K7P2QX`.
  - « Afficher le code » montre le code K7P2QX en grand, à dicter ou recopier, avec un bouton copier.
  - Le code expire après 7 jours et peut être régénéré.
- « Quitter le foyer » (confirmation par un message clair dans une feuille, car l'action est irréversible pour l'utilisateur).

**Notifications**
- Interrupteur **Rappels** (désactivé tant que la permission n'a pas été accordée).
- **Me prévenir** : puces à sélection multiple `J-3` `J-2` `J-1` `Le jour J`. Par défaut : **J-1 et le jour J**, un compromis entre utilité et fatigue de notifications.
- **Heure** : sélecteur natif, **18:00 par défaut**, le moment où l'on décide du dîner.
- Regroupement : **une seule notification par jour et par foyer** (« 3 aliments à consommer aujourd'hui : lait, poulet, salade »), jamais une notification par aliment.
- **Moment de la demande de permission** : jamais à l'onboarding. On la propose **après le premier « Ranger »**, au moyen d'une carte sur l'Accueil : « Être prévenu avant que ça périme ? · Activer ». La demande système ne se déclenche qu'après ce tap (pré-demande contextuelle).
- iOS : les notifications web exigent que la PWA soit installée (iOS 16.4 ou plus). Si l'app est ouverte dans Safari, la carte devient « Installez l'app pour recevoir les rappels » et renvoie vers la rubrique suivante.

**Application**
- **Installer l'app** (visible seulement si l'app n'est pas installée) :
  - Android et Chrome : bouton qui déclenche l'invite native (`beforeinstallprompt`).
  - iOS Safari : 3 étapes illustrées, en une ligne chacune : `Share` « Partager », « Sur l'écran d'accueil », « Ajouter ».
- Thème : suit le système en MVP (clair/sombre automatique, pas de réglage).

**Compte**
- E-mail (lecture seule), prénom (modifiable), « Se déconnecter », « Supprimer mon compte » (RGPD, avec une confirmation par saisie du mot SUPPRIMER).
- Version de l'app, lien vers le support et la politique de confidentialité.

---

## 7. Navigation inférieure

### 7.1 Proposition demandée (5 onglets)

`Accueil` (`House`) · `Mon frigo` (`Refrigerator`) · **`Ajouter`** (`Plus`, bouton central rempli, accentué) · `Historique` (`History`) · `Paramètres` (`Settings`)

### 7.2 Critique

1. **Accueil et Mon frigo font doublon.** Ils montrent **les mêmes objets, avec les mêmes cartes et les mêmes actions**, triés différemment (par urgence ou par catégorie). Deux onglets pour deux tris d'une même liste créent une hésitation (« mon yaourt, je le cherche où ? ») et dupliquent le code et les tests.
2. **Les Paramètres ne méritent pas un onglet.** On les ouvre quelques fois par an. Apple, Things 3 et Linear les placent dans l'en-tête ou dans un menu.
3. Avec 5 onglets, chaque cible est plus étroite et le bouton Ajouter perd en visibilité.

### 7.3 Recommandation : 3 onglets

`Frigo` (`Refrigerator`) · **`Ajouter`** (`Plus`, central, cercle plein en couleur d'accent, 56 pt) · `Historique` (`History`)

- **Frigo** fusionne Accueil et Mon frigo :
  - Par défaut, la vue **par urgence** : compteur et sections Périmé / Aujourd'hui / Bientôt / Tout va bien.
  - **Taper dans la recherche** (ou tirer la liste vers le bas pour la faire apparaître) bascule vers la vue **inventaire** : puces de catégorie et liste complète filtrée. « Annuler » ramène à la vue par urgence.
  - Bouton « Sélectionner » dans l'en-tête et appui long : mode sélection, puis « Transformer en plat ».
- **Réglages** : icône `Settings` en haut à droite de l'écran Frigo.
- **Ajouter** au centre, le pouce le trouve sans regarder. Ouvrir l'ajout en un tap depuis n'importe quel écran est la clé du critère « < 1 min ».
- Raccourci PWA (`shortcuts` du manifeste) : « Ajouter des aliments ». Un appui long sur l'icône de l'app ouvre directement l'écran d'ajout, ce qui économise encore un tap.

Si le cahier des charges impose 5 onglets, la version du § 7.1 reste viable, à condition que Mon frigo **s'ouvre sur la recherche** (focus sur la barre) pour se distinguer clairement de l'Accueil.

Les wireframes ci-dessous conservent les noms « Accueil » et « Mon frigo » pour correspondre à la demande ; dans la recommandation à 3 onglets, ce sont les deux vues de l'onglet Frigo.

---

## 8. États : vide, chargement, erreur, hors ligne

### 8.1 États vides

| Écran | Message | Action |
|---|---|---|
| Accueil (frigo vide) | Icône `Refrigerator` au trait fin. « Votre frigo est vide. Ajoutez vos courses en quelques secondes. » | Bouton « Ajouter des aliments » |
| Accueil (rien d'urgent) | Ce n'est pas un état vide : le compteur indique « rien d'urgent ✓ » et la section « Tout va bien » est **dépliée** | — |
| Recherche sans résultat | « Aucun "beurre" dans le frigo. » | Lien « Ajouter "beurre" », qui ouvre l'ajout avec le nom pré-rempli |
| Catégorie vide | Puce non affichée (§ 3) | — |
| Historique vide | « Ce que vous consommez ou jetez apparaîtra ici. » | — |
| Panier vide (écran d'ajout) | Sous le champ, une ligne d'exemple en gris : « Astuce : "6 œufs" ou "lardons 29/10" » | — |
| Foyer à un seul membre (Réglages) | « Partagez le frigo avec votre foyer. » | « Inviter » |

### 8.2 Chargement

- **Squelettes** (*skeletons*) qui reprennent la forme exacte des cartes : cercle, deux barres, pastille à droite. Il y en a 5, sans animation de pulsation agressive (un léger miroitement, désactivé avec `prefers-reduced-motion`).
- **Cache d'abord** : on affiche immédiatement la dernière liste connue (cache du service worker ou IndexedDB), puis on synchronise en arrière-plan. Le squelette n'apparaît donc qu'au tout premier lancement.
- Les actions (cocher, ranger) sont **optimistes** : l'interface se met à jour tout de suite, sans indicateur de chargement ; en cas d'échec, on revient en arrière avec un toast.
- Pas d'indicateur de chargement plein écran, nulle part.

### 8.3 Erreurs

- **Ton** : factuel, sans jargon, sans culpabiliser. « Impossible d'enregistrer. Vérifiez votre connexion. · **Réessayer** ». Jamais de code d'erreur brut.
- **Action optimiste échouée** : l'aliment revient à son état précédent et un toast d'erreur propose « Réessayer ».
- **Échec de « Ranger »** : le panier est **conservé intact**, le bouton devient « Réessayer de ranger 8 aliments » et une ligne d'erreur s'affiche au-dessus. Aucune saisie n'est perdue.
- **Code OTP invalide ou expiré** : message sous les cases et lien « Renvoyer un code » (actif après 30 s).
- **Lien d'invitation invalide ou expiré** : « Ce lien a expiré. Demandez un nouveau lien à un membre du foyer. »
- **Session expirée** : retour à l'écran e-mail avec l'adresse pré-remplie, puis retour sur l'écran d'origine.

### 8.4 Hors ligne

- Bandeau fin et discret sous l'en-tête : « Hors ligne · les changements seront envoyés au retour du réseau ». Icône `WifiOff`, couleur neutre.
- **Lecture** : toute l'app est consultable (coquille mise en cache par le service worker, données dans IndexedDB).
- **Ajout en série** : il fonctionne entièrement hors ligne, car la base d'aliments est locale et le panier aussi. « Ranger » met l'opération **en file d'attente** : les cartes apparaissent avec une icône `CloudOff` « en attente », puis l'envoi est automatique au retour du réseau. Comme ce n'est qu'**une seule requête atomique**, c'est un argument supplémentaire pour la validation en bloc (§ 1.2.5).
- **Cocher, jeter, modifier hors ligne** : également mis en file d'attente, toujours de façon optimiste. Conflit possible si un autre membre a déjà consommé l'aliment : le dernier qui écrit gagne, sans alerte (c'est sans gravité pour un yaourt).
- **Non disponible hors ligne** : connexion, invitation, gestion des membres. Les boutons sont désactivés et un texte explique pourquoi.

---

## 9. Wireframes ASCII

### 9.1 Accueil

```
┌─────────────────────────────────────┐
│ 9:41                        ▂▄▆ ▮▮▮ │
│                                     │
│ Frigo                      🔍   ⚙   │
│ 14 aliments · 2 à consommer auj.    │
│                                     │
│ ┌─────────────────────────────────┐ │
│ │ ⧗ 3 aliments pas encore rangés  │ │
│ │                        Ranger › │ │
│ └─────────────────────────────────┘ │
│                                     │
│ ▸ Date dépassée · 1         Retirer │
│                                     │
│ AUJOURD'HUI                         │
│ ○ 🥬 Salade batavia           Auj.  │
│      Fruits & légumes · jeu. 12     │
│ ○ 🍲 Carbonara  [Plat]        Auj.  │
│      Plats préparés · jeu. 12       │
│                                     │
│ BIENTÔT                             │
│ ○ 🍗 Blancs de poulet  ×2   Demain  │
│      Viandes · ven. 13              │
│ ○ 🥛 Lait demi-écrémé         3 j   │
│      Produits laitiers · dim. 15    │
│                                     │
│ ▸ Tout va bien · 9                  │
│                                     │
├─────────────────────────────────────┤
│   ▦ Frigo      ( ＋ )     ↺ Histo.  │
│               Ajouter               │
└─────────────────────────────────────┘
```

### 9.2 Ajout en série (clavier ouvert)

```
┌─────────────────────────────────────┐
│ ✕                  3 dans le panier │
│ ┌─────────────────────────────────┐ │
│ │ yaou▏                           │ │
│ └─────────────────────────────────┘ │
│ [🥛 Yaourt nature] [🥛 Yaourt grec] │
│ [+ Ajouter « yaou »]                │
│                                     │
│ (Auto · ven. 27) Auj. Demain +3 j › │
│                                     │
│ PANIER                              │
│ 🥚 Œufs                 ×6    21 j ✕│
│ 🥓 Lardons                   29/12 ✕│
│ 🥬 Salade batavia             3 j  ✕│
│                                     │
│ ┌─────────────────────────────────┐ │
│ │       Ranger 3 aliments         │ │
│ └─────────────────────────────────┘ │
├─────────────────────────────────────┤
│ a z e r t y u i o p                 │
│  q s d f g h j k l m                │
│ ⇧  w x c v b n  ⌫                   │
│ 123  🌐   espace        [ Entrée ]  │
└─────────────────────────────────────┘
```

Note : la 1re suggestion est surlignée ; « Entrée » l'accepte. La puce de date active est entourée de parenthèses.

### 9.3 Mon frigo en mode sélection

```
┌─────────────────────────────────────┐
│ Annuler          3 sélectionnés     │
│ ┌─────────────────────────────────┐ │
│ │ 🔍 Rechercher                   │ │
│ └─────────────────────────────────┘ │
│ [Tout] [Viandes] [Laitiers] [Fru…]  │
│                                     │
│ VIANDES                             │
│ ☑ 🥓 Lardons                   2 j  │
│ ☐ 🍗 Blancs de poulet  ×2   Demain  │
│                                     │
│ PRODUITS LAITIERS                   │
│ ☑ 🥛 Crème fraîche             5 j  │
│ ☐ 🥛 Lait demi-écrémé          3 j  │
│ ☐ 🧀 Comté                    18 j  │
│                                     │
│ ÉPICERIE / AUTRE                    │
│ ☑ 📦 Pâtes fraîches            4 j  │
│                                     │
├─────────────────────────────────────┤
│  Consommé    Jeter   [Transformer   │
│                        en plat (3)] │
└─────────────────────────────────────┘
```

### 9.4 Transformer en plat

```
┌─────────────────────────────────────┐
│ ✕               Nouveau plat        │
│                                     │
│ Nom du plat                         │
│ ┌─────────────────────────────────┐ │
│ │ Carbonara▏                      │ │
│ └─────────────────────────────────┘ │
│                                     │
│ Conserver jusqu'au                  │
│ Sam. 14 déc.                        │
│ Un plat cuisiné maison se garde     │
│ 2 jours au frigo.                   │
│ [Demain] (+2 j) [+3 j] [Choisir…]   │
│                                     │
│ Ingrédients utilisés                │
│ ☑ Lardons         retirer du frigo  │
│ ☐ Crème fraîche   il en reste       │
│ ☑ Pâtes fraîches  retirer du frigo  │
│                                     │
│ ┌─────────────────────────────────┐ │
│ │ ⓘ Laissez refroidir puis rangez │ │
│ │ au frigo dans les 2 heures. En  │ │
│ │ cas de doute sur l'odeur ou     │ │
│ │ l'aspect, ne le consommez pas.  │ │
│ └─────────────────────────────────┘ │
│                                     │
│ ┌─────────────────────────────────┐ │
│ │         Créer le plat           │ │
│ └─────────────────────────────────┘ │
└─────────────────────────────────────┘
```

---

## 10. Périmètre

| Fonctionnalité | MVP | V2 | Futur | Justification |
|---|:-:|:-:|:-:|---|
| Connexion par code e-mail, foyer, invitation par lien et code | ✅ | | | Sans foyer partagé, pas de produit : le frigo est commun. |
| **Ajout en série** (autocomplétion, puces de date, panier, « Ranger ») | ✅ | | | C'est le critère de réussite n°1. |
| Base d'aliments courants avec catégorie et durée par défaut | ✅ | | | Condition de l'autocomplétion et de la date « Auto ». Environ 250 entrées, un coût de contenu raisonnable. |
| Saisie d'une ligne : « 6 œufs », « lardons 29/10 » | ✅ | | | Peu coûteuse, gagne des taps, reste invisible pour qui ne l'utilise pas. |
| Accueil par urgence avec compteur | ✅ | | | Seconde promesse du produit : savoir quoi manger. |
| Cocher consommé, jeter, annuler (toast), modifier | ✅ | | | Sans sortie d'aliments fiable, l'inventaire devient faux en une semaine. |
| **Recherche** | ✅ | | | Indispensable dès 20 aliments, et le coût est faible (filtrage côté client). |
| **Filtres par catégorie** (une seule catégorie à la fois) | ✅ | | | Peu coûteux ; la catégorie est déjà déduite. Le multi-filtre passe en V2. |
| Transformer en plat, avec règle de conservation | ✅ | | | Différenciateur du projet, et cas réel : les restes sont ce qu'on oublie le plus. |
| **Historique** (consommé, jeté, plat) avec restauration | ✅ | | | Filet de sécurité après le toast de 5 s ; coût faible car ce sont des évènements déjà enregistrés. |
| Notifications push regroupées (J-x, horaire) | ✅ | | | Sans rappel, l'app n'évite pas le gaspillage ; une notification par jour au maximum. |
| Hors ligne : lecture, ajout et actions mis en file d'attente | ✅ | | | Le réseau est faible dans une cuisine ou un parking ; la PWA doit tenir sa promesse. |
| Installation PWA (invite native ou guide iOS) | ✅ | | | Condition des notifications sur iOS. |
| **Ajout multi-lignes** (coller une liste) | | ✅ | | Réutilise le traitement de la saisie d'une ligne, mais demande une interface de correction pour les lignes ambiguës. |
| **Quantités restantes** (consommer une partie : « il reste ½ ») | | ✅ | | Utile, mais ajoute une décision à chaque coche. En MVP : une quantité indicative et une consommation entière. |
| **Zones de stockage** (frigo, congélateur, placards) | ✅ | | | Trois zones fixes. La zone est déduite de l'aliment : aucun tap de plus à la saisie. |
| **Congélateur** | ✅ | | | Changer un aliment de zone propose une nouvelle date estimée, toujours montrée avant d'enregistrer. Refusé si la date est dépassée. À la sortie : à consommer le lendemain au plus tard. |
| **Liste de courses** | | ✅ | | Complément naturel (« jeté » ou « consommé » → « racheter ? »), mais c'est un second produit avec sa propre UX. Il dilue le MVP. |
| Distinction DLC / DDM | | ✅ | | Améliore la justesse des messages (« à consommer jusqu'au » et « de préférence avant »). En MVP, le libellé neutre « Date dépassée » suffit. |
| Statistiques anti-gaspillage détaillées | | ✅ | | En MVP, la ligne de bilan de l'Historique suffit. |
| **Saisie vocale** | | | ✅ | Le clavier et les suggestions suffisent pour tenir moins d'une minute. La reconnaissance vocale web est inégale (iOS limité), et l'analyse de « deux yaourts pour mardi » est coûteuse. |
| **Scan de code-barres** (Open Food Facts) | | | ✅ | Paraît rapide mais ne l'est pas : il faut viser chaque produit, les produits frais n'ont pas de code et la DLC n'est pas dans Open Food Facts. Pour 8 aliments, c'est plus lent que l'autocomplétion. À reconsidérer couplé à une lecture de date par OCR. |
| **Suggestions de recettes** | | | ✅ | Forte valeur perçue, mais demande une base de recettes ou une IA, et une curation. Elle a du sens une fois l'inventaire fiable, donc après validation de l'usage. |
| Rôles et permissions dans le foyer | | | ✅ | Inutile pour un foyer de confiance. |

**Le MVP en une phrase :** ranger ses courses en moins d'une minute, savoir chaque jour quoi manger en premier, cocher ce qui est mangé, transformer des restes en plat daté, à plusieurs, même hors ligne.
