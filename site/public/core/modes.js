/**
 * Rectangular room modal analysis: axial, tangential, and oblique modes,
 * Bolt-area proportion check, Bonello 1/3-octave criterion, mode clustering,
 * and Schroeder transition frequency.
 *
 * Physical assumptions: rigid, flat, parallel rectangular boundaries and
 * uniform air temperature. Real rooms with drywall, glazing, doors, or sloped
 * ceilings shift low-frequency modes and add boundary damping.
 */

export const DEFAULT_SPEED_OF_SOUND = 343;
export const DEFAULT_TEMPERATURE_C = 20;

/**
 * Bolt (1946) recommended rectangular room ratio polygon.
 * Coordinates are [W/H, L/H] with 1 <= W/H <= L/H (using sorted dimensions).
 */
export const BOLT_POLYGON = [
  [1.13, 1.38],
  [1.20, 1.55],
  [1.30, 1.80],
  [1.40, 2.02],
  [1.50, 2.20],
  [1.60, 2.35],
  [1.70, 2.47],
  [1.80, 2.56],
  [1.90, 2.63],
  [2.00, 2.67],
  [2.10, 2.68],
  [2.20, 2.65],
  [2.30, 2.58],
  [2.36, 2.48],
  [2.36, 2.40],
  [2.30, 2.32],
  [2.20, 2.24],
  [2.05, 2.12],
  [1.90, 1.98],
  [1.75, 1.85],
  [1.60, 1.72],
  [1.45, 1.57],
  [1.30, 1.42],
  [1.18, 1.34],
];

/**
 * ISO 266 preferred 1/3-octave band definitions from 20 Hz to 250 Hz.
 * Exact base-10 ratios (10^(k/10)) partition frequency cleanly with zero overlap.
 */
const THIRD_OCTAVE_BANDS = [
  { k: 13, label: "20 Hz" },
  { k: 14, label: "25 Hz" },
  { k: 15, label: "31.5 Hz" },
  { k: 16, label: "40 Hz" },
  { k: 17, label: "50 Hz" },
  { k: 18, label: "63 Hz" },
  { k: 19, label: "80 Hz" },
  { k: 20, label: "100 Hz" },
  { k: 21, label: "125 Hz" },
  { k: 22, label: "160 Hz" },
  { k: 23, label: "200 Hz" },
  { k: 24, label: "250 Hz" },
].map(({ k, label }) => ({
  label,
  nominalHz: parseFloat(label),
  centerHz: 10 ** (k / 10),
  lowHz: 10 ** ((k - 0.5) / 10),
  highHz: 10 ** ((k + 0.5) / 10),
}));

export const ROOM_MODE_CAVEATS = [
  "Assumes rigid, flat, parallel rectangular walls. Timber stud drywall, windows, doors, and suspended ceilings flex at low frequencies and shift or damp real modal peaks.",
  "Non-rectangular geometry (sloped ceilings, angled walls, alcoves, open doorways) changes standing-wave distribution relative to this rectangular baseline.",
  "Use these numbers as a planning baseline, then verify monitor placement and bass-trap performance with a calibrated measurement microphone in REW.",
];

/**
 * Linearized speed of sound in dry air (m/s) for room temperature in Celsius.
 * @param {number} [temperatureC=20]
 * @returns {number}
 */
export function speedOfSoundFromTemperature(temperatureC = DEFAULT_TEMPERATURE_C) {
  if (!Number.isFinite(temperatureC)) {
    throw new RangeError("temperatureC must be a finite number");
  }
  return 331.3 + 0.606 * temperatureC;
}

/**
 * Resolve speed of sound from explicit override, temperatureC, or 343 m/s default.
 * @param {{ speedOfSound?: number, temperatureC?: number }} [options]
 * @returns {number}
 */
export function resolveSpeedOfSound(options = {}) {
  if (Number.isFinite(options.speedOfSound) && options.speedOfSound > 0) {
    return options.speedOfSound;
  }
  if (Number.isFinite(options.temperatureC)) {
    return speedOfSoundFromTemperature(options.temperatureC);
  }
  return DEFAULT_SPEED_OF_SOUND;
}

