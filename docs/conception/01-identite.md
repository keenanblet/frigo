# 01 — Identité visuelle

Nom de travail : **Frigo** (provisoire, remplaçable sans impact technique).

## Direction artistique

**Comme un carnet de cuisine bien tenu.** On s'inspire du papier, de l'encre, de l'étiquette et des couleurs de la vraie nourriture : terracotta, ocre, sauge. On évite tout ce qui fait « startup tech » ou « généré par IA ».

Ce qu'on fait :
- Un fond papier légèrement chaud plutôt qu'un blanc pur.
- Un texte couleur encre plutôt qu'un noir pur.
- Des séparations par **filets fins** (1 px), avec très peu d'ombres.
- Une hiérarchie qui repose sur la **typographie** (taille, graisse, serif ou sans-serif), pas sur les couleurs.
- Des couleurs utilisées seulement pour donner une information, à savoir l'urgence ou un plat préparé. Le reste de l'interface est neutre.
- Des chiffres tabulaires pour les dates et les « J-3 », afin qu'ils s'alignent comme dans un registre.
- Des textes écrits comme par un humain : « Plus que 2 jours », « Rien ne presse ».

À proscrire (les marqueurs du « look IA ») :
- Dégradés, violet ou indigo, glassmorphism, halos lumineux, fonds flous.
- Icônes « sparkles » ✨, emojis dans l'interface, illustrations 3D.
- Coins arrondis à 24 px partout, grosses ombres portées, cartes qui flottent.
- Titres en dégradé, badges « AI-powered », micro-animations gratuites.

## Palette

### Mode clair

| Rôle | Token | Hex | Usage |
|---|---|---|---|
| Fond | `paper` | `#F7F5F0` | Fond de l'application |
| Surface | `surface` | `#FFFFFF` | Cartes, panneaux |
| Surface creuse | `sunken` | `#EFECE5` | Champs, puces inactives |
| Filet | `line` | `#E4E0D7` | Bordures, séparateurs |
| Texte | `ink` | `#1C1B19` | Texte principal |
| Texte secondaire | `ink-muted` | `#6B675F` | Métadonnées, catégorie |
| Accent | `accent` | `#2F5D46` | Bouton principal, focus, onglet actif (vert bouteille) |
| Urgent | `urgent` | `#B4432F` | Aujourd'hui / périmé (terracotta) |
| Bientôt | `soon` | `#8A5E0E` | J-1 à J-3 (ocre) |
| Ça va | `fresh` | `#4A6B52` | Plus de 3 jours (sauge) |
| Plat préparé | `meal` | `#3E5C76` | Badge et liseré des plats (bleu ardoise) |

Chaque couleur sémantique se décline aussi en **fond teinté** (`*-soft`), utilisé pour les pastilles et badges :
`urgent-soft #F6E4DF` · `soon-soft #F4EAD6` · `fresh-soft #E5EDE6` · `meal-soft #E3E9EF`.

Contrastes calculés (WCAG 2.1) sur le fond `paper` : `ink` ≈ 15,7:1, `ink-muted` ≈ 5,1:1, `accent` ≈ 6,9:1, `urgent` ≈ 5,1:1, `soon` ≈ 5,2:1, `fresh` ≈ 5,2:1, `meal` ≈ 6,4:1. Toutes ces paires atteignent le niveau **AA** pour le texte courant. Le texte blanc sur `accent` atteint ≈ 7,5:1.

### Mode sombre

Il suit le réglage du système. On ne veut pas d'un noir pur : on utilise un brun-noir chaud.

| Token | Hex |
|---|---|
| `paper` | `#151513` |
| `surface` | `#1E1D1A` |
| `sunken` | `#262521` |
| `line` | `#33312C` |
| `ink` | `#EDEAE3` |
| `ink-muted` | `#A19C92` |
| `accent` | `#7FB394` |
| `urgent` | `#E08A76` |
| `soon` | `#D9AE5C` |
| `fresh` | `#8FB59A` |
| `meal` | `#8FAFCB` |

## Typographie

Deux familles de polices, toutes deux chargées via `next/font/google` :
- **Newsreader** (serif) : réservée aux **titres d'écran** et aux **grands chiffres** (le compteur de l'accueil, par exemple). C'est elle qui donne le côté éditorial, « carnet », qui distingue l'application des interfaces SaaS génériques.
- **Inter** (sans-serif, avec `font-feature-settings: "cv11", "ss01", "tnum"`) : tout le reste de l'interface. Le réglage `tnum` donne des chiffres tabulaires, utiles pour les dates.

Échelle (mobile) :

| Usage | Police | Taille / interligne | Graisse |
|---|---|---|---|
| Titre d'écran | Newsreader | 28 / 32 | 500 |
| Grand chiffre | Newsreader | 44 / 44 | 400 |
| Titre de section | Inter | 13 / 16, majuscules, interlettrage +0,04em | 600 |
| Nom d'aliment | Inter | 16 / 22 | 500 |
| Corps | Inter | 15 / 22 | 400 |
| Métadonnées | Inter | 13 / 18 | 400, `ink-muted` |

