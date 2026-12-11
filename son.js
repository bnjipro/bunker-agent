// =====================================================================
//  son.js — tous les sons du jeu, fabriqués par le code (Web Audio).
//  Aucun fichier audio : bruit blanc filtré + oscillateurs + enveloppes.
//  Le navigateur n'autorise le son qu'après un clic : demarrerSon() est
//  appelé au clic sur l'écran de départ.
// =====================================================================

const VOLUME = 0.8;

let ctx = null;
let maitre = null;          // volume général (coupé avec M)
let bruitBlanc = null;      // 2 s de bruit, réutilisé par tous les sons
let ventGain = null;        // volume du vent (fort dehors, faible dedans)
let bourdonGain = null;     // bourdonnement des néons (seulement dedans)
let coupe = false;

export function demarrerSon() {
  if (!ctx) {
    ctx = new AudioContext();
    // Un compresseur évite que plusieurs sons en même temps saturent
    const compresseur = ctx.createDynamicsCompressor();
    compresseur.connect(ctx.destination);
    maitre = ctx.createGain();
    maitre.gain.value = coupe ? 0 : VOLUME;
    maitre.connect(compresseur);

    bruitBlanc = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const donnees = bruitBlanc.getChannelData(0);
    for (let i = 0; i < donnees.length; i++) donnees[i] = Math.random() * 2 - 1;

    creerAmbiance();
  }
  if (ctx.state === 'suspended') ctx.resume();
}

export function basculerSon() {
  coupe = !coupe;
  if (maitre) maitre.gain.setTargetAtTime(coupe ? 0 : VOLUME, ctx.currentTime, 0.05);
  return coupe;
}

// ------------------------------ Briques -------------------------------
const pret = () => ctx && ctx.state === 'running';
const hasard = (a, b) => a + (b - a) * Math.random();

// Volume qui monte vite puis retombe (exponentiellement) jusqu'au silence
function enveloppe(t, pic, attaque, duree) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(pic, t + attaque);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attaque + duree);
  g.connect(maitre);
  return g;
}

// Bruit blanc passé dans un filtre : souffle, impact, crissement…
function bruit(t, { type = 'bandpass', freq = 1000, q = 1, pic = 0.5, attaque = 0.002, duree = 0.1 }) {
  const src = ctx.createBufferSource();
  src.buffer = bruitBlanc;
  const filtre = ctx.createBiquadFilter();
  filtre.type = type;
  filtre.frequency.value = freq;
  filtre.Q.value = q;
  src.connect(filtre).connect(enveloppe(t, pic, attaque, duree));
  src.start(t, Math.random() * 1.5);
  src.stop(t + attaque + duree + 0.05);
}

// Note courte, éventuellement glissante (de freq à freqFin)
function ton(t, { forme = 'sine', freq = 440, freqFin = null, pic = 0.3, attaque = 0.002, duree = 0.1 }) {
  const osc = ctx.createOscillator();
  osc.type = forme;
  osc.frequency.setValueAtTime(freq, t);
  if (freqFin) osc.frequency.exponentialRampToValueAtTime(freqFin, t + attaque + duree);
  osc.connect(enveloppe(t, pic, attaque, duree));
  osc.start(t);
  osc.stop(t + attaque + duree + 0.05);
}

