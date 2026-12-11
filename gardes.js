// =====================================================================
//  gardes.js — les gardes : modèle low-poly, ronde, vision, poursuite,
//  tir sur le joueur, blessures et chute.
//  jeu.js fournit le « contexte » (scène, niveau, collisions, joueur…).
// =====================================================================
import * as THREE from 'three';

// ------------------------------ Réglages ------------------------------
const VIE_GARDE = 2;             // points de vie d'un garde
const DEGATS_CORPS = 1;          // une balle dans le corps
const DEGATS_TETE = 2;           // une balle dans la tête (= mort directe)
export const DEGATS_GARDE = 12;  // vie retirée au joueur par balle de garde qui touche
const PRECISION_GARDE = 0.6;     // chance de toucher tout près (0 à 1), elle baisse avec la distance
const MALUS_COURSE = 0.6;        // précision × 0,6 si tu cours
const CADENCE_GARDE = 1.1;       // secondes entre deux tirs (± 25 %)
const TEMPS_REACTION = 0.7;      // délai entre « je te vois » et le premier tir
const VUE_MAX = 26;              // distance de vue (m)
const CHAMP_VUE = 110;           // angle de vue (degrés)
const DETECTION_PROCHE = 2.5;    // à moins de 2,5 m, il te sent même de dos
const DISTANCE_TIR = 18;         // au-delà, le garde s'approche avant de tirer
const DISTANCE_MIN = 3;          // il ne vient pas plus près que ça
const VITESSE_PATROUILLE = 1.3;  // m/s
const VITESSE_POURSUITE = 3.2;   // m/s
const VITESSE_ROTATION = 5;      // rad/s
const RAYON_GARDE = 0.35;        // pour les collisions
const RAYON_ALERTE = 14;         // un garde qui te voit prévient ceux à moins de 14 m
const PAUSE_PATROUILLE = 2;      // secondes d'arrêt au bout de la ronde
const LONGUEUR_RONDE = 4;        // cases max de chaque côté du point de départ
const DUREE_FOUILLE = 4;         // secondes passées à chercher là où il t'a perdu
const HAUTEUR_YEUX_GARDE = 1.7;

// Cases où un garde ne peut pas marcher (pour la ronde, on s'arrête aussi aux portes)
const BLOQUE_CHEMIN = new Set(['#', 'M', 'C', 'B', 'T', 'F']);
const BLOQUE_RONDE = new Set(['#', 'M', 'C', 'B', 'T', 'D', 'F']);

// ------------------------------ Matériaux -----------------------------
const plat = (couleur) => new THREE.MeshLambertMaterial({ color: couleur, flatShading: true });
const MAT = {
  manteau: plat(0x868b92),
  manteauFonce: plat(0x6b7077),
  col: plat(0x9b978c),          // col en fourrure
  ceinture: plat(0x3b2f24),
  pantalon: plat(0x2c2f33),
  bottes: plat(0x17171a),
  peau: plat(0xd2a07c),
  yeux: plat(0x1a1a1a),
  bonnet: plat(0x2e3a4a),
  bonnetBord: plat(0x263040),
  gants: plat(0x1c1c1f),
  metal: plat(0x26282c),
  bois: plat(0x5a3b22),
};

function texteTexture(texte, couleur) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 32;
  const g = cv.getContext('2d');
  g.font = 'bold 28px monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 5;
  g.strokeStyle = '#000';
  g.strokeText(texte, 16, 17);
  g.fillStyle = couleur;
  g.fillText(texte, 16, 17);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  return t;
}
const MAT_ALERTE = new THREE.SpriteMaterial({ map: texteTexture('!', '#ff3b30'), depthTest: false });

