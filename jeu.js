// =====================================================================
//  Bunker Agent — jeu de tir à la première personne, style années 90
//  jeu.js : scène, construction du niveau, contrôles, collisions, arme, tir,
//           vie du joueur, écrans de fin (les gardes sont dans gardes.js)
// =====================================================================
import * as THREE from 'three';
import { CARTE, TAILLE_CASE as C, HAUTEUR_MUR as H, lireCarte } from './niveau.js';
import * as son from './son.js';
import { creerGardes } from './gardes.js';
import { creerMission, formaterTemps, noter, lireRecord, enregistrerTemps } from './mission.js';

// ------------------------------- Réglages -----------------------------
const VITESSE_MARCHE = 4.2;      // m/s
const VITESSE_COURSE = 7.5;      // m/s avec Maj
const REACTIVITE = 12;           // accélération / freinage (plus grand = plus sec)
const SENSIBILITE_SOURIS = 0.0022;
const RAYON_JOUEUR = 0.4;        // taille du joueur pour les collisions
const HAUTEUR_YEUX = 1.65;
const CHAMP_VISION = 70;         // degrés
const ECHELLE_RENDU = 0.6;       // < 1 : rendu en basse résolution (gros pixels)
const HAUTEUR_PORTE = 2.6;
const LARGEUR_PORTE = 2;
const NB_FLOCONS = 3000;
const ZONE_NEIGE = 24;           // les flocons tombent dans un carré de ±24 m autour du joueur
const HAUT_NEIGE = 18;           // hauteur d'où tombent les flocons
const VENT = 0.6;                // dérive des flocons (m/s)
const COULEUR_CIEL = new THREE.Color(0xc3ccd6);
const COULEUR_DEDANS = new THREE.Color(0x3a3f46);   // brouillard dans le bunker
// Arme
const CHARGEUR = 7;              // balles par chargeur
const RESERVE_DEPART = 70;       // balles de rechange au départ
const CADENCE = 0.18;            // secondes minimum entre deux tirs
const DUREE_RECHARGE = 1.3;      // secondes
const PORTEE_TIR = 120;          // mètres
const NB_IMPACTS = 80;           // traces de balles gardées sur les murs (les plus anciennes disparaissent)
const ENTENDRE_TIR = 8;          // les gardes à moins de 8 m entendent ton tir (même silencieux)
// Joueur
const VIE_JOUEUR = 100;
// (dégâts, précision, vitesse et vision des gardes : en haut de gardes.js)

// ------------------------------- Niveau -------------------------------
const niveau = lireCarte(CARTE);
const centre = (i) => (i + 0.5) * C;               // centre d'une case (col → x, ligne → z)
const caseDe = (v) => Math.floor(v / C);           // position → numéro de case

