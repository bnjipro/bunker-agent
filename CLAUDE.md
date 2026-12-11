# Bunker Agent

Jeu de tir à la première personne original dans le navigateur, ambiance agent secret
années 90 : graphismes low-poly, textures en gros pixels, rendu en basse résolution.

## Stack
- HTML + CSS + JavaScript (modules ES), **aucune installation, pas de npm**.
- Three.js 0.170.0 chargé depuis le CDN jsDelivr via une *import map* dans `index.html`
  (`import * as THREE from 'three'`).

## Fichiers
- `index.html` : page, import map, viseur, écran de départ / pause, message d'erreur si le module ne démarre pas.
- `style.css` : plein écran, rendu pixelisé (`image-rendering: pixelated`), viseur, écran « dossier top secret ».
- `niveau.js` : **la carte** (grille de caractères `CARTE`, légende en commentaire en haut du fichier),
  `TAILLE_CASE` (4 m), `HAUTEUR_MUR`, et `lireCarte()` qui analyse la grille. Aucun lien avec Three.js.
- `jeu.js` : tout le reste (rendu, construction du niveau, textures, collisions, contrôles, arme, tir, neige, boucle).
- `gardes.js` : les gardes (modèle, ronde, vision, poursuite, tir, blessures, chute). Réglages en haut
  (dégâts, précision, cadence, vitesse, distance et angle de vue…). Reçoit un « contexte » de `jeu.js`
  (`deplacerEntite`, `ligneDeVue`, `blesserJoueur`, `gardeMort`…) et renvoie `{ gardes, meshes, boites,
  mettreAJour, toucher, entendre, reinitialiser, restants }`.
- `mission.js` : la mission « Bunker Blanc » : tables + dossiers (`F`), sortie (`S`), objectifs en haut à gauche,
  messages, invite « E Ramasser », note de fin (`noter`) et meilleur temps (`localStorage`, clé
  `bunkerAgent.meilleurTemps`). Réglages en haut (distance de ramassage, rayon de sortie, seuils des notes).
- `son.js` : tous les sons, **fabriqués par le code** avec Web Audio (bruit blanc filtré + oscillateurs),
  aucun fichier audio. Fonctions : `demarrerSon`, `basculerSon`, `ambiance`, `tir`, `clicVide`,
  `recharger`, `impact(matiere, distance)`, `pas(surface, course)`.

## Lancer le jeu
Le double-clic sur `index.html` ne marche pas (modules ES bloqués en `file://`) :

```sh
cd ~/Projets/bunker-agent
python3 -m http.server 8000
# puis ouvrir http://localhost:8000
```

## État actuel (étape 1 : niveau « bunker dans la neige »)
- Extérieur enneigé entouré de rochers (`M`), sapins, caisses, barils, neige qui tombe.
- Bunker en béton : couloir d'entrée, couloir principal, 4 salles (armurerie, salle de contrôle,
  entrepôt, dortoir), portes ouvertes, caisses, lampes au plafond (PointLight).
- **Dedans / dehors est détecté automatiquement** par `lireCarte()` : remplissage depuis la case `P`,
  arrêté par `#`, `M` et `D`. Ce qui n'est pas atteint est dans le bunker (toit, sol en béton, pas de neige).
- Portes `D` : placées dans un mur ; l'orientation est déduite des murs voisins. Montants + linteau +
  battant ouvert (tous avec collision).
- Contrôles : clic → verrouillage du pointeur ; souris pour regarder ; `e.code` KeyW/KeyA/KeyS/KeyD
  (= Z Q S D sur AZERTY, W A S D sur QWERTY) + flèches ; Maj pour courir ; Échap = pause.
- Collisions : chaque obstacle est un rectangle vu du dessus, rangé par case (`obstaclesParCase`).
  Le joueur est un carré de côté `2 × RAYON_JOUEUR`, résolu axe par axe (glisse le long des murs).
  Une `MARGE` évite les erreurs d'arrondi (sinon le joueur pouvait traverser un mur).
- Arme (pistolet à silencieux + main + manche de smoking) dessinée dans une 2e scène (`sceneArme`)
  après `clearDepth()` : elle ne rentre jamais dans les murs. Balancement selon les pas.
- Neige : `Points` dans un carré de ±`ZONE_NEIGE` m qui suit le joueur ; les flocons disparaissent
  sur le toit du bunker. Brouillard et lumière ambiante s'assombrissent quand on entre.
- Décor aléatoire mais **déterministe** (`creerHasard(1990)`) : même placement à chaque chargement.

## Étape 2 : tir et son
- Clic gauche = tirer (seulement souris capturée), `R` = recharger, `M` = couper le son
  (`e.key`, donc la lettre imprimée, quel que soit le clavier).
- Pistolet : chargeur de `CHARGEUR` (7) balles, réserve `RESERVE_DEPART` (70), `CADENCE` minimale entre deux tirs,
  rechargement automatique si on tire à vide. Munitions affichées en bas à gauche (`majHud`).