// --------------------------- Modèle du garde --------------------------
// Le garde regarde vers -z. La racine est à ses pieds.
function boite(parent, l, h, p, mat, x, y, z, zone = 'corps') {
  const m = new THREE.Mesh(new THREE.BoxGeometry(l, h, p), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  m.userData.zone = zone;
  parent.add(m);
  return m;
}

function creerModele(texFlash) {
  const racine = new THREE.Group();
  const corps = new THREE.Group();            // pivot aux pieds : sert à la chute
  racine.add(corps);

  // Jambes (pivot à la hanche)
  const jambes = [-0.11, 0.11].map((x) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.9, 0);
    boite(pivot, 0.17, 0.8, 0.2, MAT.pantalon, 0, -0.42, 0);
    boite(pivot, 0.19, 0.14, 0.28, MAT.bottes, 0, -0.83, -0.03);
    corps.add(pivot);
    return pivot;
  });

  // Manteau d'hiver long, ceinture, col en fourrure
  boite(corps, 0.56, 0.72, 0.32, MAT.manteau, 0, 1.28, 0);
  boite(corps, 0.6, 0.4, 0.36, MAT.manteauFonce, 0, 0.8, 0);
  boite(corps, 0.58, 0.07, 0.34, MAT.ceinture, 0, 1.0, 0);
  boite(corps, 0.06, 0.6, 0.02, MAT.manteauFonce, 0, 1.25, -0.17);   // boutonnage
  boite(corps, 0.42, 0.12, 0.34, MAT.col, 0, 1.66, 0);

  // Tête et bonnet (zone « tête » : une balle suffit)
  boite(corps, 0.26, 0.27, 0.26, MAT.peau, 0, 1.84, 0, 'tete');
  boite(corps, 0.05, 0.03, 0.01, MAT.yeux, -0.06, 1.87, -0.131, 'tete');
  boite(corps, 0.05, 0.03, 0.01, MAT.yeux, 0.06, 1.87, -0.131, 'tete');
  boite(corps, 0.28, 0.12, 0.28, MAT.bonnet, 0, 2.0, 0, 'tete');
  boite(corps, 0.3, 0.06, 0.3, MAT.bonnetBord, 0, 1.95, 0, 'tete');
  boite(corps, 0.08, 0.06, 0.08, MAT.bonnet, 0, 2.08, 0, 'tete');

  // Bras (pivot à l'épaule)
  const bras = [-0.34, 0.34].map((x) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 1.58, 0);
    boite(pivot, 0.15, 0.6, 0.17, MAT.manteau, 0, -0.29, 0);
    boite(pivot, 0.13, 0.12, 0.14, MAT.gants, 0, -0.63, 0);
    corps.add(pivot);
    return pivot;
  });

  // Fusil (le long de -z)
  const fusil = new THREE.Group();
  boite(fusil, 0.06, 0.12, 0.3, MAT.bois, 0, -0.02, 0.18);
  boite(fusil, 0.07, 0.09, 0.5, MAT.metal, 0, 0, -0.2);
  boite(fusil, 0.05, 0.18, 0.08, MAT.metal, 0, -0.13, -0.15);
  boite(fusil, 0.06, 0.06, 0.3, MAT.bois, 0, -0.03, -0.45);
  const canon = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.32, 6), MAT.metal);
  canon.rotation.x = Math.PI / 2;
  canon.position.set(0, 0.02, -0.66);
  canon.userData.zone = 'corps';
  fusil.add(canon);
  corps.add(fusil);

  // Éclair au bout du canon et « ! » quand il te repère
  const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: texFlash, blending: THREE.AdditiveBlending, depthWrite: false }));
  flash.scale.setScalar(0.45);
  flash.position.set(0, 0.02, -0.88);
  flash.visible = false;
  fusil.add(flash);
  const alerte = new THREE.Sprite(MAT_ALERTE);
  alerte.scale.setScalar(0.55);
  alerte.position.y = 2.5;
  alerte.visible = false;
  racine.add(alerte);

  return { racine, corps, jambes, bras, fusil, flash, alerte };
}

// ------------------------------ Outils --------------------------------
const hasard = (a, b) => a + (b - a) * Math.random();
const ecartAngle = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const angleVers = (dx, dz) => Math.atan2(-dx, -dz);   // même convention que la caméra