// ------------------------------ Ambiance ------------------------------
function creerAmbiance() {
  // Vent : bruit grave dont le filtre et le volume ondulent lentement (rafales)
  const src = ctx.createBufferSource();
  src.buffer = bruitBlanc;
  src.loop = true;
  const filtre = ctx.createBiquadFilter();
  filtre.type = 'lowpass';
  filtre.frequency.value = 420;
  filtre.Q.value = 0.7;
  const lfoFiltre = ctx.createOscillator();
  lfoFiltre.frequency.value = 0.11;
  const ampFiltre = ctx.createGain();
  ampFiltre.gain.value = 220;
  lfoFiltre.connect(ampFiltre).connect(filtre.frequency);
  const rafale = ctx.createGain();
  rafale.gain.value = 0.7;
  const lfoRafale = ctx.createOscillator();
  lfoRafale.frequency.value = 0.07;
  const ampRafale = ctx.createGain();
  ampRafale.gain.value = 0.3;
  lfoRafale.connect(ampRafale).connect(rafale.gain);
  ventGain = ctx.createGain();
  ventGain.gain.value = 0;
  src.connect(filtre).connect(rafale).connect(ventGain).connect(maitre);
  src.start();
  lfoFiltre.start();
  lfoRafale.start();

  // Bourdonnement électrique des néons
  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.value = 100;
  const filtreB = ctx.createBiquadFilter();
  filtreB.type = 'lowpass';
  filtreB.frequency.value = 260;
  bourdonGain = ctx.createGain();
  bourdonGain.gain.value = 0;
  osc.connect(filtreB).connect(bourdonGain).connect(maitre);
  osc.start();
}

// dedans : 0 = dehors, 1 = dans le bunker (valeur progressive)
export function ambiance(dedans) {
  if (!ventGain) return;
  const t = ctx.currentTime;
  ventGain.gain.setTargetAtTime(0.22 * (1 - dedans) + 0.03 * dedans, t, 0.2);
  bourdonGain.gain.setTargetAtTime(0.035 * dedans, t, 0.2);
}

// -------------------------------- Arme --------------------------------
// Pistolet à silencieux : « pfft » étouffé + petit coup sourd + cliquetis de la culasse
export function tir() {
  if (!pret()) return;
  const t = ctx.currentTime;
  const p = hasard(0.92, 1.08);
  bruit(t, { freq: 1600 * p, q: 0.8, pic: 0.9, duree: 0.13 });
  bruit(t, { type: 'lowpass', freq: 500, pic: 0.6, duree: 0.08 });
  ton(t, { freq: 170 * p, freqFin: 45, pic: 0.7, duree: 0.11 });
  bruit(t, { type: 'highpass', freq: 5000, pic: 0.35, duree: 0.02 });
  bruit(t + 0.055, { type: 'highpass', freq: 3500, pic: 0.25, duree: 0.03 });
  // La douille qui tinte par terre
  const td = t + hasard(0.35, 0.5);
  ton(td, { forme: 'triangle', freq: hasard(3800, 4400), pic: 0.05, duree: 0.08 });
  ton(td + 0.09, { forme: 'triangle', freq: hasard(3200, 3700), pic: 0.03, duree: 0.06 });
}

export function clicVide() {
  if (!pret()) return;
  const t = ctx.currentTime;
  bruit(t, { type: 'highpass', freq: 4000, pic: 0.4, duree: 0.025 });
  ton(t, { forme: 'square', freq: 1800, pic: 0.05, duree: 0.02 });
}

// Chargeur qui sort, chargeur qui rentre, culasse tirée
export function recharger() {
  if (!pret()) return;
  const t = ctx.currentTime;
  bruit(t + 0.05, { type: 'highpass', freq: 2500, pic: 0.35, duree: 0.04 });
  ton(t + 0.05, { forme: 'square', freq: 700, pic: 0.05, duree: 0.03 });
  bruit(t + 0.6, { freq: 700, q: 2, pic: 0.5, duree: 0.05 });
  bruit(t + 0.62, { type: 'highpass', freq: 3000, pic: 0.4, duree: 0.03 });
  bruit(t + 0.95, { freq: 2200, q: 1, pic: 0.35, attaque: 0.03, duree: 0.06 });
  bruit(t + 1.05, { type: 'highpass', freq: 3000, pic: 0.5, duree: 0.04 });
}