// Hasard déterministe : le décor est le même à chaque chargement
function creerHasard(graine) {
  return () => {
    graine = (graine + 0x6d2b79f5) | 0;
    let t = Math.imul(graine ^ (graine >>> 15), 1 | graine);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hasard = creerHasard(1990);
const hasardTex = creerHasard(7);
const entre = (a, b) => a + (b - a) * hasard();

// ------------------------------- Rendu --------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: false });
renderer.setPixelRatio(ECHELLE_RENDU);
renderer.setSize(innerWidth, innerHeight);
renderer.autoClear = false;                         // on dessine la scène puis l'arme par-dessus
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.BasicShadowMap;     // ombres nettes, sans flou
renderer.domElement.id = 'jeu';
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.background = COULEUR_CIEL.clone();
scene.fog = new THREE.Fog(COULEUR_CIEL, 8, 65);

const camera = new THREE.PerspectiveCamera(CHAMP_VISION, innerWidth / innerHeight, 0.05, 200);
camera.rotation.order = 'YXZ';                      // lacet (gauche/droite) puis tangage (haut/bas)

// Lumières
const ciel = new THREE.HemisphereLight(0xe4ecf5, 0x6b6660, 1.1);
scene.add(ciel);
const soleil = new THREE.DirectionalLight(0xfff1de, 1.6);
const largeurMonde = niveau.largeur * C, profondeurMonde = niveau.hauteur * C;
soleil.position.set(largeurMonde / 2 - 30, 60, profondeurMonde / 2 + 25);
soleil.target.position.set(largeurMonde / 2, 0, profondeurMonde / 2);
soleil.castShadow = true;
soleil.shadow.mapSize.set(2048, 2048);
const demiOmbre = Math.max(largeurMonde, profondeurMonde) * 0.75;
Object.assign(soleil.shadow.camera, { left: -demiOmbre, right: demiOmbre, top: demiOmbre, bottom: -demiOmbre, near: 1, far: 200 });
soleil.shadow.bias = -0.001;
scene.add(soleil, soleil.target);

// ------------------------- Textures « pixel » -------------------------
function textureCanvas(taille, dessiner) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = taille;
  const g = cv.getContext('2d');
  dessiner(g, taille);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;               // pas de lissage : pixels visibles
  t.minFilter = THREE.NearestMipmapLinearFilter;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// Remplit la texture d'une couleur avec un léger grain
function grain(g, taille, [r, v, b], amplitude) {
  const img = g.createImageData(taille, taille);
  for (let i = 0; i < taille * taille; i++) {
    const n = (hasardTex() - 0.5) * 2 * amplitude;
    img.data[i * 4] = r + n;
    img.data[i * 4 + 1] = v + n;
    img.data[i * 4 + 2] = b + n;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
}

const texBeton = textureCanvas(32, (g, t) => {
  grain(g, t, [124, 124, 119], 9);
  g.fillStyle = 'rgba(0,0,0,0.28)';                // joints des panneaux de béton
  g.fillRect(0, 15, t, 1);
  g.fillRect(10, 0, 1, 15);
  g.fillRect(24, 16, 1, 16);
  g.fillStyle = 'rgba(55,45,35,0.18)';              // coulures
  for (let i = 0; i < 5; i++) g.fillRect(Math.floor(hasardTex() * t), 16, 1, 4 + Math.floor(hasardTex() * 10));
  g.fillStyle = 'rgba(40,45,40,0.5)';               // bande sombre en bas du mur
  g.fillRect(0, 29, t, 3);
});

const texSol = textureCanvas(32, (g, t) => {
  grain(g, t, [84, 86, 88], 7);
  g.fillStyle = 'rgba(0,0,0,0.4)';
  g.fillRect(0, 0, t, 1); g.fillRect(0, 0, 1, t);
  g.fillRect(0, 16, t, 1); g.fillRect(16, 0, 1, t);
});

const texNeige = textureCanvas(64, (g, t) => grain(g, t, [234, 239, 245], 6));
texNeige.repeat.set(largeurMonde / 4, profondeurMonde / 4);

function texCaisse(base, fonce) {
  return textureCanvas(32, (g, t) => {
    grain(g, t, base, 12);
    g.fillStyle = fonce;
    g.fillRect(0, 0, t, 3); g.fillRect(0, t - 3, t, 3);   // cadre
    g.fillRect(0, 0, 3, t); g.fillRect(t - 3, 0, 3, t);
    g.fillRect(3, 11, t - 6, 1); g.fillRect(3, 21, t - 6, 1); // planches
    for (let i = 3; i < t - 4; i++) g.fillRect(i, t - 2 - i, 2, 2); // traverse en diagonale
  });
}

const texPorte = textureCanvas(32, (g, t) => {
  grain(g, t, [92, 102, 94], 6);
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.fillRect(0, 0, t, 2); g.fillRect(0, t - 2, t, 2); g.fillRect(0, 0, 2, t); g.fillRect(t - 2, 0, 2, t);
  g.fillStyle = '#c8b04a';                          // bande jaune et noire
  for (let x = 0; x < t; x += 8) { g.fillRect(x, 24, 4, 4); }
  g.fillStyle = '#2a2a2a';
  for (let x = 4; x < t; x += 8) { g.fillRect(x, 24, 4, 4); }
  g.fillStyle = 'rgba(255,255,255,0.25)';           // rivets
  for (const [x, y] of [[5, 5], [26, 5], [5, 19], [26, 19]]) g.fillRect(x, y, 1, 1);
});

// ------------------------------ Matériaux -----------------------------
const mat = {
  beton: new THREE.MeshLambertMaterial({ map: texBeton }),
  plafond: new THREE.MeshLambertMaterial({ map: texBeton, color: 0x8c8c8c }),
  toitNeige: new THREE.MeshLambertMaterial({ color: 0xeef2f7 }),
  sol: new THREE.MeshLambertMaterial({ map: texSol }),
  neige: new THREE.MeshLambertMaterial({ map: texNeige }),
  caisseBois: new THREE.MeshLambertMaterial({ map: texCaisse([150, 108, 62], '#5a3c1e') }),
  caisseVerte: new THREE.MeshLambertMaterial({ map: texCaisse([94, 106, 66], '#3a4228') }),
  porte: new THREE.MeshLambertMaterial({ map: texPorte }),
  baril: new THREE.MeshLambertMaterial({ color: 0x7c2c1e, flatShading: true }),
  cerclage: new THREE.MeshLambertMaterial({ color: 0x3a1a14, flatShading: true }),
  tronc: new THREE.MeshLambertMaterial({ color: 0x5b3d26, flatShading: true }),
  sapin: new THREE.MeshLambertMaterial({ color: 0x2c4a36, flatShading: true }),
  neigeSapin: new THREE.MeshLambertMaterial({ color: 0xf2f5f9, flatShading: true }),
  rocher: new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }),
  lampe: new THREE.MeshBasicMaterial({ color: 0xfff4d6 }),
  supportLampe: new THREE.MeshLambertMaterial({ color: 0x3b3e42 }),
};

// Matière de chaque matériau : choisit le son et les éclats à l'impact d'une balle
const MATIERES = new Map([
  [mat.beton, 'beton'], [mat.plafond, 'beton'], [mat.sol, 'beton'],
  [mat.toitNeige, 'neige'], [mat.neige, 'neige'],
  [mat.caisseBois, 'bois'], [mat.caisseVerte, 'bois'], [mat.tronc, 'bois'],
  [mat.porte, 'metal'], [mat.baril, 'metal'], [mat.cerclage, 'metal'], [mat.supportLampe, 'metal'],
  [mat.sapin, 'sapin'], [mat.neigeSapin, 'sapin'], [mat.rocher, 'rocher'], [mat.lampe, 'verre'],
]);
mat.lampeCassee = new THREE.MeshLambertMaterial({ color: 0x2a2a2a });
MATIERES.set(mat.lampeCassee, 'metal');

// ------------------------------ Collisions ----------------------------
// Chaque obstacle est un rectangle vu du dessus. On les range par case pour
// ne tester que ceux qui sont autour du joueur.
const obstaclesParCase = Array.from({ length: niveau.largeur * niveau.hauteur }, () => []);

// basse = true : bloque le passage mais pas la vue (une table)
function ajouterObstacle(x, z, demiX, demiZ, basse = false) {
  const b = { minX: x - demiX, maxX: x + demiX, minZ: z - demiZ, maxZ: z + demiZ, basse };
  for (let l = caseDe(b.minZ); l <= caseDe(b.maxZ - 1e-6); l++) {
    for (let c = caseDe(b.minX); c <= caseDe(b.maxX - 1e-6); c++) {
      if (c >= 0 && l >= 0 && c < niveau.largeur && l < niveau.hauteur) {
        obstaclesParCase[l * niveau.largeur + c].push(b);
      }
    }
  }
}

function obstaclesAutour(x, z) {
  const liste = [];
  const c0 = caseDe(x), l0 = caseDe(z);
  for (let l = l0 - 1; l <= l0 + 1; l++) {
    for (let c = c0 - 1; c <= c0 + 1; c++) {
      if (c >= 0 && l >= 0 && c < niveau.largeur && l < niveau.hauteur) {
        liste.push(...obstaclesParCase[l * niveau.largeur + c]);
      }
    }
  }
  return liste;
}

// --------------------------- Construction -----------------------------
function piece(l, h, p, materiau, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(l, h, p), materiau);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  scene.add(m);
  return m;
}

// Beaucoup d'objets identiques (murs, toits, sols) : un seul InstancedMesh chacun
function instances(geo, materiau, positions, ombre = true) {
  const m = new THREE.InstancedMesh(geo, materiau, positions.length);
  const matrice = new THREE.Matrix4();
  positions.forEach(([x, y, z], i) => m.setMatrixAt(i, matrice.makeTranslation(x, y, z)));
  m.castShadow = ombre;
  m.receiveShadow = true;
  scene.add(m);
  return m;
}