// =====================================================================
//  creerGardes(contexte) — contexte fourni par jeu.js :
//    scene, niveau, C (taille de case), centre(i), caseDe(v), texFlash,
//    joueur, hauteurYeux, deplacerEntite(e, dx, dz, rayon, extra),
//    ligneDeVue(x1, z1, x2, z2), son, blesserJoueur(degats, garde),
//    gardeMort(garde)
// =====================================================================
export function creerGardes(ctx) {
  const { scene, niveau, centre, caseDe, joueur, son } = ctx;
  const gardes = [];
  const meshes = [];      // pour les balles du joueur

  // Ligne qui montre la trajectoire d'une balle de garde (un court instant)
  const matTraceur = new THREE.LineBasicMaterial({ color: 0xffe9a0, transparent: true, opacity: 0.8 });

  // Ronde : la plus longue ligne droite libre autour de la case de départ
  function calculerRonde(c, l) {
    const libre = (cc, ll) => !BLOQUE_RONDE.has(niveau.lettre(cc, ll));
    const etendue = (dc, dl) => {
      let n = 0;
      while (n < LONGUEUR_RONDE && libre(c + dc * (n + 1), l + dl * (n + 1))) n++;
      return n;
    };
    const g = etendue(-1, 0), d = etendue(1, 0), h = etendue(0, -1), b = etendue(0, 1);
    return g + d >= h + b
      ? [{ x: centre(c - g), z: centre(l) }, { x: centre(c + d), z: centre(l) }]
      : [{ x: centre(c), z: centre(l - h) }, { x: centre(c), z: centre(l + b) }];
  }

  // Plus court chemin sur la grille (parcours en largeur) → liste de points
  function chemin(x1, z1, x2, z2) {
    const L = niveau.largeur;
    const dep = caseDe(z1) * L + caseDe(x1), arr = caseDe(z2) * L + caseDe(x2);
    const venu = new Map([[dep, -1]]);
    const file = [dep];
    while (file.length) {
      const k = file.shift();
      if (k === arr) break;
      const c = k % L, l = Math.floor(k / L);
      for (const [dc, dl] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const cc = c + dc, ll = l + dl, kk = ll * L + cc;
        if (venu.has(kk) || cc < 0 || ll < 0 || cc >= L || ll >= niveau.hauteur) continue;
        if (kk !== arr && BLOQUE_CHEMIN.has(niveau.lettre(cc, ll))) continue;
        venu.set(kk, k);
        file.push(kk);
      }
    }
    if (!venu.has(arr)) return null;
    const points = [{ x: x2, z: z2 }];
    for (let k = venu.get(arr); k !== -1 && k !== dep; k = venu.get(k)) {
      points.unshift({ x: centre(k % L), z: centre(Math.floor(k / L)) });
    }
    return points;
  }

  // ----- Création -----
  niveau.gardes.forEach(({ col, ligne }, i) => {
    const modele = creerModele(ctx.texFlash);
    const traceur = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), matTraceur);
    traceur.visible = false;
    traceur.frustumCulled = false;
    scene.add(modele.racine, traceur);
    const g = { numero: i, depart: { x: centre(col), z: centre(ligne) }, ronde: calculerRonde(col, ligne), ...modele, traceur };
    modele.racine.traverse((o) => { if (o.isMesh) { o.userData.garde = g; meshes.push(o); } });
    gardes.push(g);
  });

  function reinitialiser() {
    for (const g of gardes) {
      Object.assign(g, {
        x: g.depart.x, z: g.depart.z,
        angle: angleVers(g.ronde[1].x - g.depart.x, g.ronde[1].z - g.depart.z),
        etat: 'patrouille',    // patrouille | combat | recherche | fouille | retour | mort
        vie: VIE_GARDE,
        cibleRonde: 1, pause: hasard(0, PAUSE_PATROUILLE),
        voit: false, minuterieVue: hasard(0, 0.15), derniereVue: null,
        reaction: 0, rechargeTir: 0, perdu: 0, fouille: 0,
        chemin: null, calculChemin: 0, bloque: 0,
        phase: 0, marche: 0, visee: 0, recul: 0, sensRecul: 1,
        tMort: 0, sensChute: 1, flashT: 0, traceurT: 0, alerteT: 0,
      });
      g.racine.position.set(g.x, 0, g.z);
      g.corps.rotation.set(0, 0, 0);
      g.corps.position.set(0, 0, 0);
      g.flash.visible = g.alerte.visible = g.traceur.visible = false;
    }
  }
  reinitialiser();

  const vivants = () => gardes.filter((g) => g.etat !== 'mort');

  // Boîtes de collision des gardes vivants (pour le joueur)
  function boites() {
    return vivants().map((g) => ({ minX: g.x - RAYON_GARDE, maxX: g.x + RAYON_GARDE, minZ: g.z - RAYON_GARDE, maxZ: g.z + RAYON_GARDE }));
  }

  function voitJoueur(g) {
    const dx = joueur.x - g.x, dz = joueur.z - g.z, d = Math.hypot(dx, dz);
    if (joueur.vie <= 0 || d > VUE_MAX) return false;
    if (d > DETECTION_PROCHE && g.etat !== 'combat') {
      const cosA = (dx * -Math.sin(g.angle) + dz * -Math.cos(g.angle)) / d;
      if (cosA < Math.cos(THREE.MathUtils.degToRad(CHAMP_VUE / 2))) return false;
    }
    return ctx.ligneDeVue(g.x, g.z, joueur.x, joueur.z);
  }

  // Envoie un garde chercher le joueur à un endroit
  function chercher(g, x, z) {
    if (g.etat === 'mort' || g.etat === 'combat') return;
    g.etat = 'recherche';
    g.derniereVue = { x, z };
    g.chemin = chemin(g.x, g.z, x, z);
    g.calculChemin = 1;
  }

  function entrerEnCombat(g) {
    if (g.etat !== 'combat') {
      g.etat = 'combat';
      g.reaction = TEMPS_REACTION * hasard(0.8, 1.3);
      g.alerteT = 1.2;
      son.alerteGarde(Math.hypot(joueur.x - g.x, joueur.z - g.z));
      for (const autre of vivants()) {
        if (autre !== g && Math.hypot(autre.x - g.x, autre.z - g.z) < RAYON_ALERTE) chercher(autre, joueur.x, joueur.z);
      }
    }
    g.perdu = 0;
  }

  // Avance vers un point ; renvoie true une fois arrivé
  function marcherVers(g, cx, cz, vitesse, dt) {
    const dx = cx - g.x, dz = cz - g.z, d = Math.hypot(dx, dz);
    if (d < 0.25) return true;
    tourner(g, angleVers(dx, dz), dt);
    const pas = Math.min(d, vitesse * dt);
    const avantX = g.x, avantZ = g.z;
    const boiteJoueur = { minX: joueur.x - 0.4, maxX: joueur.x + 0.4, minZ: joueur.z - 0.4, maxZ: joueur.z + 0.4 };
    ctx.deplacerEntite(g, (dx / d) * pas, (dz / d) * pas, RAYON_GARDE, [boiteJoueur]);
    const fait = Math.hypot(g.x - avantX, g.z - avantZ);
    g.marche = Math.min(1, fait / dt / VITESSE_PATROUILLE);
    // Coincé contre quelque chose depuis un moment : on abandonne ce point
    g.bloque = fait < pas * 0.3 ? g.bloque + dt : 0;
    if (g.bloque > 0.8) { g.bloque = 0; return true; }
    return false;
  }

  function tourner(g, cible, dt) {
    const e = ecartAngle(g.angle, cible);
    g.angle += Math.sign(e) * Math.min(Math.abs(e), VITESSE_ROTATION * dt);
  }

  function suivreChemin(g, vitesse, dt) {
    if (!g.chemin || g.chemin.length === 0) return true;
    if (marcherVers(g, g.chemin[0].x, g.chemin[0].z, vitesse, dt)) g.chemin.shift();
    return g.chemin.length === 0;
  }

  function tirerSurJoueur(g) {
    const dx = joueur.x - g.x, dz = joueur.z - g.z, d = Math.hypot(dx, dz);
    g.rechargeTir = CADENCE_GARDE * hasard(0.75, 1.25);
    g.flashT = 0.06;
    g.traceurT = 0.06;
    g.flash.material.rotation = Math.random() * Math.PI;
    son.tirGarde(d);

    let precision = PRECISION_GARDE * Math.max(0.15, 1 - d / (VUE_MAX * 1.3));
    if (Math.hypot(joueur.vx, joueur.vz) > 5) precision *= MALUS_COURSE;
    const touche = Math.random() < precision;

    // Traceur : du canon vers le joueur (ou à côté s'il rate)
    const depart = g.flash.getWorldPosition(new THREE.Vector3());
    const arrivee = new THREE.Vector3(joueur.x, ctx.hauteurYeux - 0.3, joueur.z);
    if (!touche) {
      arrivee.x += hasard(-1, 1) * 1.2;
      arrivee.y += hasard(-0.3, 0.8);
      arrivee.z += hasard(-1, 1) * 1.2;
      arrivee.sub(depart).multiplyScalar(1.6).add(depart);   // la balle continue derrière toi
      son.sifflement();
    }
    g.traceur.geometry.setFromPoints([depart, arrivee]);
    if (touche) ctx.blesserJoueur(DEGATS_GARDE, g);
  }

  // ----- Le joueur touche un garde -----
  function toucher(g, zone, direction) {
    if (g.etat === 'mort') return false;
    g.vie -= zone === 'tete' ? DEGATS_TETE : DEGATS_CORPS;
    // La balle va-t-elle dans le sens où il regarde ? (touché de dos → il tombe en avant)
    const deDos = direction.x * -Math.sin(g.angle) + direction.z * -Math.cos(g.angle) > 0;
    if (g.vie <= 0) {
      g.etat = 'mort';
      g.tMort = 0;
      g.sensChute = deDos ? -1 : 1;
      g.flash.visible = g.alerte.visible = g.traceur.visible = false;
      son.mortGarde();
      ctx.gardeMort(g);
      return true;
    }
    g.recul = 1;
    g.sensRecul = deDos ? -1 : 1;
    son.blessureGarde();
    g.derniereVue = { x: joueur.x, z: joueur.z };
    entrerEnCombat(g);
    g.reaction = Math.max(g.reaction, 0.4);
    return true;
  }

  // Un tir (même silencieux) s'entend un peu
  function entendre(x, z, rayon) {
    for (const g of vivants()) {
      if (g.etat !== 'combat' && Math.hypot(g.x - x, g.z - z) < rayon) chercher(g, x, z);
    }
  }

  // ----- Animation de la chute -----
  function animerMort(g, dt) {
    if (g.tMort >= 1.2) return;
    g.tMort += dt;
    const t = Math.min(1, g.tMort / 0.6);
    const chute = t * t;                                // accélère comme sous la gravité
    const rebond = g.tMort > 0.6 ? Math.sin(Math.min(1, (g.tMort - 0.6) / 0.25) * Math.PI) * 0.08 : 0;
    g.corps.rotation.x = g.sensChute * (chute * Math.PI / 2 * 0.96 - rebond);
    g.corps.position.y = chute * 0.16;
    g.jambes.forEach((j, i) => { j.rotation.x = (i ? 0.25 : -0.15) * chute; });
    g.bras.forEach((b, i) => { b.rotation.x = -2.4 * chute * g.sensChute; b.rotation.z = (i ? 0.5 : -0.5) * chute; });
    g.fusil.rotation.x = 0.8 * chute;
  }

  // ----- Pose : marche, visée, recul -----
  function animerPose(g, dt) {
    g.phase += dt * g.marche * (g.etat === 'patrouille' ? 6 : 9);
    const s = Math.sin(g.phase) * 0.6 * g.marche;
    g.jambes[0].rotation.x = s;
    g.jambes[1].rotation.x = -s;
    g.visee += ((g.etat === 'combat' ? 1 : 0) - g.visee) * (1 - Math.exp(-8 * dt));
    const v = g.visee;
    // Bras : ballants en patrouille, tendus vers l'avant pour viser
    g.bras[0].rotation.set(THREE.MathUtils.lerp(0.5 - s * 0.3, 1.4, v), 0, THREE.MathUtils.lerp(0, -0.55, v));
    g.bras[1].rotation.set(THREE.MathUtils.lerp(0.4 + s * 0.3, 1.5, v), 0, 0);
    g.fusil.position.set(THREE.MathUtils.lerp(0.12, 0.16, v), THREE.MathUtils.lerp(1.12, 1.5, v), THREE.MathUtils.lerp(-0.3, -0.42, v));
    g.fusil.rotation.set(THREE.MathUtils.lerp(-0.6, 0, v), THREE.MathUtils.lerp(0.35, 0, v), 0);
    g.recul *= Math.exp(-8 * dt);
    g.corps.rotation.x = g.recul * 0.3 * g.sensRecul;
  }

  // ----- Mise à jour de tous les gardes -----
  function mettreAJour(dt) {
    for (const g of gardes) {
      if (g.etat === 'mort') { animerMort(g, dt); continue; }

      g.minuterieVue -= dt;
      if (g.minuterieVue <= 0) {
        g.minuterieVue = 0.15;
        g.voit = voitJoueur(g);
      }
      if (g.voit) {
        g.derniereVue = { x: joueur.x, z: joueur.z };
        entrerEnCombat(g);
      }
      g.marche = 0;
      const dx = joueur.x - g.x, dz = joueur.z - g.z, d = Math.hypot(dx, dz);

      switch (g.etat) {
        case 'patrouille': {
          if (g.pause > 0) { g.pause -= dt; tourner(g, g.angle + Math.sin(g.pause * 2) * 0.02, dt); break; }
          const cible = g.ronde[g.cibleRonde];
          if (marcherVers(g, cible.x, cible.z, VITESSE_PATROUILLE, dt)) {
            g.cibleRonde = 1 - g.cibleRonde;
            g.pause = PAUSE_PATROUILLE;
          }
          break;
        }
        case 'combat': {
          if (g.voit) {
            g.perdu = 0;
            if (d > DISTANCE_TIR) marcherVers(g, joueur.x, joueur.z, VITESSE_POURSUITE, dt);
            else tourner(g, angleVers(dx, dz), dt);
            g.reaction -= dt;
            g.rechargeTir -= dt;
            const enFace = Math.abs(ecartAngle(g.angle, angleVers(dx, dz))) < 0.25;
            if (g.reaction <= 0 && g.rechargeTir <= 0 && enFace && d <= DISTANCE_TIR + 2) tirerSurJoueur(g);
          } else {
            g.perdu += dt;
            if (g.perdu > 0.8) {          // il t'a perdu de vue : il va voir où tu étais
              g.etat = 'patrouille';      // (sinon chercher() refuse un garde en combat)
              chercher(g, g.derniereVue.x, g.derniereVue.z);
            }
          }
          break;
        }
        case 'recherche': {
          g.calculChemin -= dt;
          if (!g.chemin && g.calculChemin <= 0) { g.chemin = chemin(g.x, g.z, g.derniereVue.x, g.derniereVue.z); g.calculChemin = 1; }
          const proche = Math.hypot(g.derniereVue.x - g.x, g.derniereVue.z - g.z) < DISTANCE_MIN;
          if (suivreChemin(g, VITESSE_POURSUITE, dt) || proche) { g.etat = 'fouille'; g.fouille = DUREE_FOUILLE; }
          break;
        }
        case 'fouille': {
          g.fouille -= dt;
          g.angle += Math.sin(g.fouille * 1.6) * 1.8 * dt;     // regarde autour de lui
          if (g.fouille <= 0) { g.etat = 'retour'; g.chemin = chemin(g.x, g.z, g.ronde[0].x, g.ronde[0].z); }
          break;
        }
        case 'retour': {
          if (suivreChemin(g, VITESSE_PATROUILLE, dt)) { g.etat = 'patrouille'; g.cibleRonde = 1; g.pause = 0; }
          break;
        }
      }

      animerPose(g, dt);
      g.racine.position.set(g.x, 0, g.z);
      g.racine.rotation.y = g.angle;
      g.flashT -= dt; g.traceurT -= dt; g.alerteT -= dt;
      g.flash.visible = g.flashT > 0;
      g.traceur.visible = g.traceurT > 0;
      g.alerte.visible = g.alerteT > 0;
    }
  }

  return {
    gardes, meshes, boites, mettreAJour, toucher, entendre, reinitialiser,
    restants: () => vivants().length,
  };
}