Le texte de base fait au moins 16 px dans les champs de saisie, pour éviter le zoom automatique sur iOS.

## Icônes

- Lucide, avec `strokeWidth={1.75}`, en 20 px dans les listes et 22 px dans la barre de navigation.
- Toujours de la couleur du texte (`currentColor`), jamais colorées, sauf l'icône d'urgence dans un badge.
- Un nombre réduit d'icônes : `Check`, `Plus`, `ChefHat` (plat préparé), `Clock`, `History`, `Settings`, `Search`, `Undo2`, `Trash2`, `Users`.

## Formes, espacements, mouvement

- **Rayons** : 10 px pour les cartes, 8 px pour les champs et boutons, 999 px pour les puces de date et le bouton Ajouter.
- **Ombres** : aucune sur les cartes (seulement un filet `line`). Une seule ombre très douce pour les feuilles qui s'ouvrent par le bas et le toast : `0 8px 24px -12px rgb(28 27 25 / .18)`.
- **Espacements** : grille de 4 px, marges d'écran de 20 px, 8 px entre deux cartes, 28 px entre deux sections.
- **Zones tactiles** : au moins 44 × 44 px.
- **Mouvement** : courbe `cubic-bezier(.2,.8,.2,1)`, durées de 160 ms pour les micro-interactions et de 240 ms pour les feuilles.
  - Quand on coche un aliment : le cercle se remplit, le nom est barré pendant 150 ms, puis la carte se replie en hauteur et en opacité pendant 220 ms.
  - Le réglage `prefers-reduced-motion` est respecté : la carte disparaît alors sans animation.

## Cartes d'aliments

- Une carte blanche avec un filet fin.
- À gauche, un **cercle à cocher** de 22 px.
- Au centre, le nom de l'aliment, avec en dessous la catégorie et la date.
- À droite, une **pastille de jours restants** (« Auj. », « 2 j », « 12 j ») en texte coloré sur fond `*-soft`.
- Un plat préparé a un **liseré gauche de 3 px** en `meal` et une petite icône `ChefHat`.
- La couleur n'est jamais le seul indicateur : la pastille porte toujours un texte.

## Logo et icône d'application

- **Logotype** : « frigo » en minuscules, en Newsreader de graisse 500, interlettrage −0,01em, couleur `ink`.
- **Icône d'application** : un carré de fond `accent` (vert bouteille). Dessus, en `paper`, un rectangle vertical à coins arrondis (la porte du frigo) avec un court trait horizontal (la poignée). Pas de dégradé, pas de reflet. Ce motif est volontairement simple pour rester lisible à 48 px.

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="#2F5D46"/>
  <rect x="166" y="96" width="180" height="320" rx="28" fill="none" stroke="#F7F5F0" stroke-width="28"/>
  <line x1="166" y1="218" x2="346" y2="218" stroke="#F7F5F0" stroke-width="20"/>
  <line x1="306" y1="140" x2="306" y2="180" stroke="#F7F5F0" stroke-width="20" stroke-linecap="round"/>
</svg>
```

## Tokens Tailwind v4

```css
@import "tailwindcss";

@theme {
  --font-sans: var(--font-inter), ui-sans-serif, system-ui, sans-serif;
  --font-serif: var(--font-newsreader), ui-serif, Georgia, serif;

  --color-paper: #F7F5F0;
  --color-surface: #FFFFFF;
  --color-sunken: #EFECE5;
  --color-line: #E4E0D7;
  --color-ink: #1C1B19;
  --color-ink-muted: #6B675F;
  --color-accent: #2F5D46;
  --color-urgent: #B4432F;
  --color-urgent-soft: #F6E4DF;
  --color-soon: #8A5E0E;
  --color-soon-soft: #F4EAD6;
  --color-fresh: #4A6B52;
  --color-fresh-soft: #E5EDE6;
  --color-meal: #3E5C76;
  --color-meal-soft: #E3E9EF;

  --radius-card: 10px;
  --radius-control: 8px;
  --ease-out-soft: cubic-bezier(.2, .8, .2, 1);
}

@media (prefers-color-scheme: dark) {
  :root {
    --color-paper: #151513;
    --color-surface: #1E1D1A;
    --color-sunken: #262521;
    --color-line: #33312C;
    --color-ink: #EDEAE3;
    --color-ink-muted: #A19C92;
    --color-accent: #7FB394;
    --color-urgent: #E08A76;
    --color-urgent-soft: #3A221D;
    --color-soon: #D9AE5C;
    --color-soon-soft: #352A17;
    --color-fresh: #8FB59A;
    --color-fresh-soft: #1F2B22;
    --color-meal: #8FAFCB;
    --color-meal-soft: #1E2731;
  }
}
```
