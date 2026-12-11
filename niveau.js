// =====================================================================
//  niveau.js — la carte du niveau « Bunker dans la neige »
// ---------------------------------------------------------------------
//  Chaque caractère de la grille = une case de TAILLE_CASE × TAILLE_CASE
//  mètres. Le haut de la grille est le nord. Le joueur part de la case P
//  et regarde vers le nord (vers le haut de la grille).
//
//  Légende :
//    #  mur de béton du bunker
//    M  rochers / falaise (bord infranchissable de la carte)
//    D  porte ouverte : à placer DANS un mur, entre deux '#'
//       (alignés à gauche/droite ou en haut/en bas)
//    .  sol en béton (intérieur)
//    (espace)  neige (extérieur)
//    C  caisse        B  baril        T  sapin
//    L  lampe au plafond (éclaire la salle)
//    P  départ du joueur (une seule case P)
//    G  garde (il fait sa ronde en ligne droite, dans la direction la plus
//       longue libre autour de lui, jusqu'à 4 cases de chaque côté)
//    F  dossier secret posé sur une table (il en faut 3 pour la mission)
//    S  sortie : s'allume quand tous les objectifs sont remplis
//       (de préférence juste devant une porte : le panneau SORTIE
//        s'affiche au-dessus de cette porte)
//
//  Pas besoin d'indiquer ce qui est « dedans » : le jeu le détecte seul.
//  Tout ce que l'on peut atteindre depuis P sans franchir de mur ni de
//  porte est dehors (ciel, neige qui tombe) ; le reste est dans le bunker
//  (plafond, sol en béton).
//
//  Garde des lignes de même longueur (sinon elles sont complétées par M).
// =====================================================================

export const TAILLE_CASE = 4;     // mètres par case
export const HAUTEUR_MUR = 3.5;   // hauteur sous plafond, en mètres

export const CARTE = [
  'MMMMMMMMMMMMMMMMMMMMMMMMM',
  'MM ################### TM',
  'MM #C..CC#C........FB#  M',
  'MMT#..L..#...L..G..L.#T M',
  'MM #.G...#..CC.....BB#  M',
  'MM #C...C#..........C# TM',
  'MM ###D#####D#####D###  M',
  'MMT#..L..G..L.....L..#  M',
  'MM ####D####D####D####T M',
  'MM #CC....C#.#.......#  M',
  'MM #CF.L.CC#L#...L...# TM',
  'MMT#C.C.GCC#G#C..G..C#  M',
  'MM #CC..CCC#.#CC..FBB#  M',
  'MM #########D#########T M',
  'M     T G   S   G  T    M',
  'M  T       C  C      T  M',
  'M     B   CC           TM',
  'M T                T    M',
  'M      T          B   T M',
  'M   T          T        M',
  'M        T            T M',
  'M T                 T   M',
  'M     T     P     T     M',
  'M  T     T     T    T   M',
  'MMMMMMMMMMMMMMMMMMMMMMMMM',
];

// Caractères qui arrêtent la détection de l'extérieur
const FERME = new Set(['#', 'M', 'D']);

// Lit la grille et renvoie tout ce dont le jeu a besoin pour construire le niveau.
export function lireCarte(carte = CARTE) {
  const hauteur = carte.length;
  const largeur = Math.max(...carte.map((ligne) => ligne.length));
  carte.forEach((ligne, i) => {
    if (ligne.length !== largeur) {
      console.warn(`niveau.js : la ligne ${i} fait ${ligne.length} caractères au lieu de ${largeur} (complétée par M).`);
    }
  });
  const cases = carte.map((ligne) => ligne.padEnd(largeur, 'M').split(''));

  // Case de départ et gardes (leur case redevient du sol)
  let depart = null, sortie = null;
  const gardes = [], dossiers = [];
  cases.forEach((ligne, l) => ligne.forEach((ch, c) => {
    if (ch === 'P') { depart = { col: c, ligne: l }; ligne[c] = ' '; }
    if (ch === 'G') { gardes.push({ col: c, ligne: l }); ligne[c] = '.'; }
    if (ch === 'S') { sortie = { col: c, ligne: l }; ligne[c] = ' '; }
    if (ch === 'F') dossiers.push({ col: c, ligne: l });   // reste 'F' : la table bloque le passage
  }));
  if (!depart) throw new Error('niveau.js : il manque la case P (départ du joueur).');
  if (!sortie) {
    console.warn('niveau.js : pas de case S (sortie) : la sortie sera au point de départ.');
    sortie = { ...depart };
  }

  const dansGrille = (c, l) => c >= 0 && l >= 0 && c < largeur && l < hauteur;
  const lettre = (c, l) => (dansGrille(c, l) ? cases[l][c] : 'M');

  // Remplissage depuis P : tout ce qui est atteint est « dehors »
  const exterieur = cases.map((ligne) => ligne.map(() => false));
  const pile = [[depart.col, depart.ligne]];
  while (pile.length) {
    const [c, l] = pile.pop();
    if (!dansGrille(c, l) || exterieur[l][c] || FERME.has(cases[l][c])) continue;
    exterieur[l][c] = true;
    pile.push([c + 1, l], [c - 1, l], [c, l + 1], [c, l - 1]);
  }

  return {
    largeur,
    hauteur,
    cases,
    depart,
    gardes,
    dossiers,
    sortie,
    lettre,
    // Murs, portes et salles du bunker (tout ce qui a un toit)
    dansBunker: (c, l) => dansGrille(c, l) && !exterieur[l][c] && cases[l][c] !== 'M',
    estSolide: (c, l) => lettre(c, l) === '#' || lettre(c, l) === 'M',
  };
}