function creerPorte(c, l) {
  const x = centre(c), z = centre(l);
  // Passage nord-sud si les murs sont à gauche et à droite
  const nordSud = niveau.estSolide(c - 1, l) && niveau.estSolide(c + 1, l)
    ? true
    : !(niveau.estSolide(c, l - 1) && niveau.estSolide(c, l + 1));
  const j = (C - LARGEUR_PORTE) / 2;                // épaisseur des montants
  const hl = H - HAUTEUR_PORTE;                     // hauteur du linteau
  const ep = 0.12;                                  // épaisseur du battant
  const hb = HAUTEUR_PORTE - 0.06;

  for (const s of [-1, 1]) {
    const d = s * (C / 2 - j / 2);
    if (nordSud) { piece(j, H, C, mat.beton, x + d, H / 2, z); ajouterObstacle(x + d, z, j / 2, C / 2); }
    else { piece(C, H, j, mat.beton, x, H / 2, z + d); ajouterObstacle(x, z + d, C / 2, j / 2); }
  }
  if (nordSud) {
    piece(LARGEUR_PORTE, hl, C, mat.plafond, x, HAUTEUR_PORTE + hl / 2, z);
    // Battant grand ouvert, plaqué contre le montant ouest
    const bx = x - LARGEUR_PORTE / 2 + ep / 2, bz = z + C / 2 - LARGEUR_PORTE / 2;
    piece(ep, hb, LARGEUR_PORTE, mat.porte, bx, hb / 2, bz);
    ajouterObstacle(bx, bz, ep / 2, LARGEUR_PORTE / 2);
  } else {
    piece(C, hl, LARGEUR_PORTE, mat.plafond, x, HAUTEUR_PORTE + hl / 2, z);
    const bx = x + C / 2 - LARGEUR_PORTE / 2, bz = z - LARGEUR_PORTE / 2 + ep / 2;
    piece(LARGEUR_PORTE, hb, ep, mat.porte, bx, hb / 2, bz);
    ajouterObstacle(bx, bz, LARGEUR_PORTE / 2, ep / 2);
  }
}

function creerCaisse(x, z) {
  const t = entre(1.3, 1.9);
  const m = hasard() < 0.55 ? mat.caisseBois : mat.caisseVerte;
  const ox = x + entre(-0.6, 0.6), oz = z + entre(-0.6, 0.6);
  piece(t, t, t, m, ox, t / 2, oz);
  ajouterObstacle(ox, oz, t / 2, t / 2);
  if (hasard() < 0.4) {                             // parfois une 2e caisse posée dessus
    const t2 = t * entre(0.6, 0.85);
    const dessus = piece(t2, t2, t2, m, ox + entre(-0.15, 0.15), t + t2 / 2, oz + entre(-0.15, 0.15));
    dessus.rotation.y = entre(-0.5, 0.5);
  }
}

const geoBaril = new THREE.CylinderGeometry(0.45, 0.45, 1.25, 10);
const geoCerclage = new THREE.CylinderGeometry(0.47, 0.47, 0.07, 10);
function creerBaril(x, z) {
  const g = new THREE.Group();
  const corps = new THREE.Mesh(geoBaril, mat.baril);
  corps.position.y = 0.625;
  g.add(corps);
  for (const y of [0.35, 0.9]) {
    const cercle = new THREE.Mesh(geoCerclage, mat.cerclage);
    cercle.position.y = y;
    g.add(cercle);
  }
  g.traverse((o) => { o.castShadow = o.receiveShadow = true; });
  const ox = x + entre(-1, 1), oz = z + entre(-1, 1);
  g.position.set(ox, 0, oz);
  scene.add(g);
  ajouterObstacle(ox, oz, 0.45, 0.45);
}

const geoTronc = new THREE.CylinderGeometry(0.18, 0.25, 1.4, 6);
const geoCone = new THREE.ConeGeometry(1, 1, 7);
function creerSapin(x, z) {
  const g = new THREE.Group();
  const tronc = new THREE.Mesh(geoTronc, mat.tronc);
  tronc.position.y = 0.7;
  g.add(tronc);
  // 3 étages de cônes, chacun avec un chapeau de neige
  [[1.7, 2.0, 1.1], [1.3, 1.7, 2.2], [0.85, 1.5, 3.2]].forEach(([r, h, y]) => {
    const cone = new THREE.Mesh(geoCone, mat.sapin);
    cone.scale.set(r, h, r);
    cone.position.y = y + h / 2;
    const neige = new THREE.Mesh(geoCone, mat.neigeSapin);
    neige.scale.set(r * 0.55, h * 0.45, r * 0.55);
    neige.position.y = y + h - h * 0.45 / 2 + 0.02;
    g.add(cone, neige);
  });
  g.traverse((o) => { o.castShadow = true; o.receiveShadow = true; });
  const echelle = entre(0.8, 1.35);
  g.scale.setScalar(echelle);
  g.rotation.y = entre(0, Math.PI * 2);
  const ox = x + entre(-0.8, 0.8), oz = z + entre(-0.8, 0.8);
  g.position.set(ox, 0, oz);
  scene.add(g);
  ajouterObstacle(ox, oz, 0.5, 0.5);
}

// Rocher low-poly : dodécaèdre déformé, faces du dessus blanches (neige)
const geoRocher = new THREE.DodecahedronGeometry(1, 0);
{
  const n = geoRocher.attributes.normal;
  const couleurs = [];
  for (let i = 0; i < n.count; i++) {
    const v = 0.44 + (Math.floor(i / 9) % 3) * 0.04;
    if (n.getY(i) > 0.5) couleurs.push(0.92, 0.94, 0.97);
    else couleurs.push(v, v * 1.01, v * 1.06);
  }
  geoRocher.setAttribute('color', new THREE.Float32BufferAttribute(couleurs, 3));
}
function creerRocher(x, z) {
  const r = new THREE.Mesh(geoRocher, mat.rocher);
  r.scale.set(entre(2.6, 3.4), entre(4, 9), entre(2.6, 3.4));
  r.rotation.y = entre(0, Math.PI * 2);
  r.position.set(x + entre(-0.5, 0.5), 0, z + entre(-0.5, 0.5));
  r.castShadow = r.receiveShadow = true;
  scene.add(r);
}

const lampes = [];
const tubesLampes = [];
function creerLampe(x, z) {
  piece(1.6, 0.08, 0.5, mat.supportLampe, x, H - 0.04, z).castShadow = false;
  const tube = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.06, 0.28), mat.lampe);
  tube.position.set(x, H - 0.1, z);
  scene.add(tube);
  const lumiere = new THREE.PointLight(0xffeccc, 16, 16, 1.6);
  lumiere.position.set(x, H - 0.5, z);
  scene.add(lumiere);
  tube.userData.lumiere = lumiere;                  // un tir sur le néon l'éteint
  tubesLampes.push(tube);
  lampes.push(lumiere);
}

// Parcours de la grille
const posMurs = [], posToits = [], posSols = [];
for (let l = 0; l < niveau.hauteur; l++) {
  for (let c = 0; c < niveau.largeur; c++) {
    const ch = niveau.cases[l][c];
    const x = centre(c), z = centre(l);
    if (niveau.dansBunker(c, l)) {
      posToits.push([x, H + 0.2, z]);
      if (ch !== '#') posSols.push([x, 0.02, z]);
    }
    switch (ch) {
      case '#': posMurs.push([x, H / 2, z]); ajouterObstacle(x, z, C / 2, C / 2); break;
      case 'M': creerRocher(x, z); ajouterObstacle(x, z, C / 2, C / 2); break;
      case 'D': creerPorte(c, l); break;
      case 'C': creerCaisse(x, z); break;
      case 'B': creerBaril(x, z); break;
      case 'T': creerSapin(x, z); break;
      case 'L': creerLampe(x, z); break;
    }
  }
}

