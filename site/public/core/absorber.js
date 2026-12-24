/**
 * Miki (1990) porous absorber normal-incidence acoustic impedance and
 * absorption-coefficient model with optional rigid-backed air cavity.
 *
 * Reference:
 *   Y. Miki, "Acoustical properties of porous materials - Modifications of
 *   Delany-Bazley models," Journal of the Acoustical Society of Japan (E),
 *   11(1), 19-24 (1990).
 */

import { resolveSpeedOfSound } from "./modes.js";

export const DEFAULT_AIR_DENSITY = 1.2041; // kg/m^3 at 20 C

export const ABSORBER_PRESETS = [
  {
    id: "fluffy-insulation",
    name: "Light fluffy mineral wool / loft fiberglass",
    flowResistivity: 5000,
    recommendedThicknessMm: 200,
    recommendedAirGapMm: 100,
    note: "Low gas flow resistivity works well in thick corner bass traps (200 mm+) where denser wool becomes too reflective.",
  },
  {
    id: "rockwool-flexi",
    name: "Rockwool Flexibatts / Safe'n'Sound (~45 kg/m3)",
    flowResistivity: 10000,
    recommendedThicknessMm: 100,
    recommendedAirGapMm: 100,
    note: "Common European and North American studio panel fill for 100 to 150 mm broadband absorbers.",
  },
  {
    id: "rockwool-rw3",
    name: "Rockwool RW3 (60 kg/m3)",
    // No figure in Rockwool's data sheet; value from https://www.jochenschulz.me/en/blog/rockwool-glasswool-hemp-best-absorber-material
    flowResistivity: 28000,
    recommendedThicknessMm: 100,
    recommendedAirGapMm: 100,
    note: "Slightly firmer mineral wool suited to 75 to 100 mm broadband first-reflection panels.",
  },
  {
    id: "rigid-fiberglass-703",
    name: "Rigid fiberglass 703 (~48 kg/m3)",
    flowResistivity: 26000,
    recommendedThicknessMm: 100,
    recommendedAirGapMm: 50,
    note: "Self-supporting rigid fiberglass boards used in framed 50 to 100 mm studio panels.",
  },
  {
    id: "rigid-fiberglass-705",
    name: "High-density fiberglass 705 (~96 kg/m3)",
    flowResistivity: 40000,
    recommendedThicknessMm: 50,
    recommendedAirGapMm: 50,
    note: "High flow resistivity suits thinner 50 mm panels; too resistive for very deep traps without membrane facing.",
  },
];

export const THIN_FOAM_BASELINE = {
  id: "thin-foam",
  name: "25 mm acoustic foam (glued flat, no air gap)",
  thicknessMm: 25,
  airGapMm: 0,
  flowResistivity: 12000,
};

export const ABSORBER_CAVEATS = [
  "Miki (1990) models normal-incidence absorption (sound hitting the panel straight on) for a porous layer over a rigid wall.",
  "Random-incidence (diffuse room) absorption is typically slightly higher at mid frequencies and lower at grazing angles; open-sided frame panels also gain edge diffraction.",
  "Published gas flow resistivity varies across batches and manufacturers (roughly 10,000 to 28,000 Pa*s/m2 for 40 to 60 kg/m3 mineral wool).",
];

// Minimal inline complex arithmetic helpers (zero dependencies)
function cAdd(a, b) {
  return { re: a.re + b.re, im: a.im + b.im };
}
function cSub(a, b) {
  return { re: a.re - b.re, im: a.im - b.im };
}
function cMul(a, b) {
  return {
    re: a.re * b.re - a.im * b.im,
    im: a.re * b.im + a.im * b.re,
  };
}
function cDiv(a, b) {
  const denom = b.re * b.re + b.im * b.im;
  if (denom === 0) return { re: 0, im: 0 };
  return {
    re: (a.re * b.re + a.im * b.im) / denom,
    im: (a.im * b.re - a.re * b.im) / denom,
  };
}
function cAbsSq(a) {
  return a.re * a.re + a.im * a.im;
}
function cTanh(a) {
  if (a.re > 20) return { re: 1, im: 0 };
  if (a.re < -20) return { re: -1, im: 0 };
  const twoRe = 2 * a.re;
  const twoIm = 2 * a.im;
  const denom = Math.cosh(twoRe) + Math.cos(twoIm);
  return {
    re: Math.sinh(twoRe) / denom,
    im: Math.sin(twoIm) / denom,
  };
}

