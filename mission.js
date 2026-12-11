// =====================================================================
//  mission.js — la mission « Bunker Blanc » : dossiers secrets à
//  ramasser, objectifs affichés en haut à gauche, messages à l'écran,
//  sortie qui s'allume, note de fin et meilleur temps (localStorage).
//  jeu.js fournit le « contexte » (scène, niveau, joueur, collisions…).
// =====================================================================
import * as THREE from 'three';

// ------------------------------ Réglages ------------------------------
const DISTANCE_RAMASSAGE = 2.0;  // mètres max entre toi et le dossier pour le ramasser
const ANGLE_RAMASSAGE = 50;      // il faut regarder le dossier (écart max en degrés)
const RAYON_SORTIE = 2.0;        // mètres autour du centre de la case S
const DUREE_MESSAGE = 3.5;       // secondes d'affichage d'un message
const CLE_RECORD = 'bunkerAgent.meilleurTemps';   // nom de la sauvegarde dans le navigateur

// Notes de fin : il faut remplir les DEUX conditions (temps ET précision)
const NOTES = [
  { nom: 'Agent 00', tempsMax: 240, precisionMin: 60 },       // ≤ 4 min et ≥ 60 % de tirs réussis
  { nom: 'Agent secret', tempsMax: 420, precisionMin: 35 },   // ≤ 7 min et ≥ 35 %
  { nom: 'Agent', tempsMax: Infinity, precisionMin: 0 },      // mission réussie, tout simplement
];