instances(new THREE.BoxGeometry(C, H, C), mat.beton, posMurs);
// Toit : côtés en béton, dessus enneigé, dessous = plafond
instances(new THREE.BoxGeometry(C, 0.4, C),
  [mat.beton, mat.beton, mat.toitNeige, mat.plafond, mat.beton, mat.beton], posToits);
const geoSol = new THREE.PlaneGeometry(C, C).rotateX(-Math.PI / 2);
instances(geoSol, mat.sol, posSols, false);

// Sol enneigé sous toute la carte (et un peu au-delà)
const sol = new THREE.Mesh(new THREE.PlaneGeometry(largeurMonde, profondeurMonde).rotateX(-Math.PI / 2), mat.neige);
sol.position.set(largeurMonde / 2, 0, profondeurMonde / 2);
sol.receiveShadow = true;
scene.add(sol);

// Tout ce que les balles peuvent toucher (avant d'ajouter la neige qui tombe)
const cibles = [];
scene.traverse((o) => { if (o.isMesh) cibles.push(o); });

// ------------------------------ Neige qui tombe -----------------------
const posFlocons = new Float32Array(NB_FLOCONS * 3);
const vitFlocons = new Float32Array(NB_FLOCONS);
const geoFlocons = new THREE.BufferGeometry();
geoFlocons.setAttribute('position', new THREE.BufferAttribute(posFlocons, 3));
const flocons = new THREE.Points(geoFlocons, new THREE.PointsMaterial({ color: 0xffffff, size: 0.06 }));
flocons.frustumCulled = false;
scene.add(flocons);

function relancerFlocon(i, haut) {
  posFlocons[i * 3] = joueur.x + entre(-ZONE_NEIGE, ZONE_NEIGE);
  posFlocons[i * 3 + 1] = haut ? HAUT_NEIGE + entre(0, 3) : entre(0, HAUT_NEIGE);
  posFlocons[i * 3 + 2] = joueur.z + entre(-ZONE_NEIGE, ZONE_NEIGE);
  vitFlocons[i] = entre(1.2, 2.4);
}

function animerNeige(dt, temps) {
  for (let i = 0; i < NB_FLOCONS; i++) {
    const k = i * 3;
    let x = posFlocons[k], y = posFlocons[k + 1], z = posFlocons[k + 2];
    y -= vitFlocons[i] * dt;
    x += (VENT + Math.sin(temps * 1.3 + i) * 0.4) * dt;
    z += Math.cos(temps * 1.1 + i * 0.7) * 0.3 * dt;
    // Le carré de neige suit le joueur : ce qui sort d'un côté revient de l'autre
    if (x - joueur.x > ZONE_NEIGE) x -= 2 * ZONE_NEIGE; else if (x - joueur.x < -ZONE_NEIGE) x += 2 * ZONE_NEIGE;
    if (z - joueur.z > ZONE_NEIGE) z -= 2 * ZONE_NEIGE; else if (z - joueur.z < -ZONE_NEIGE) z += 2 * ZONE_NEIGE;
    posFlocons[k] = x; posFlocons[k + 1] = y; posFlocons[k + 2] = z;
    // Arrivé au sol, ou sur le toit du bunker (jamais de neige à l'intérieur)
    if (y < 0 || (y < H + 0.45 && niveau.dansBunker(caseDe(x), caseDe(z)))) relancerFlocon(i, true);
  }
  geoFlocons.attributes.position.needsUpdate = true;
}

// ---------------------------------- Arme ------------------------------
// Dessinée dans une 2e scène, par-dessus la première : elle ne rentre jamais dans les murs.
const sceneArme = new THREE.Scene();
const cameraArme = new THREE.PerspectiveCamera(CHAMP_VISION, innerWidth / innerHeight, 0.01, 10);
sceneArme.add(new THREE.HemisphereLight(0xffffff, 0x4a5058, 1.4));
const lumiereArme = new THREE.DirectionalLight(0xffffff, 1.2);
lumiereArme.position.set(-1, 2, 1);
sceneArme.add(lumiereArme);

const arme = new THREE.Group();
{
  const metal = new THREE.MeshLambertMaterial({ color: 0x2e3136, flatShading: true });
  const metalClair = new THREE.MeshLambertMaterial({ color: 0x4a4f57, flatShading: true });
  const crosse = new THREE.MeshLambertMaterial({ color: 0x1b1b1d, flatShading: true });
  const peau = new THREE.MeshLambertMaterial({ color: 0xd6a07a, flatShading: true });
  const manche = new THREE.MeshLambertMaterial({ color: 0x17181c, flatShading: true });
  const poignet = new THREE.MeshLambertMaterial({ color: 0xf0eee8, flatShading: true });
  const ajout = (geo, m, x, y, z, rx = 0) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.rotation.x = rx;
    arme.add(o);
    return o;
  };
  ajout(new THREE.BoxGeometry(0.05, 0.055, 0.26), metal, 0, 0.03, -0.06);            // culasse
  ajout(new THREE.BoxGeometry(0.044, 0.03, 0.2), metalClair, 0, -0.005, -0.04);      // carcasse
  ajout(new THREE.BoxGeometry(0.044, 0.13, 0.065), crosse, 0, -0.075, 0.04, -0.28);  // poignée
  ajout(new THREE.BoxGeometry(0.01, 0.035, 0.05), metal, 0, -0.035, -0.035);         // pontet
  ajout(new THREE.CylinderGeometry(0.019, 0.019, 0.17, 8), metal, 0, 0.032, -0.27, Math.PI / 2); // silencieux
  ajout(new THREE.BoxGeometry(0.01, 0.012, 0.012), metalClair, 0, 0.063, -0.18);     // guidon
  ajout(new THREE.BoxGeometry(0.035, 0.012, 0.012), metalClair, 0, 0.063, 0.06);     // hausse
  ajout(new THREE.BoxGeometry(0.075, 0.085, 0.09), peau, 0.004, -0.07, 0.06, -0.28); // main
  ajout(new THREE.BoxGeometry(0.02, 0.03, 0.06), peau, -0.03, -0.02, -0.005);        // index
  ajout(new THREE.BoxGeometry(0.1, 0.1, 0.06), poignet, 0.004, -0.12, 0.13, -0.28);  // poignet de chemise
  ajout(new THREE.BoxGeometry(0.11, 0.11, 0.34), manche, 0.004, -0.15, 0.3, -0.28);  // manche de smoking
}
// Éclair au bout du silencieux (deux plans en croix, couleurs additionnées)
const texFlash = textureCanvas(32, (g, t) => {
  const d = g.createRadialGradient(t / 2, t / 2, 0, t / 2, t / 2, t / 2);
  d.addColorStop(0, 'rgba(255,255,230,1)');
  d.addColorStop(0.35, 'rgba(255,200,90,0.9)');
  d.addColorStop(1, 'rgba(255,120,0,0)');
  g.fillStyle = d;
  g.beginPath();
  for (let i = 0; i < 10; i++) {                    // étoile à 5 branches
    const a = (i / 10) * Math.PI * 2, r = i % 2 ? t * 0.18 : t * 0.5;
    g.lineTo(t / 2 + Math.cos(a) * r, t / 2 + Math.sin(a) * r);
  }
  g.fill();
});
const flash = new THREE.Group();
{
  const m = new THREE.MeshBasicMaterial({ map: texFlash, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.13), m);
  const cote = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.08), m);
  cote.rotation.y = Math.PI / 2;
  cote.position.z = -0.05;
  flash.add(face, cote);
}
flash.position.set(0, 0.032, -0.37);
flash.visible = false;
arme.add(flash);