/**
 * Compute Miki (1990) normal-incidence surface impedance and absorption coefficient
 * at a single frequency.
 *
 * @param {number} frequencyHz
 * @param {{ thicknessMm: number, airGapMm?: number, flowResistivity?: number, speedOfSound?: number, temperatureC?: number, airDensity?: number }} options
 */
export function calculateMikiPoint(frequencyHz, options) {
  const {
    thicknessMm,
    airGapMm = 0,
    flowResistivity = 12000,
    airDensity = DEFAULT_AIR_DENSITY,
  } = options || {};

  if (!Number.isFinite(frequencyHz) || frequencyHz <= 0) {
    throw new RangeError("frequencyHz must be a positive finite number");
  }
  if (!Number.isFinite(thicknessMm) || thicknessMm < 0) {
    throw new RangeError("thicknessMm must be a non-negative finite number");
  }
  if (!Number.isFinite(airGapMm) || airGapMm < 0) {
    throw new RangeError("airGapMm must be a non-negative finite number");
  }
  if (!Number.isFinite(flowResistivity) || flowResistivity <= 0) {
    throw new RangeError("flowResistivity must be a positive finite number (Pa*s/m2)");
  }

  const c0 = resolveSpeedOfSound(options);
  const z0Val = airDensity * c0;
  const z0 = { re: z0Val, im: 0 };
  const omega = 2 * Math.PI * frequencyHz;
  const k0 = omega / c0;

  if (thicknessMm === 0) {
    return {
      frequencyHz,
      alpha: 0,
      reflectionMag: 1,
      impedanceRe: 0,
      impedanceIm: 0,
      fOverSigma: frequencyHz / flowResistivity,
    };
  }

  // Miki (1990) dimensionless frequency ratio X = 1000 * f / sigma (sigma in Pa*s/m^2)
  const fOverSigma = frequencyHz / flowResistivity;
  const xMiki = 1000 * fOverSigma;
  const termZ = xMiki ** -0.632;
  const termG = xMiki ** -0.618;

  // Characteristic impedance Zc = Z0 * [ (1 + 5.50 * x^-0.632) - j * (8.43 * x^-0.632) ]
  const zc = {
    re: z0Val * (1 + 5.5 * termZ),
    im: -z0Val * (8.43 * termZ),
  };

  // Propagation constant gamma = alpha_p + j * beta_p
  const gamma = {
    re: k0 * (11.41 * termG),
    im: k0 * (1 + 7.81 * termG),
  };

  const d = thicknessMm / 1000;
  const dAir = airGapMm / 1000;

  // Singularity-free surface impedance with rigid-backed air cavity dAir:
  // Zs = Zc * [ -j*Z0*cos(k0*dAir) + Zc*sin(k0*dAir)*tanh(gamma*d) ] /
  //           [ -j*Z0*cos(k0*dAir)*tanh(gamma*d) + Zc*sin(k0*dAir) ]
  const th = cTanh({ re: gamma.re * d, im: gamma.im * d });
  const cosAir = Math.cos(k0 * dAir);
  const sinAir = Math.sin(k0 * dAir);

  const negJZ0Cos = { re: 0, im: -z0Val * cosAir };
  const zcSin = { re: zc.re * sinAir, im: zc.im * sinAir };

  const num = cAdd(negJZ0Cos, cMul(zcSin, th));
  const den = cAdd(cMul(negJZ0Cos, th), zcSin);
  const zs = cMul(zc, cDiv(num, den));

  // Normal-incidence reflection coefficient R = (Zs - Z0) / (Zs + Z0)
  const R = cDiv(cSub(zs, z0), cAdd(zs, z0));
  const rSq = cAbsSq(R);
  const alpha = Math.min(1, Math.max(0, 1 - rSq));

  return {
    frequencyHz,
    alpha,
    reflectionMag: Math.sqrt(Math.min(1, Math.max(0, rSq))),
    impedanceRe: zs.re / z0Val,
    impedanceIm: zs.im / z0Val,
    fOverSigma,
  };
}