- Le tir lance un rayon depuis le centre de l'écran (`Raycaster`) sur `cibles` (tous les meshes du décor,
  collectés après la construction). À l'impact : trou de balle (réserve de `NB_IMPACTS` traces recyclées,
  sauf sur la neige et les sapins), éclats de la couleur de la matière, son selon la matière.
- La matière vient du matériau touché (table `MATIERES` : béton, bois, métal, neige, sapin, rocher, verre).
  Tirer sur un néon le casse et éteint sa lumière (`tube.userData.lumiere`).
- Effets : recul de l'arme, éclair au bout du silencieux (`flash`, dans `sceneArme`), lueur `lumiereTir`
  (toujours présente, intensité 0 au repos : ajouter/retirer une lumière ferait recompiler les shaders).
- Ambiance sonore : vent dehors (rafales), bourdonnement des néons dedans, pas qui crissent dans la neige
  ou claquent sur le béton.
- Le navigateur n'autorise le son qu'après un clic : `son.demarrerSon()` est appelé au clic sur l'écran de départ.

## Étape 3 : combat
- 8 gardes, placés avec la lettre `G` dans `niveau.js`. Ronde automatique : la plus longue ligne droite libre
  autour de leur case (`calculerRonde`, max `LONGUEUR_RONDE` cases de chaque côté, arrêt aux portes).
- États d'un garde : `patrouille` → `combat` (te voit : se tourne, attend `TEMPS_REACTION`, tire) →
  `recherche` (t'a perdu de vue ou t'a entendu : plus court chemin sur la grille, `chemin()`) → `fouille`
  (regarde autour) → `retour` (rejoint sa ronde) ; et `mort`.
- Vision : distance `VUE_MAX`, angle `CHAMP_VUE`, et `ligneDeVue()` (jeu.js) qui parcourt les cases traversées
  et teste les obstacles (murs, montants de porte, caisses, sapins…) : on ne voit pas à travers les murs.
  Un garde qui te repère alerte ceux à moins de `RAYON_ALERTE` ; ton tir s'entend à `ENTENDRE_TIR` m.
- Tir des gardes : chance de toucher `PRECISION_GARDE`, qui baisse avec la distance et si tu cours ;
  traceur jaune + éclair + son ; `DEGATS_GARDE` par balle.
- Les gardes ont `VIE_GARDE` = 2 ; corps = 1, tête = 2 (zone dans `userData.zone` de chaque mesh,
  le garde dans `userData.garde`). Touchés : recul + passage en combat. Morts : chute en arrière
  (ou en avant si touchés de dos), animée dans `animerMort`.
- Joueur : `VIE_JOUEUR` = 100, barre en bas à gauche, écran rouge (`#degats`), caméra qui tombe à la mort.
  Compteur « Gardes restants » en haut. Écran de fin `#ecranFin` (échouée / réussie) + « Rejouer »
  → `reinitialiser()` remet tout en place sans recharger la page.
- En pause (souris libérée), les gardes sont figés.

## Étape 4 : mission
- Briefing au chargement (`#briefing` dans `#ecran`) : seul le bouton « Commencer » lance la partie
  (`partie.demarree`), ensuite le même écran sert de pause (`#pause`).
- 3 dossiers `F` sur des tables (obstacle `basse` : bloque le passage, pas la vue des gardes ; `F` est aussi
  bloquant pour les chemins des gardes). `E` (via `e.key`) ramasse le dossier regardé à moins de
  `DISTANCE_RAMASSAGE` m.
- Victoire = tous les gardes morts + 3 dossiers, puis atteindre la case `S` (devant la porte d'entrée) : colonne de
  lumière verte, `PointLight` (déjà dans la scène, intensité 0 avant), panneau SORTIE allumé au-dessus de la porte voisine.
- Stats : `partie.temps` (pauses non comptées), `partie.tirs`, `partie.reussis` (balles qui touchent un garde vivant)
  → écran « Mission réussie » : temps, meilleur temps, précision, note (Agent / Agent secret / Agent 00).

## Conventions
- Code et commentaires en français.
- Réglages (vitesses, sensibilité, `ECHELLE_RENDU`, neige, couleurs) en haut de `jeu.js`.
- `window.__jeu` pour le débogage : `__jeu.placer(col, ligne, angleDegrés)`, `__jeu.joueur`,
  `__jeu.partie.active`, `__jeu.touches` (un `Set` de codes de touches, utile pour simuler des appuis),
  `__jeu.gardes`, `__jeu.mission`, `__jeu.finirMission(victoire)`, `__jeu.blesserJoueur(n)`, `__jeu.reinitialiser()`, `__jeu.ligneDeVue(x1, z1, x2, z2)`.

## Pistes pour la suite
Munitions et trousses de soin à ramasser, portes qui s'ouvrent, barils qui explosent, plusieurs missions,
niveaux de difficulté, gardes qui se mettent à couvert.