const POSE_ARME = new THREE.Vector3(0.26, -0.24, -0.55);
arme.position.copy(POSE_ARME);
arme.rotation.y = 0.06;
sceneArme.add(arme);

// ---------------------------------- Joueur ----------------------------
const joueur = {
  x: centre(niveau.depart.col),
  z: centre(niveau.depart.ligne),
  lacet: 0,          // regard gauche/droite (0 = vers le nord)
  tangage: 0,        // regard haut/bas
  vx: 0, vz: 0,
  pas: 0,            // phase du balancement de la marche
  vie: VIE_JOUEUR,
};
for (let i = 0; i < NB_FLOCONS; i++) relancerFlocon(i, false);

const partie = {
  active: false,     // souris capturée (sinon : écran de départ ou pause)
  fini: false,       // mission échouée ou accomplie
  dedans: 0,
  degats: 0,         // intensité de l'écran rouge
  chute: 0,          // animation de la caméra quand on meurt
  demarree: false,   // false tant que le briefing est affiché
  temps: 0,          // durée de la mission (pauses non comptées)
  tirs: 0,           // balles tirées
  reussis: 0,        // balles qui ont touché un garde
};
const etatArme = {
  chargeur: CHARGEUR,
  reserve: RESERVE_DEPART,
  dernierTir: -1,
  recul: 0,           // 1 juste après un tir, retombe à 0
  recharge: 0,        // temps restant de rechargement (0 = pas en train de recharger)
  flash: 0,           // temps restant d'affichage de l'éclair
};
const touches = new Set();

// ---------------------------------- Gardes ----------------------------
const gardes = creerGardes({
  scene, niveau, C, centre, caseDe, texFlash, joueur, son,
  hauteurYeux: HAUTEUR_YEUX,
  deplacerEntite, ligneDeVue,
  blesserJoueur, gardeMort,
});
// ---------------------------------- Mission ---------------------------
const mission = creerMission({
  scene, niveau, C, centre, joueur, son, ajouterObstacle, ligneDeVue,
  gardesRestants: () => gardes.restants(),
  totalGardes: () => gardes.gardes.length,
});
MATIERES.set(mission.materiaux.table, 'metal');
const toutesCibles = cibles.concat(gardes.meshes, mission.cibles);   // ce que les balles du joueur peuvent toucher

function enfoncee(...codes) { return codes.some((c) => touches.has(c)); }

// Déplacement avec collisions : un axe après l'autre, pour glisser le long des murs.
// Sert au joueur et aux gardes. « extra » = obstacles mobiles en plus (gardes, joueur).
// (les vitesses presque nulles sont ignorées : sinon un minuscule glissement
//  contre un mur pouvait faire « sauter » de l'autre côté)
const MARGE = 1e-4;
function deplacerEntite(e, dx, dz, rayon, extra = []) {
  // L'entité (un carré de côté 2 × rayon vu du dessus) touche-t-elle l'obstacle ?
  // La MARGE évite qu'un arrondi (16.4 - 0.4 = 15.999999…) compte comme un contact.
  const chevauche = (b) => e.x + rayon > b.minX + MARGE && e.x - rayon < b.maxX - MARGE
    && e.z + rayon > b.minZ + MARGE && e.z - rayon < b.maxZ - MARGE;
  if (Math.abs(dx) > 1e-6) {
    e.x += dx;
    for (const b of obstaclesAutour(e.x, e.z).concat(extra)) {
      if (chevauche(b)) e.x = dx > 0 ? b.minX - rayon : b.maxX + rayon;
    }
  }
  if (Math.abs(dz) > 1e-6) {
    e.z += dz;
    for (const b of obstaclesAutour(e.x, e.z).concat(extra)) {
      if (chevauche(b)) e.z = dz > 0 ? b.minZ - rayon : b.maxZ + rayon;
    }
  }
}
function deplacer(dx, dz) {
  deplacerEntite(joueur, dx, dz, RAYON_JOUEUR, gardes.boites());
}

// Ligne de vue entre deux points (vue du dessus) : on parcourt les cases traversées
// par le segment et on teste les obstacles de ces cases (murs, portes, caisses, sapins…)
function ligneDeVue(x1, z1, x2, z2) {
  const dx = x2 - x1, dz = z2 - z1;
  let c = caseDe(x1), l = caseDe(z1);
  const cFin = caseDe(x2), lFin = caseDe(z2);
  const pasC = Math.sign(dx), pasL = Math.sign(dz);
  const tDeltaX = dx ? Math.abs(C / dx) : Infinity, tDeltaZ = dz ? Math.abs(C / dz) : Infinity;
  let tMaxX = dx ? (pasC > 0 ? (c + 1) * C - x1 : x1 - c * C) / Math.abs(dx) : Infinity;
  let tMaxZ = dz ? (pasL > 0 ? (l + 1) * C - z1 : z1 - l * C) / Math.abs(dz) : Infinity;
  for (let k = 0; k < 100; k++) {
    if (c < 0 || l < 0 || c >= niveau.largeur || l >= niveau.hauteur) return false;
    for (const b of obstaclesParCase[l * niveau.largeur + c]) {
      if (!b.basse && segmentCoupe(b, x1, z1, dx, dz)) return false;
    }
    if (c === cFin && l === lFin) return true;
    if (tMaxX < tMaxZ) { tMaxX += tDeltaX; c += pasC; } else { tMaxZ += tDeltaZ; l += pasL; }
  }
  return true;
}
// Le segment (x, z) → (x + dx, z + dz) traverse-t-il le rectangle b ?
function segmentCoupe(b, x, z, dx, dz) {
  let tMin = 0, tMax = 1;
  for (const [p, d, min, max] of [[x, dx, b.minX, b.maxX], [z, dz, b.minZ, b.maxZ]]) {
    if (Math.abs(d) < 1e-9) { if (p < min || p > max) return false; continue; }
    let t1 = (min - p) / d, t2 = (max - p) / d;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }
  return true;
}