function assertPositiveDimension(name, value) {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${name} must be a positive finite number in meters`);
  }
}

function pointInPolygon(x, y, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i][0];
    const yi = polygon[i][1];
    const xj = polygon[j][0];
    const yj = polygon[j][1];

    const onSegment =
      Math.abs((y - yi) * (xj - xi) - (x - xi) * (yj - yi)) < 1e-9 &&
      x >= Math.min(xi, xj) - 1e-9 &&
      x <= Math.max(xi, xj) + 1e-9 &&
      y >= Math.min(yi, yj) - 1e-9 &&
      y <= Math.max(yi, yj) + 1e-9;
    if (onSegment) return true;

    const intersects =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

/**
 * Evaluate room dimensions against Bolt's (1946) recommended ratio envelope.
 * Dimensions are normalized against the smallest dimension so orientation
 * does not hide square-wall or integer-multiple degeneracies.
 */
export function checkBoltArea(length, width, height) {
  assertPositiveDimension("length", length);
  assertPositiveDimension("width", width);
  assertPositiveDimension("height", height);

  const sorted = [length, width, height].sort((a, b) => a - b);
  const ratioW = sorted[1] / sorted[0];
  const ratioL = sorted[2] / sorted[0];
  const inBoltArea = pointInPolygon(ratioW, ratioL, BOLT_POLYGON);

  const normalizedRatio = `1 : ${ratioW.toFixed(2)} : ${ratioL.toFixed(2)}`;
  const isCubeLike = ratioW < 1.08 && ratioL < 1.08;
  const hasSquarePair =
    Math.abs(ratioW - 1) < 0.05 || Math.abs(ratioL - ratioW) < 0.05;

  let summary;
  if (inBoltArea) {
    summary = `Ratio ${normalizedRatio} sits inside the Bolt area, which spreads early axial modes more evenly.`;
  } else if (isCubeLike) {
    summary = `Ratio ${normalizedRatio} is close to a cube, stacking all three axial fundamentals on top of each other.`;
  } else if (hasSquarePair) {
    summary = `Ratio ${normalizedRatio} sits outside the Bolt area because two room dimensions nearly match, causing stacked axial modes.`;
  } else {
    summary = `Ratio ${normalizedRatio} sits outside the Bolt area. Expect uneven low-frequency modal spacing and check the Bonello chart below.`;
  }

  return {
    inBoltArea,
    ratioW,
    ratioL,
    widthToHeight: width / height,
    lengthToHeight: length / height,
    normalizedRatio,
    polygon: BOLT_POLYGON,
    summary,
  };
}

/**
 * Calculate all rectangular room modes up to maxFrequency (default 300 Hz).
 */
export function calculateRoomModes(options) {
  const { length, width, height, maxFrequency = 300 } = options || {};
  assertPositiveDimension("length", length);
  assertPositiveDimension("width", width);
  assertPositiveDimension("height", height);
  if (!Number.isFinite(maxFrequency) || maxFrequency <= 0) {
    throw new RangeError("maxFrequency must be a positive finite number");
  }

  const c = resolveSpeedOfSound(options);
  const halfC = c / 2;
  const maxNx = Math.floor((2 * maxFrequency * length) / c);
  const maxNy = Math.floor((2 * maxFrequency * width) / c);
  const maxNz = Math.floor((2 * maxFrequency * height) / c);

  const modes = [];
  for (let nx = 0; nx <= maxNx; nx++) {
    const tx = (nx / length) ** 2;
    for (let ny = 0; ny <= maxNy; ny++) {
      const ty = (ny / width) ** 2;
      for (let nz = 0; nz <= maxNz; nz++) {
        if (nx === 0 && ny === 0 && nz === 0) continue;
        const tz = (nz / height) ** 2;
        const frequency = halfC * Math.sqrt(tx + ty + tz);
        if (frequency > maxFrequency + 1e-9) continue;

        const nonZero = (nx > 0 ? 1 : 0) + (ny > 0 ? 1 : 0) + (nz > 0 ? 1 : 0);
        let type;
        let relativeWeight;
        let axis = null;

        if (nonZero === 1) {
          type = "axial";
          relativeWeight = 1;
          axis = nx > 0 ? "length" : ny > 0 ? "width" : "height";
        } else if (nonZero === 2) {
          type = "tangential";
          relativeWeight = 0.5;
        } else {
          type = "oblique";
          relativeWeight = 0.25;
        }

        modes.push({
          nx,
          ny,
          nz,
          frequency,
          type,
          axis,
          relativeWeight,
          label: `(${nx},${ny},${nz})`,
        });
      }
    }
  }

  const typeRank = { axial: 0, tangential: 1, oblique: 2 };
  modes.sort((a, b) => {
    const diff = a.frequency - b.frequency;
    if (Math.abs(diff) > 1e-9) return diff;
    if (typeRank[a.type] !== typeRank[b.type]) {
      return typeRank[a.type] - typeRank[b.type];
    }
    return a.nx - b.nx || a.ny - b.ny || a.nz - b.nz;
  });

  return modes;
}

/**
 * Evaluate Bonello's (1981) 1/3-octave modal density criterion.
 * From the first occupied 1/3-octave band up through 200 Hz:
 * 1) Mode count per band should increase monotonically or stay flat.
 * 2) Coincident (double) modes should not appear in bands with fewer than 5 modes.
 */
export function evaluateBonello(modes, options = {}) {
  const { maxBandHz = 200, coincidenceToleranceHz = 0.5 } = options;

  const bands = THIRD_OCTAVE_BANDS.map((band) => {
    const inBand = modes.filter(
      (m) => m.frequency >= band.lowHz && m.frequency < band.highHz
    );
    return {
      label: band.label,
      nominalHz: band.nominalHz,
      centerHz: band.centerHz,
      lowHz: band.lowHz,
      highHz: band.highHz,
      count: inBand.length,
      axialCount: inBand.filter((m) => m.type === "axial").length,
      tangentialCount: inBand.filter((m) => m.type === "tangential").length,
      obliqueCount: inBand.filter((m) => m.type === "oblique").length,
      modes: inBand,
    };
  });

  const evaluatedBands = bands.filter((b) => b.nominalHz <= maxBandHz + 1e-6);
  const firstOccupiedIdx = evaluatedBands.findIndex((b) => b.count > 0);
  const violations = [];
  const coincidenceViolations = [];

  if (firstOccupiedIdx >= 0) {
    for (let i = firstOccupiedIdx; i < evaluatedBands.length; i++) {
      const current = evaluatedBands[i];
      if (i > firstOccupiedIdx) {
        const previous = evaluatedBands[i - 1];
        if (current.count < previous.count) {
          violations.push({
            bandLabel: current.label,
            count: current.count,
            previousLabel: previous.label,
            previousCount: previous.count,
          });
        }
      }

      if (current.count >= 2 && current.count < 5) {
        for (let a = 0; a < current.modes.length - 1; a++) {
          const m1 = current.modes[a];
          const m2 = current.modes[a + 1];
          if (Math.abs(m2.frequency - m1.frequency) <= coincidenceToleranceHz) {
            coincidenceViolations.push({
              bandLabel: current.label,
              frequencyHz: (m1.frequency + m2.frequency) / 2,
              modes: [m1.label, m2.label],
              bandCount: current.count,
            });
            break;
          }
        }
      }
    }
  }

  const monotonic = firstOccupiedIdx >= 0 && violations.length === 0;
  const passed =
    firstOccupiedIdx >= 0 && monotonic && coincidenceViolations.length === 0;

  let summary;
  if (firstOccupiedIdx < 0) {
    summary = "No modes found below 200 Hz.";
  } else if (passed) {
    summary =
      "Passes Bonello criterion: 1/3-octave mode counts climb steadily through 200 Hz with no low-count double modes.";
  } else {
    const parts = [];
    if (!monotonic) {
      parts.push(
        `mode count drops at ${violations.map((v) => v.bandLabel).join(", ")}`
      );
    }
    if (coincidenceViolations.length > 0) {
      parts.push(
        `coincident modes in sparse band(s) ${coincidenceViolations
          .map((v) => v.bandLabel)
          .join(", ")}`
      );
    }
    summary = `Fails Bonello criterion: ${parts.join("; ")}.`;
  }

  return {
    passed,
    monotonic,
    firstOccupiedBand:
      firstOccupiedIdx >= 0 ? evaluatedBands[firstOccupiedIdx].label : null,
    violations,
    coincidenceViolations,
    evaluatedBands,
    bands,
    summary,
  };
}

/**
 * Detect axial coincidences and tight low-frequency mode clusters.
 */
export function detectModeClusters(modes, options = {}) {
  const {
    maxFrequency = 200,
    axialThresholdHz = 2.5,
    axialPercentThreshold = 0.04,
    clusterWindowHz = 3.0,
  } = options;

  const warnings = [];
  const lowAxial = modes.filter(
    (m) => m.type === "axial" && m.frequency <= maxFrequency
  );

  // 1. Axial-to-axial coincidences or very tight spacing
  for (let i = 0; i < lowAxial.length - 1; i++) {
    const a = lowAxial[i];
    const b = lowAxial[i + 1];
    const diff = b.frequency - a.frequency;
    const pct = diff / a.frequency;
    if (diff <= axialThresholdHz || pct <= axialPercentThreshold) {
      const exact = diff < 0.75;
      warnings.push({
        kind: exact ? "axial-coincidence" : "axial-tight-pair",
        severity: exact ? "high" : "medium",
        centerHz: (a.frequency + b.frequency) / 2,
        spanHz: diff,
        modes: [a, b],
        message: exact
          ? `Stacked axial modes at ${a.frequency.toFixed(1)} Hz: ${a.label} (${a.axis}) and ${b.label} (${b.axis}) coincide within ${diff.toFixed(1)} Hz.`
          : `Close axial pair around ${((a.frequency + b.frequency) / 2).toFixed(1)} Hz: ${a.label} (${a.frequency.toFixed(1)} Hz) and ${b.label} (${b.frequency.toFixed(1)} Hz) sit ${diff.toFixed(1)} Hz apart.`,
      });
    }
  }

  // 2. Multi-mode pile-ups below 160 Hz that contain at least one axial mode
  const lowModes = modes.filter((m) => m.frequency <= Math.min(160, maxFrequency));
  let i = 0;
  while (i < lowModes.length) {
    let j = i;
    while (
      j + 1 < lowModes.length &&
      lowModes[j + 1].frequency - lowModes[i].frequency <= clusterWindowHz
    ) {
      j++;
    }
    const group = lowModes.slice(i, j + 1);
    const hasAxial = group.some((m) => m.type === "axial");
    if (group.length >= 3 && hasAxial) {
      const centerHz =
        (group[0].frequency + group[group.length - 1].frequency) / 2;
      const spanHz = group[group.length - 1].frequency - group[0].frequency;
      const alreadyCovered = warnings.some(
        (w) => Math.abs(w.centerHz - centerHz) <= 2.5
      );
      if (!alreadyCovered) {
        warnings.push({
          kind: "mode-cluster",
          severity: group.length >= 4 ? "high" : "medium",
          centerHz,
          spanHz,
          modes: group,
          message: `Cluster of ${group.length} modes between ${group[0].frequency.toFixed(1)} and ${group[group.length - 1].frequency.toFixed(1)} Hz (${group
            .map((m) => m.label)
            .join(", ")}).`,
        });
      }
      i = j + 1;
    } else {
      i++;
    }
  }

  warnings.sort((a, b) => a.centerHz - b.centerHz);
  return warnings;
}

/**
 * Schroeder transition frequency separating modal behavior from diffuse/ray acoustics.
 * f_s ≈ 2000 * sqrt(RT60 / V) where V is room volume in cubic meters.
 */
export function calculateSchroederFrequency(volumeM3, rt60Seconds = 0.35) {
  if (!Number.isFinite(volumeM3) || volumeM3 <= 0) {
    throw new RangeError("volumeM3 must be a positive finite number");
  }
  if (!Number.isFinite(rt60Seconds) || rt60Seconds <= 0) {
    throw new RangeError("rt60Seconds must be a positive finite number");
  }
  const frequencyHz = 2000 * Math.sqrt(rt60Seconds / volumeM3);
  return {
    frequencyHz,
    rayAcousticsHz: 4 * frequencyHz,
    volumeM3,
    rt60Seconds,
  };
}

/**
 * Full rectangular room mode analysis.
 */
export function analyzeRoomModes(options) {
  const {
    length,
    width,
    height,
    maxFrequency = 300,
    rt60Seconds = 0.35,
  } = options || {};
  assertPositiveDimension("length", length);
  assertPositiveDimension("width", width);
  assertPositiveDimension("height", height);

  const speedOfSound = resolveSpeedOfSound(options);
  const volumeM3 = length * width * height;
  const surfaceAreaM2 = 2 * (length * width + length * height + width * height);
  const modes = calculateRoomModes({
    length,
    width,
    height,
    maxFrequency,
    speedOfSound,
  });

  const axial = modes.filter((m) => m.type === "axial");
  const tangential = modes.filter((m) => m.type === "tangential");
  const oblique = modes.filter((m) => m.type === "oblique");

  const bolt = checkBoltArea(length, width, height);
  const bonello = evaluateBonello(modes);
  const clusters = detectModeClusters(modes);
  const schroeder = calculateSchroederFrequency(volumeM3, rt60Seconds);

  return {
    dimensions: { length, width, height },
    volumeM3,
    surfaceAreaM2,
    speedOfSound,
    maxFrequency,
    modes,
    counts: {
      total: modes.length,
      axial: axial.length,
      tangential: tangential.length,
      oblique: oblique.length,
    },
    lowestMode: modes[0] || null,
    bolt,
    bonello,
    clusters,
    schroeder,
    caveats: ROOM_MODE_CAVEATS,
  };
}