/**
 * Compute full Miki (1990) absorption curve from minFreqHz (40 Hz) to maxFreqHz (4000 Hz),
 * plus standard octave-band readouts, NRC estimate, and 50%-absorption cutoff frequency.
 */
export function calculateMikiCurve(options) {
  const {
    thicknessMm = 100,
    airGapMm = 100,
    flowResistivity = 12000,
    minFreqHz = 40,
    maxFreqHz = 4000,
    numPoints = 81,
  } = options || {};

  const speedOfSound = resolveSpeedOfSound(options);
  const logMin = Math.log10(minFreqHz);
  const logMax = Math.log10(maxFreqHz);

  const points = [];
  for (let i = 0; i < numPoints; i++) {
    const t = numPoints > 1 ? i / (numPoints - 1) : 0;
    const freq = 10 ** (logMin + t * (logMax - logMin));
    points.push(
      calculateMikiPoint(freq, {
        thicknessMm,
        airGapMm,
        flowResistivity,
        speedOfSound,
      })
    );
  }

  const octaveKeys = [63, 125, 250, 500, 1000, 2000, 4000];
  const octaveBands = {};
  for (const hz of octaveKeys) {
    octaveBands[String(hz)] = calculateMikiPoint(hz, {
      thicknessMm,
      airGapMm,
      flowResistivity,
      speedOfSound,
    }).alpha;
  }

  // Standard NRC approximation: mean of 250, 500, 1000, 2000 Hz rounded to nearest 0.05
  const nrcRaw =
    (octaveBands["250"] +
      octaveBands["500"] +
      octaveBands["1000"] +
      octaveBands["2000"]) /
    4;
  const nrcEstimate = Math.round(nrcRaw * 20) / 20;

  // Quarter-wave effective total depth (panel + air gap)
  const totalDepthM = (thicknessMm + airGapMm) / 1000;
  const quarterWaveHz =
    totalDepthM > 0 ? speedOfSound / (4 * totalDepthM) : Infinity;

  // Lowest frequency where alpha reaches >= 0.50
  let halfAbsorbHz = null;
  for (let i = 0; i < points.length; i++) {
    if (points[i].alpha >= 0.5) {
      if (i === 0) {
        halfAbsorbHz = points[0].frequencyHz;
      } else {
        const p0 = points[i - 1];
        const p1 = points[i];
        const frac = (0.5 - p0.alpha) / (p1.alpha - p0.alpha || 1);
        halfAbsorbHz = p0.frequencyHz + frac * (p1.frequencyHz - p0.frequencyHz);
      }
      break;
    }
  }

  return {
    params: {
      thicknessMm,
      airGapMm,
      totalDepthMm: thicknessMm + airGapMm,
      flowResistivity,
      speedOfSound,
      minFreqHz,
      maxFreqHz,
    },
    points,
    octaveBands,
    nrcEstimate,
    quarterWaveHz,
    halfAbsorbHz,
    caveats: ABSORBER_CAVEATS,
  };
}

/**
 * Compare a broadband panel configuration against a secondary reference
 * (defaults to 25 mm thin acoustic foam glued flat to a wall).
 */
export function compareAbsorbers(primaryOptions, referenceOptions = THIN_FOAM_BASELINE) {
  const primary = calculateMikiCurve(primaryOptions);
  const reference = calculateMikiCurve({
    ...referenceOptions,
    speedOfSound: primary.params.speedOfSound,
    minFreqHz: primary.params.minFreqHz,
    maxFreqHz: primary.params.maxFreqHz,
    numPoints: primary.points.length,
  });

  return {
    primary,
    reference,
    lowMidGainAt125Hz: primary.octaveBands["125"] - reference.octaveBands["125"],
    lowMidGainAt250Hz: primary.octaveBands["250"] - reference.octaveBands["250"],
  };
}