function mettreAJourJoueur(dt) {
  let avant = 0, cote = 0;
  if (partie.active && !partie.fini) {
    // e.code = position physique : KeyW est la touche Z sur un clavier AZERTY, KeyA la touche Q
    avant = enfoncee('KeyW', 'ArrowUp') - enfoncee('KeyS', 'ArrowDown');
    cote = enfoncee('KeyD', 'ArrowRight') - enfoncee('KeyA', 'ArrowLeft');
  }
  const course = enfoncee('ShiftLeft', 'ShiftRight');
  const vitesse = course ? VITESSE_COURSE : VITESSE_MARCHE;
  const sin = Math.sin(joueur.lacet), cos = Math.cos(joueur.lacet);
  // avant = (-sin, -cos), droite = (cos, -sin)
  let cx = -sin * avant + cos * cote;
  let cz = -cos * avant - sin * cote;
  const n = Math.hypot(cx, cz);
  if (n > 0) { cx = (cx / n) * vitesse; cz = (cz / n) * vitesse; }
  const k = 1 - Math.exp(-REACTIVITE * dt);
  joueur.vx += (cx - joueur.vx) * k;
  joueur.vz += (cz - joueur.vz) * k;
  deplacer(joueur.vx * dt, joueur.vz * dt);

  const v = Math.hypot(joueur.vx, joueur.vz);
  const pasAvant = Math.floor(joueur.pas / Math.PI);
  joueur.pas += dt * v * 1.9;
  if (Math.floor(joueur.pas / Math.PI) !== pasAvant && v > 1) {
    son.pas(partie.dedans > 0.5 ? 'beton' : 'neige', course && v > 5);
  }
  const amplitude = Math.min(v / VITESSE_MARCHE, 1.4);

  camera.position.set(joueur.x, HAUTEUR_YEUX + Math.abs(Math.sin(joueur.pas)) * 0.05 * amplitude, joueur.z);
  camera.rotation.set(joueur.tangage, joueur.lacet, 0);
  if (joueur.vie <= 0) {             // mort : la caméra tombe sur le côté
    partie.chute = Math.min(1, partie.chute + dt * 1.6);
    const e = 1 - (1 - partie.chute) ** 2;
    camera.position.y = THREE.MathUtils.lerp(HAUTEUR_YEUX, 0.35, e);
    camera.rotation.z = 0.6 * e;
  }
  arme.visible = joueur.vie > 0;

  // L'arme se balance au rythme des pas, recule au tir, plonge pendant le rechargement
  const r = etatArme.recul;
  const plonge = etatArme.recharge > 0 ? Math.sin(Math.PI * (1 - etatArme.recharge / DUREE_RECHARGE)) : 0;
  arme.position.set(
    POSE_ARME.x + Math.sin(joueur.pas) * 0.012 * amplitude,
    POSE_ARME.y - Math.abs(Math.cos(joueur.pas)) * 0.014 * amplitude - (course && v > 5 ? 0.03 : 0) - plonge * 0.22,
    POSE_ARME.z + r * 0.07,
  );
  arme.rotation.set(r * 0.3 - plonge * 0.6, 0.06, plonge * 0.5);
}

// -------------------------------- Tir ---------------------------------
const raycaster = new THREE.Raycaster();
raycaster.far = PORTEE_TIR;
const CENTRE_ECRAN = new THREE.Vector2(0, 0);
const lumiereTir = new THREE.PointLight(0xffc878, 0, 9, 2);   // éclaire les alentours au tir
scene.add(lumiereTir);

function tirer() {
  if (!partie.active || partie.fini || etatArme.recharge > 0) return;
  const maintenant = horloge.elapsedTime;
  if (maintenant - etatArme.dernierTir < CADENCE) return;
  etatArme.dernierTir = maintenant;
  if (etatArme.chargeur === 0) {
    son.clicVide();
    recharger();
    return;
  }
  etatArme.chargeur--;
  partie.tirs++;
  etatArme.recul = 1;
  etatArme.flash = 0.05;
  flash.rotation.z = Math.random() * Math.PI;
  joueur.tangage = Math.min(1.45, joueur.tangage + 0.012);   // léger relèvement du canon
  son.tir();
  gardes.entendre(joueur.x, joueur.z, ENTENDRE_TIR);

  camera.updateMatrixWorld();
  raycaster.setFromCamera(CENTRE_ECRAN, camera);
  const touche = raycaster.intersectObjects(toutesCibles, false)[0];
  if (touche) impact(touche);
  majHud();
}

function recharger() {
  if (etatArme.recharge > 0 || etatArme.chargeur === CHARGEUR || etatArme.reserve === 0) return;
  etatArme.recharge = DUREE_RECHARGE;
  son.recharger();
  majHud();
}

function mettreAJourArme(dt) {
  etatArme.recul *= Math.exp(-12 * dt);
  etatArme.flash -= dt;
  flash.visible = etatArme.flash > 0;
  lumiereTir.intensity = etatArme.flash > 0 ? 5 : 0;
  lumiereTir.position.copy(camera.position).addScaledVector(camera.getWorldDirection(new THREE.Vector3()), 0.8);
  if (etatArme.recharge > 0) {
    etatArme.recharge -= dt;
    if (etatArme.recharge <= 0) {
      etatArme.recharge = 0;
      const n = Math.min(CHARGEUR - etatArme.chargeur, etatArme.reserve);
      etatArme.chargeur += n;
      etatArme.reserve -= n;
      majHud();
    }
  }
}

// ----- Impacts : trace sur la surface, éclats, son -----
// Trou de balle : centre noir, bord irrégulier plus clair (texture 16 × 16 pixels)
const texTrace = textureCanvas(16, (g, t) => {
  const img = g.createImageData(t, t);
  for (let y = 0; y < t; y++) {
    for (let x = 0; x < t; x++) {
      const d = Math.hypot(x - 7.5, y - 7.5) + (hasardTex() - 0.5) * 2.5;
      const k = (y * t + x) * 4;
      const fond = d < 2.5;                         // trou
      const bord = d < 6;                           // béton éclaté autour
      img.data[k] = img.data[k + 1] = img.data[k + 2] = fond ? 10 : 45;
      img.data[k + 3] = fond ? 255 : bord ? 150 : 0;
    }
  }
  g.putImageData(img, 0, 0);
});
const matTrace = new THREE.MeshBasicMaterial({
  map: texTrace, transparent: true, alphaTest: 0.05,
  polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false,
});
const geoTrace = new THREE.PlaneGeometry(0.15, 0.15);
const traces = [];
let traceSuivante = 0;