// ------------------------------- Impacts ------------------------------
export function impact(matiere, distance) {
  if (!pret()) return;
  const t = ctx.currentTime + Math.min(distance / 340, 0.2);   // le son met un peu de temps à revenir
  const v = 1 / (1 + distance * 0.12);
  switch (matiere) {
    case 'metal':
      bruit(t, { freq: 3000, q: 1, pic: 0.4 * v, duree: 0.05 });
      ton(t, { freq: hasard(2200, 2600), pic: 0.12 * v, duree: 0.35 });
      ton(t, { freq: hasard(3400, 3900), pic: 0.06 * v, duree: 0.25 });
      break;
    case 'bois':
      bruit(t, { freq: 550, q: 2, pic: 0.7 * v, duree: 0.07 });
      ton(t, { forme: 'triangle', freq: 240, freqFin: 160, pic: 0.25 * v, duree: 0.06 });
      break;
    case 'chair':
      bruit(t, { type: 'lowpass', freq: 700, pic: 0.8 * v, duree: 0.08 });
      ton(t, { freq: 120, freqFin: 70, pic: 0.4 * v, duree: 0.08 });
      break;
    case 'neige':
    case 'sapin':
      bruit(t, { type: 'lowpass', freq: 1100, pic: 0.4 * v, attaque: 0.005, duree: 0.12 });
      break;
    case 'verre':
      for (let i = 0; i < 6; i++) {
        ton(t + i * hasard(0.015, 0.04), { forme: 'triangle', freq: hasard(3000, 6500), pic: 0.08 * v, duree: 0.12 });
      }
      bruit(t, { type: 'highpass', freq: 4000, pic: 0.5 * v, duree: 0.25 });
      break;
    default: // béton, rocher
      bruit(t, { freq: matiere === 'rocher' ? 700 : 950, q: 1, pic: 0.6 * v, duree: 0.08 });
      bruit(t, { type: 'highpass', freq: 4500, pic: 0.2 * v, duree: 0.02 });
      if (Math.random() < 0.3) {     // ricochet de temps en temps
        ton(t + 0.02, { forme: 'triangle', freq: hasard(2800, 3600), freqFin: 1100, pic: 0.07 * v, attaque: 0.01, duree: 0.28 });
      }
  }
}

// --------------------------------- Pas --------------------------------
export function pas(surface, course) {
  if (!pret()) return;
  const t = ctx.currentTime;
  const f = course ? 1.4 : 1;
  if (surface === 'neige') {
    // crissement : deux couches de bruit, légèrement décalées
    bruit(t, { freq: hasard(2200, 3000), q: 0.6, pic: 0.11 * f, attaque: 0.015, duree: 0.13 });
    bruit(t + 0.03, { freq: hasard(1200, 1600), q: 0.8, pic: 0.07 * f, attaque: 0.01, duree: 0.1 });
  } else {
    // semelle sur béton : petit coup sourd + frottement
    ton(t, { freq: 95, freqFin: 60, pic: 0.12 * f, duree: 0.06 });
    bruit(t, { freq: hasard(1000, 1400), q: 1.5, pic: 0.09 * f, duree: 0.05 });
  }
}

// -------------------------------- Gardes ------------------------------
// Voix très simple : une onde « en dents de scie » passée dans deux filtres (formants)
function voix(t, { freq, freqFin, f1, f2, pic, duree }) {
  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(freq, t);
  osc.frequency.exponentialRampToValueAtTime(freqFin, t + duree);
  const sortie = enveloppe(t, pic, 0.02, duree);
  for (const [f, q] of [[f1, 6], [f2, 8]]) {
    const filtre = ctx.createBiquadFilter();
    filtre.type = 'bandpass';
    filtre.frequency.value = f;
    filtre.Q.value = q;
    osc.connect(filtre).connect(sortie);
  }
  osc.start(t);
  osc.stop(t + duree + 0.1);
}

const volumeDistance = (d) => 1 / (1 + d * 0.08);

// Fusil sans silencieux : claquement fort + écho dans le décor
export function tirGarde(distance) {
  if (!pret()) return;
  const t = ctx.currentTime;
  const v = volumeDistance(distance);
  bruit(t, { type: 'lowpass', freq: 3500, pic: 1.2 * v, duree: 0.12 });
  ton(t, { freq: 140, freqFin: 40, pic: 0.9 * v, duree: 0.18 });
  bruit(t + 0.02, { type: 'lowpass', freq: 900, pic: 0.35 * v, attaque: 0.02, duree: 0.6 });
}