// ------------------------- Fonctions utiles ---------------------------
export function formaterTemps(secondes) {
  const s = Math.floor(secondes);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function noter(temps, precision) {
  return NOTES.find((n) => temps <= n.tempsMax && precision >= n.precisionMin).nom;
}

// Le navigateur peut refuser localStorage (navigation privée…) : on ignore l'erreur
export function lireRecord() {
  try {
    const v = parseFloat(localStorage.getItem(CLE_RECORD));
    return Number.isFinite(v) ? v : null;
  } catch { return null; }
}
// Enregistre le temps s'il bat le record ; renvoie true si c'est un nouveau record
export function enregistrerTemps(temps) {
  const ancien = lireRecord();
  if (ancien !== null && ancien <= temps) return false;
  try { localStorage.setItem(CLE_RECORD, String(temps)); } catch { /* tant pis */ }
  return true;
}

// ---------------------------- Textures --------------------------------
function texture(largeur, hauteur, dessiner) {
  const cv = document.createElement('canvas');
  cv.width = largeur;
  cv.height = hauteur;
  dessiner(cv.getContext('2d'), largeur, hauteur);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;                // gros pixels, comme le reste du jeu
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  return t;
}

// Couverture du dossier : rouge, tampon TOP SECRET
const texDossier = texture(64, 48, (g, l, h) => {
  g.fillStyle = '#a3161a';
  g.fillRect(0, 0, l, h);
  g.fillStyle = '#7c0f12';
  g.fillRect(0, 0, l, 3);                           // bord de la chemise
  g.fillRect(0, h - 3, l, 3);
  g.save();
  g.translate(l / 2, h / 2);
  g.rotate(-0.12);
  g.strokeStyle = '#f4eedc';
  g.lineWidth = 2;
  g.strokeRect(-27, -9, 54, 18);
  g.fillStyle = '#f4eedc';
  g.font = 'bold 11px monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('TOP SECRET', 0, 1);
  g.restore();
});

// Bandes jaunes et noires du point de sortie
const texSortieSol = texture(32, 32, (g, l) => {
  g.fillStyle = '#1d1f22';
  g.fillRect(0, 0, l, l);
  g.fillStyle = '#e5b822';
  for (let i = -l; i < l * 2; i += 8) {
    g.beginPath();
    g.moveTo(i, 0); g.lineTo(i + 4, 0); g.lineTo(i + 4 - l, l); g.lineTo(i - l, l);
    g.fill();
  }
  g.fillStyle = '#2b2e33';
  g.fillRect(5, 5, l - 10, l - 10);
});

// Panneau SORTIE (éteint / allumé)
function texPanneau(couleur, fond) {
  return texture(48, 16, (g, l, h) => {
    g.fillStyle = fond;
    g.fillRect(0, 0, l, h);
    g.fillStyle = couleur;
    g.font = 'bold 12px monospace';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('SORTIE', l / 2, h / 2 + 1);
  });
}

// ----------------------------- Matériaux ------------------------------
const MAT = {
  table: new THREE.MeshLambertMaterial({ color: 0x5d636a, flatShading: true }),
  dossierBord: new THREE.MeshLambertMaterial({ color: 0x8f1417, emissive: 0x2a0000 }),
  dossierDessus: new THREE.MeshLambertMaterial({ map: texDossier, emissive: 0x2a0000 }),
  feuilles: new THREE.MeshLambertMaterial({ color: 0xe9e4d4 }),
  sortieSol: new THREE.MeshLambertMaterial({ map: texSortieSol }),
  panneauEteint: new THREE.MeshBasicMaterial({ map: texPanneau('#3d4a40', '#15181a') }),
  panneauAllume: new THREE.MeshBasicMaterial({ map: texPanneau('#7dff9a', '#0b2a14') }),
  colonne: new THREE.MeshBasicMaterial({
    color: 0x4dff7a, transparent: true, opacity: 0.25,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  }),
};

// =====================================================================
export function creerMission(ctx) {
  const { scene, niveau, C, centre, joueur, son, ajouterObstacle, ligneDeVue } = ctx;

  // ---------- Tables et dossiers ----------
  // Les tables sont dans « cibles » (on peut tirer dessus), pas les dossiers.
  const geoPlateau = new THREE.BoxGeometry(1.1, 0.06, 0.7);
  const geoPied = new THREE.BoxGeometry(0.06, 0.76, 0.06);
  const geoDossier = new THREE.BoxGeometry(0.46, 0.03, 0.34);
  const geoFeuilles = new THREE.BoxGeometry(0.42, 0.02, 0.3);

  const cibles = [];                                // tables : les balles du joueur peuvent les toucher
  const dossiers = niveau.dossiers.map(({ col, ligne }, i) => {
    const x = centre(col), z = centre(ligne);
    const plateau = new THREE.Mesh(geoPlateau, MAT.table);
    plateau.position.set(x, 0.79, z);
    scene.add(plateau);
    for (const [px, pz] of [[-0.5, -0.3], [0.5, -0.3], [-0.5, 0.3], [0.5, 0.3]]) {
      const pied = new THREE.Mesh(geoPied, MAT.table);
      pied.position.set(x + px, 0.38, z + pz);
      scene.add(pied);
      cibles.push(pied);
    }
    plateau.castShadow = plateau.receiveShadow = true;
    cibles.push(plateau);
    // basse : la table bloque le passage mais pas la vue des gardes
    ajouterObstacle(x, z, 0.55, 0.35, true);

    // Le dossier : chemise rouge + feuilles qui dépassent un peu
    const groupe = new THREE.Group();
    const chemise = new THREE.Mesh(geoDossier,
      [MAT.dossierBord, MAT.dossierBord, MAT.dossierDessus, MAT.dossierBord, MAT.dossierBord, MAT.dossierBord]);
    chemise.position.y = 0.035;
    const feuilles = new THREE.Mesh(geoFeuilles, MAT.feuilles);
    feuilles.position.set(0.03, 0.015, 0.02);
    groupe.add(feuilles, chemise);
    groupe.position.set(x, 0.82, z);
    groupe.rotation.y = [0.35, -0.5, 0.15, -0.25][i % 4];
    groupe.traverse((o) => { o.userData.pasCible = true; o.castShadow = true; });
    scene.add(groupe);
    return { x, z, groupe, pris: false };
  });

  // ---------- Sortie ----------
  const sx = centre(niveau.sortie.col), sz = centre(niveau.sortie.ligne);
  const plaque = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6).rotateX(-Math.PI / 2), MAT.sortieSol);
  plaque.position.set(sx, 0.03, sz);
  plaque.receiveShadow = true;
  scene.add(plaque);

  // Colonne de lumière verte, visible de loin quand la sortie est ouverte
  const colonne = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 14, 12, 1, true), MAT.colonne);
  colonne.position.set(sx, 7, sz);
  colonne.visible = false;
  colonne.userData.pasCible = true;
  scene.add(colonne);

  // Lumière verte : toujours dans la scène, éteinte au départ
  // (ajouter une lumière en cours de jeu ferait recompiler tous les shaders)
  const lumiere = new THREE.PointLight(0x5dff86, 0, 14, 1.6);
  lumiere.position.set(sx, 2.2, sz);
  scene.add(lumiere);

  // Panneau SORTIE au-dessus de la porte voisine (s'il y en a une)
  let panneau = null;
  for (const [dc, dl] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
    if (niveau.lettre(niveau.sortie.col + dc, niveau.sortie.ligne + dl) !== 'D') continue;
    // La porte est en (sortie + d) ; le panneau est sur sa face tournée vers la sortie
    panneau = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.6), MAT.panneauEteint);
    panneau.position.set(sx + dc * C / 2 - dc * 0.02, 3.05, sz + dl * C / 2 - dl * 0.02);
    panneau.rotation.y = Math.atan2(-dc, -dl);       // face vers la sortie
    panneau.userData.pasCible = true;
    scene.add(panneau);
    break;
  }

  // ---------- Interface ----------
  const $ = (id) => document.getElementById(id);
  const hud = {
    gardes: $('objGardes'), dossiers: $('objDossiers'), sortie: $('objSortie'),
    message: $('message'), invite: $('invite'),
  };
  const total = dossiers.length;
  const etat = { ramasses: 0, sortieOuverte: false, tempsMessage: 0, proche: null };

  function message(texte, duree = DUREE_MESSAGE) {
    hud.message.textContent = texte;
    hud.message.classList.remove('cache');
    etat.tempsMessage = duree;
  }

  function majObjectifs() {
    const totalGardes = ctx.totalGardes();
    const neutralises = totalGardes - ctx.gardesRestants();
    hud.gardes.querySelector('b').textContent = `${neutralises}/${totalGardes}`;
    hud.gardes.classList.toggle('fait', neutralises === totalGardes);
    hud.dossiers.querySelector('b').textContent = `${etat.ramasses}/${total}`;
    hud.dossiers.classList.toggle('fait', etat.ramasses === total);
    hud.sortie.hidden = !etat.sortieOuverte;
    hud.sortie.classList.remove('fait');
  }

  // À appeler quand un garde tombe ou qu'un dossier est ramassé
  function verifierObjectifs() {
    majObjectifs();
    if (etat.sortieOuverte) return;
    if (ctx.gardesRestants() === 0 && etat.ramasses === total) {
      etat.sortieOuverte = true;
      colonne.visible = true;
      if (panneau) panneau.material = MAT.panneauAllume;
      son.objectif();
      message('Objectifs remplis : rejoignez la sortie à l\'entrée du bunker !', 5);
      majObjectifs();
    }
  }

  function gardeMort() {
    verifierObjectifs();
    if (ctx.gardesRestants() === 0 && etat.ramasses < total) {
      message(`Tous les gardes sont neutralisés. Il reste ${total - etat.ramasses} dossier${total - etat.ramasses > 1 ? 's' : ''} à trouver.`);
    }
  }

  // Le dossier que l'on regarde, assez près et sans obstacle entre nous (ou null)
  function dossierDevant() {
    const avantX = -Math.sin(joueur.lacet), avantZ = -Math.cos(joueur.lacet);
    const cosMax = Math.cos(THREE.MathUtils.degToRad(ANGLE_RAMASSAGE));
    let meilleur = null, meilleureDist = Infinity;
    for (const d of dossiers) {
      if (d.pris) continue;
      const dx = d.x - joueur.x, dz = d.z - joueur.z;
      const dist = Math.hypot(dx, dz);
      if (dist > DISTANCE_RAMASSAGE || dist >= meilleureDist) continue;
      if (dist > 0.3 && (dx * avantX + dz * avantZ) / dist < cosMax) continue;
      if (!ligneDeVue(joueur.x, joueur.z, d.x, d.z)) continue;
      meilleur = d;
      meilleureDist = dist;
    }
    return meilleur;
  }

  // Touche E
  function ramasser() {
    const d = dossierDevant();
    if (!d) return false;
    d.pris = true;
    d.groupe.visible = false;
    etat.ramasses++;
    son.ramasser();
    message(`Dossier secret récupéré : ${etat.ramasses} / ${total}`);
    verifierObjectifs();
    return true;
  }

  // Chaque image. Renvoie true quand le joueur atteint la sortie ouverte.
  function mettreAJour(dt, temps, enJeu) {
    // Les dossiers « respirent » un peu pour attirer l'œil
    for (const d of dossiers) {
      if (!d.pris) d.groupe.position.y = 0.82 + Math.max(0, Math.sin(temps * 3)) * 0.02;
    }
    etat.proche = enJeu ? dossierDevant() : null;
    hud.invite.classList.toggle('cache', !etat.proche);

    if (etat.tempsMessage > 0) {
      etat.tempsMessage -= dt;
      if (etat.tempsMessage <= 0) hud.message.classList.add('cache');
    }

    if (!etat.sortieOuverte) return false;
    const pulse = 0.5 + 0.5 * Math.sin(temps * 4);
    lumiere.intensity = 6 + 6 * pulse;
    MAT.colonne.opacity = 0.15 + 0.15 * pulse;
    return enJeu && Math.hypot(joueur.x - sx, joueur.z - sz) < RAYON_SORTIE;
  }

  function reinitialiser() {
    for (const d of dossiers) { d.pris = false; d.groupe.visible = true; }
    Object.assign(etat, { ramasses: 0, sortieOuverte: false, tempsMessage: 0, proche: null });
    colonne.visible = false;
    lumiere.intensity = 0;
    if (panneau) panneau.material = MAT.panneauEteint;
    hud.message.classList.add('cache');
    hud.invite.classList.add('cache');
    majObjectifs();
  }

  return {
    materiaux: MAT,
    cibles,
    dossiers,
    total,
    etat,
    sortie: { x: sx, z: sz },
    ramasser,
    gardeMort,
    majObjectifs,
    mettreAJour,
    reinitialiser,
    message,
    sortieAtteinte: () => hud.sortie.classList.add('fait'),
  };
}