const COULEUR_ECLATS = { chair: 0x9a1a1a, beton: 0x9a9a94, rocher: 0x8a8c90, bois: 0x8a6232, metal: 0xffd27a, neige: 0xffffff, sapin: 0xf2f5f9, verre: 0xdff4ff };
const geoEclat = new THREE.BoxGeometry(0.05, 0.05, 0.05);
const eclats = [];
const matrice3 = new THREE.Matrix3();

function impact(touche) {
  const o = touche.object;
  const materiau = Array.isArray(o.material) ? o.material[touche.face.materialIndex] : o.material;
  const garde = o.userData.garde;
  const matiere = garde ? 'chair' : MATIERES.get(materiau) || 'beton';
  if (garde && gardes.toucher(garde, o.userData.zone, raycaster.ray.direction)) partie.reussis++;
  // Normale de la face touchée, dans le repère du monde
  const n = touche.face.normal.clone().applyMatrix3(matrice3.getNormalMatrix(o.matrixWorld)).normalize();

  if (o.userData.lumiere && o.material === mat.lampe) {          // néon détruit
    o.material = mat.lampeCassee;
    o.userData.lumiere.intensity = 0;
  }

  if (matiere !== 'neige' && matiere !== 'sapin' && matiere !== 'chair') {
    let trace = traces[traceSuivante];
    if (!trace) { trace = new THREE.Mesh(geoTrace, matTrace); traces.push(trace); scene.add(trace); }
    traceSuivante = (traceSuivante + 1) % NB_IMPACTS;
    trace.visible = true;
    trace.position.copy(touche.point).addScaledVector(n, 0.01);
    trace.lookAt(touche.point.clone().add(n));
    trace.rotateZ(Math.random() * Math.PI);
    trace.scale.setScalar(0.7 + Math.random() * 0.6);
  }

  const couleur = COULEUR_ECLATS[matiere];
  for (let i = 0; i < (matiere === 'neige' ? 10 : 7); i++) {
    let e = eclats.find((x) => x.vie <= 0);
    if (!e) {
      e = { mesh: new THREE.Mesh(geoEclat, new THREE.MeshBasicMaterial()), vitesse: new THREE.Vector3(), vie: 0 };
      eclats.push(e);
      scene.add(e.mesh);
    }
    e.mesh.material.color.setHex(couleur);
    e.mesh.position.copy(touche.point).addScaledVector(n, 0.05);
    e.vitesse.copy(n).multiplyScalar(1.5 + Math.random() * 2.5)
      .add(new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).multiplyScalar(2.5));
    e.vie = 0.35 + Math.random() * 0.3;
    e.mesh.scale.setScalar(matiere === 'metal' ? 0.5 : 0.6 + Math.random() * 0.8);
    e.mesh.visible = true;
  }
  son.impact(matiere, touche.distance);
}

function animerEclats(dt) {
  for (const e of eclats) {
    if (e.vie <= 0) continue;
    e.vie -= dt;
    e.vitesse.y -= 9.8 * dt;
    e.mesh.position.addScaledVector(e.vitesse, dt);
    if (e.mesh.position.y < 0.02) { e.mesh.position.y = 0.02; e.vitesse.set(0, 0, 0); }
    e.mesh.rotation.x += dt * 10;
    e.mesh.visible = e.vie > 0;
  }
}

// ----- Affichage des munitions -----
const hudBalles = document.getElementById('balles');
const hudChargeur = document.getElementById('chargeur');
const hudReserve = document.getElementById('reserve');
const hudInfo = document.getElementById('infoArme');
for (let i = 0; i < CHARGEUR; i++) hudBalles.appendChild(document.createElement('i'));

function majHud() {
  hudChargeur.textContent = etatArme.chargeur;
  hudReserve.textContent = etatArme.reserve;
  [...hudBalles.children].forEach((b, i) => b.classList.toggle('vide', i >= etatArme.chargeur));
  hudInfo.textContent = etatArme.recharge > 0 ? 'RECHARGEMENT…'
    : etatArme.chargeur === 0 && etatArme.reserve === 0 ? 'PLUS DE MUNITIONS'
    : etatArme.chargeur === 0 ? 'R POUR RECHARGER' : '';
}
majHud();

// ---------------------- Vie du joueur et fin de mission ---------------
const hudVie = document.getElementById('barreVie');
const hudGardes = document.getElementById('gardesRestants');
const ecranRouge = document.getElementById('degats');
const ecranFin = document.getElementById('ecranFin');

function majVie() {
  const pourcent = Math.max(0, joueur.vie) / VIE_JOUEUR * 100;
  hudVie.style.width = pourcent + '%';
  hudVie.classList.toggle('faible', pourcent <= 30);
  hudGardes.textContent = gardes.restants();
}
majVie();

function blesserJoueur(degats) {
  if (partie.fini || joueur.vie <= 0) return;
  joueur.vie -= degats;
  partie.degats = Math.min(1, partie.degats + 0.55);
  joueur.tangage += (Math.random() - 0.3) * 0.04;      // petite secousse
  joueur.lacet += (Math.random() - 0.5) * 0.04;
  son.joueurTouche();
  majVie();
  if (joueur.vie <= 0) finirMission(false);
}

function gardeMort() {
  majVie();
  mission.gardeMort();          // la victoire, c'est en atteignant la sortie
}

function finirMission(victoire) {
  if (partie.fini) return;
  partie.fini = true;
  touches.clear();
  if (victoire) son.missionAccomplie(); else son.missionEchouee();
  const neutralises = gardes.gardes.length - gardes.restants();
  const precision = partie.tirs ? Math.round(partie.reussis / partie.tirs * 100) : 0;
  const lignes = [];                                 // [libellé, valeur, classe]
  if (victoire) {
    mission.sortieAtteinte();
    const record = enregistrerTemps(partie.temps);
    lignes.push(
      ['Temps', formaterTemps(partie.temps) + (record ? '  ★ NOUVEAU RECORD' : ''), record ? 'nouveau' : ''],
      ['Meilleur temps', formaterTemps(lireRecord() ?? partie.temps)],
      ['Précision', `${precision} %  (${partie.reussis} / ${partie.tirs} balles)`],
      ['Note', noter(partie.temps, precision), 'note'],
    );
  } else {
    lignes.push(
      ['Gardes neutralisés', `${neutralises} / ${gardes.gardes.length}`],
      ['Dossiers récupérés', `${mission.etat.ramasses} / ${mission.total}`],
      ['Temps', formaterTemps(partie.temps)],
    );
  }
  majRecord();
  setTimeout(() => {
    document.getElementById('tamponFin').textContent = victoire ? 'RÉUSSITE' : 'ÉCHEC';
    document.getElementById('tamponFin').classList.toggle('vert', victoire);
    document.getElementById('titreFin').textContent = victoire ? 'MISSION RÉUSSIE' : 'MISSION ÉCHOUÉE';
    const detail = document.getElementById('detailFin');
    detail.replaceChildren(...lignes.map(([libelle, valeur, classe]) => {
      const ligne = document.createElement('p');
      if (classe) ligne.className = classe;
      const b = document.createElement('b');
      b.textContent = valeur;
      ligne.append(libelle + ' : ', b);
      return ligne;
    }));
    ecranFin.classList.remove('cache');
    document.exitPointerLock();
  }, victoire ? 600 : 1300);                         // le temps de voir la chute
}