// Balle qui passe tout près
export function sifflement() {
  if (!pret()) return;
  const t = ctx.currentTime + 0.03;
  const src = ctx.createBufferSource();
  src.buffer = bruitBlanc;
  const filtre = ctx.createBiquadFilter();
  filtre.type = 'bandpass';
  filtre.Q.value = 6;
  filtre.frequency.setValueAtTime(hasard(3500, 4500), t);
  filtre.frequency.exponentialRampToValueAtTime(1200, t + 0.18);
  src.connect(filtre).connect(enveloppe(t, 0.5, 0.03, 0.15));
  src.start(t, Math.random());
  src.stop(t + 0.25);
}

export function joueurTouche() {
  if (!pret()) return;
  const t = ctx.currentTime;
  ton(t, { freq: 90, freqFin: 40, pic: 0.9, duree: 0.2 });
  bruit(t, { type: 'lowpass', freq: 600, pic: 0.6, duree: 0.12 });
  voix(t + 0.03, { freq: 150, freqFin: 110, f1: 600, f2: 1000, pic: 0.5, duree: 0.18 });
}

// « Hé ! » quand un garde te repère
export function alerteGarde(distance) {
  if (!pret()) return;
  const t = ctx.currentTime;
  const v = volumeDistance(distance);
  voix(t, { freq: 190, freqFin: 260, f1: 550, f2: 1900, pic: 0.7 * v, duree: 0.12 });
  voix(t + 0.12, { freq: 260, freqFin: 170, f1: 700, f2: 1500, pic: 0.7 * v, duree: 0.2 });
}

export function blessureGarde() {
  if (!pret()) return;
  voix(ctx.currentTime, { freq: 170, freqFin: 120, f1: 650, f2: 1100, pic: 0.6, duree: 0.2 });
}

export function mortGarde() {
  if (!pret()) return;
  const t = ctx.currentTime;
  voix(t, { freq: 200, freqFin: 70, f1: 750, f2: 1150, pic: 0.7, duree: 0.6 });
  // le corps qui tombe dans la neige / sur le béton
  bruit(t + 0.6, { type: 'lowpass', freq: 400, pic: 0.7, duree: 0.2 });
  ton(t + 0.6, { freq: 70, freqFin: 40, pic: 0.5, duree: 0.15 });
}

// Petite musique de fin
function melodie(notes, forme, duree) {
  const t = ctx.currentTime + 0.1;
  notes.forEach((f, i) => ton(t + i * duree, { forme, freq: f, pic: 0.18, attaque: 0.01, duree: duree * (i === notes.length - 1 ? 4 : 0.9) }));
}
export function missionEchouee() {
  if (pret()) melodie([392, 370, 349, 262], 'square', 0.28);
}
export function missionAccomplie() {
  if (pret()) melodie([392, 523, 659, 784, 659, 784], 'square', 0.14);
}

// Dossier ramassé : froissement de papier + petit carillon
export function ramasser() {
  if (!pret()) return;
  const t = ctx.currentTime;
  for (let i = 0; i < 3; i++) bruit(t + i * 0.05, { type: 'bandpass', freq: hasard(2500, 4500), q: 0.8, pic: 0.25, duree: 0.06 });
  ton(t + 0.12, { forme: 'triangle', freq: 880, pic: 0.2, duree: 0.12 });
  ton(t + 0.24, { forme: 'triangle', freq: 1320, pic: 0.2, duree: 0.3 });
}

// Tous les objectifs remplis : bip-bip de radio
export function objectif() {
  if (!pret()) return;
  const t = ctx.currentTime;
  [660, 880, 660, 1100].forEach((f, i) => ton(t + i * 0.13, { forme: 'square', freq: f, pic: 0.12, duree: 0.1 }));
}