// Remet tout le niveau dans son état de départ
function reinitialiser() {
  Object.assign(joueur, {
    x: centre(niveau.depart.col), z: centre(niveau.depart.ligne),
    lacet: 0, tangage: 0, vx: 0, vz: 0, pas: 0, vie: VIE_JOUEUR,
  });
  Object.assign(etatArme, { chargeur: CHARGEUR, reserve: RESERVE_DEPART, dernierTir: -1, recul: 0, recharge: 0, flash: 0 });
  Object.assign(partie, { fini: false, degats: 0, chute: 0, temps: 0, tirs: 0, reussis: 0 });
  for (const t of traces) t.visible = false;
  for (const e of eclats) { e.vie = 0; e.mesh.visible = false; }
  for (const t of tubesLampes) { t.material = mat.lampe; t.userData.lumiere.intensity = 16; }
  gardes.reinitialiser();
  mission.reinitialiser();
  ecranFin.classList.add('cache');
  majHud();
  majVie();
}

document.getElementById('rejouer').addEventListener('click', () => {
  reinitialiser();
  capturerSouris();
});

// Lumière et brouillard s'adaptent : clair dehors, sombre dedans
function mettreAJourAmbiance(dt) {
  const dedans = niveau.dansBunker(caseDe(joueur.x), caseDe(joueur.z)) ? 1 : 0;
  partie.dedans += (dedans - partie.dedans) * (1 - Math.exp(-2.5 * dt));
  const d = partie.dedans;
  scene.fog.color.lerpColors(COULEUR_CIEL, COULEUR_DEDANS, d);
  scene.fog.far = 65 - 15 * d;
  ciel.intensity = 1.1 - 0.75 * d;
  son.ambiance(d);
}

// ------------------------------ Contrôles -----------------------------
const ecran = document.getElementById('ecran');
const TOUCHES_BLOQUEES = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);

addEventListener('keydown', (e) => {
  touches.add(e.code);
  if (TOUCHES_BLOQUEES.has(e.code)) e.preventDefault();
  if (e.repeat) return;
  const lettre = e.key.toLowerCase();               // e.key : la lettre imprimée (marche en AZERTY et QWERTY)
  if (lettre === 'r' && partie.active && !partie.fini) recharger();
  if (lettre === 'e' && partie.active && !partie.fini && joueur.vie > 0) mission.ramasser();
  if (lettre === 'm') document.getElementById('sonCoupe').hidden = !son.basculerSon();
});

// Clic gauche = tirer (seulement quand la souris est capturée, donc pas au clic de départ)
document.addEventListener('mousedown', (e) => {
  if (e.button === 0 && partie.active) tirer();
});
addEventListener('keyup', (e) => touches.delete(e.code));
addEventListener('blur', () => touches.clear());

function capturerSouris() {
  son.demarrerSon();                                // le son n'est permis qu'après un clic
  const demande = renderer.domElement.requestPointerLock();
  // Le navigateur refuse parfois juste après Échap : on réessaiera au prochain clic
  if (demande && demande.catch) demande.catch(() => {});
}

// Briefing : seul le bouton « Commencer » lance la mission
function majRecord() {
  const record = lireRecord();
  document.getElementById('recordBriefing').textContent =
    record === null ? 'Meilleur temps : aucun' : `Meilleur temps : ${formaterTemps(record)}`;
}
majRecord();
document.getElementById('commencer').addEventListener('click', (e) => {
  e.stopPropagation();
  partie.demarree = true;
  document.getElementById('briefing').hidden = true;
  document.getElementById('pause').hidden = false;
  ecran.classList.remove('briefing');
  capturerSouris();
});
// Pause : un clic n'importe où reprend
ecran.addEventListener('click', () => { if (partie.demarree) capturerSouris(); });

document.addEventListener('pointerlockchange', () => {
  partie.active = document.pointerLockElement === renderer.domElement;
  ecran.classList.toggle('cache', partie.active || partie.fini);
  if (!partie.active && !partie.fini) touches.clear();
});

document.addEventListener('mousemove', (e) => {
  if (!partie.active) return;
  joueur.lacet -= e.movementX * SENSIBILITE_SOURIS;
  joueur.tangage -= e.movementY * SENSIBILITE_SOURIS;
  joueur.tangage = Math.max(-1.45, Math.min(1.45, joueur.tangage));
});

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  for (const cam of [camera, cameraArme]) {
    cam.aspect = innerWidth / innerHeight;
    cam.updateProjectionMatrix();
  }
});

// ------------------------------ Boucle --------------------------------
const horloge = new THREE.Clock();
function boucle() {
  const dt = Math.min(horloge.getDelta(), 0.05);   // pas trop grand : pas de traversée de murs
  const temps = horloge.elapsedTime;
  const enJeu = partie.active && !partie.fini;
  if (enJeu) {                                      // le monde (et le chrono) est figé en pause
    gardes.mettreAJour(dt);
    partie.temps += dt;
  }
  if (mission.mettreAJour(dt, temps, enJeu && joueur.vie > 0)) finirMission(true);
  mettreAJourJoueur(dt);
  mettreAJourArme(dt);
  partie.degats *= Math.exp(-3 * dt);
  ecranRouge.style.opacity = partie.degats.toFixed(3);
  animerEclats(dt);
  mettreAJourAmbiance(dt);
  animerNeige(dt, temps);

  renderer.clear();
  renderer.render(scene, camera);
  renderer.clearDepth();
  renderer.render(sceneArme, cameraArme);
  requestAnimationFrame(boucle);
}
boucle();

// Pour le débogage dans la console : __jeu.joueur, __jeu.placer(col, ligne, angleEnDegrés)…
window.__jeu = {
  joueur, partie, touches, niveau, scene, etatArme, tirer, recharger,
  gardes, mission, blesserJoueur, reinitialiser, ligneDeVue, finirMission,
  placer(col, ligne, angle = 0, tangage = 0) {
    joueur.x = centre(col); joueur.z = centre(ligne);
    joueur.lacet = THREE.MathUtils.degToRad(angle);
    joueur.tangage = THREE.MathUtils.degToRad(tangage);
    joueur.vx = joueur.vz = 0;
  },
};
