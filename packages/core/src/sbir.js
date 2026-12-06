/**
 * Speaker-Boundary Interference Response (SBIR) and 3D First-Reflection Geometry.
 *
 * Coordinate convention (meters):
 *   x: 0 at front wall (behind monitors), L at rear wall (behind listener)
 *   y: 0 at left wall, W at right wall
 *   z: 0 at floor, H at ceiling
 */

import { resolveSpeedOfSound } from "./modes.js";

export const SBIR_CAVEATS = [
  "Quarter-wave SBIR nulls (f = c / 4d) assume a point source near a rigid wall. Real monitor cabinets have depth, front-baffle diffraction, and ports, so acoustic center sits between the woofer cone and rear port.",
  "Drywall and timber-frame front walls flex below 100 Hz, softening the theoretical cancellation compared to concrete or brick.",
  "Desk and console surfaces create an additional early comb-filter reflection not shown in bare-room wall geometry. Always confirm final placement with a sweep in REW.",
];

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function dist3D(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/**
 * Generate sensible symmetric monitor and listening coordinates for a rectangular room.
 * Defaults to the 38% listening rule along room length and an equilateral stereo triangle
 * clamped cleanly away from side walls.
 */
export function getDefaultPositions(room, options = {}) {
  const { length, width, height } = room;
  const listenerRatio = clamp(options.listenerRatio ?? 0.38, 0.18, 0.78);
  const earHeight = clamp(options.earHeight ?? 1.2, 0.5, Math.max(0.6, height - 0.35));

  const listenerX = clamp(length * listenerRatio, 0.6, Math.max(0.7, length - 0.5));
  const defaultSpeakerX = clamp(
    options.speakerFrontOffset ?? Math.min(0.65, length * 0.14),
    0.12,
    Math.max(0.2, listenerX - 0.65)
  );

  const depthToListener = Math.max(0.6, listenerX - defaultSpeakerX);
  const idealSeparation = (2 / Math.sqrt(3)) * depthToListener;
  const minSideClearance = Math.min(0.45, width * 0.15);
  const maxSeparation = Math.max(0.4, width - 2 * minSideClearance);
  const separation = clamp(idealSeparation, 0.4, maxSeparation);

  const centerY = width / 2;
  return {
    leftSpeaker: {
      x: defaultSpeakerX,
      y: centerY - separation / 2,
      z: earHeight,
    },
    rightSpeaker: {
      x: defaultSpeakerX,
      y: centerY + separation / 2,
      z: earHeight,
    },
    listener: {
      x: listenerX,
      y: centerY,
      z: earHeight,
    },
  };
}

/**
 * Compute quarter-wave SBIR null and half-wave peak frequencies for a perpendicular
 * distance d (meters) from speaker acoustic center to a rigid boundary.
 *
 * First cancellation null: f_1 = c / (4 * d)
 * First reinforcement peak: f_p1 = c / (2 * d)
 */
export function calculateQuarterWaveNulls(distanceM, speedOfSound = 343) {
  if (!Number.isFinite(distanceM) || distanceM <= 0) {
    throw new RangeError("distanceM must be a positive finite number");
  }
  if (!Number.isFinite(speedOfSound) || speedOfSound <= 0) {
    throw new RangeError("speedOfSound must be a positive finite number");
  }

  const firstNullHz = speedOfSound / (4 * distanceM);
  const firstPeakHz = speedOfSound / (2 * distanceM);
  const secondNullHz = (3 * speedOfSound) / (4 * distanceM);
  const thirdNullHz = (5 * speedOfSound) / (4 * distanceM);

  return {
    distanceM,
    firstNullHz,
    firstPeakHz,
    secondNullHz,
    thirdNullHz,
  };
}

/**
 * Compute the exact 3D first-reflection mirror point on a room boundary surface
 * using the image-source method (exact law of reflection: angle_i === angle_r).
 *
 * @param {{ x: number, y: number, z: number }} source
 * @param {{ x: number, y: number, z: number }} listener
 * @param {"front"|"rear"|"left"|"right"|"floor"|"ceiling"} surface
 * @param {{ length: number, width: number, height: number }} room
 * @param {number} [speedOfSound=343]
 */
export function calculateMirrorPoint(
  source,
  listener,
  surface,
  room,
  speedOfSound = 343
) {
  const { length: L, width: W, height: H } = room;
  let image;
  let normal;

  switch (surface) {
    case "front":
      image = { x: -source.x, y: source.y, z: source.z };
      normal = { x: 1, y: 0, z: 0 };
      break;
    case "rear":
      image = { x: 2 * L - source.x, y: source.y, z: source.z };
      normal = { x: -1, y: 0, z: 0 };
      break;
    case "left":
      image = { x: source.x, y: -source.y, z: source.z };
      normal = { x: 0, y: 1, z: 0 };
      break;
    case "right":
      image = { x: source.x, y: 2 * W - source.y, z: source.z };
      normal = { x: 0, y: -1, z: 0 };
      break;
    case "floor":
      image = { x: source.x, y: source.y, z: -source.z };
      normal = { x: 0, y: 0, z: 1 };
      break;
    case "ceiling":
      image = { x: source.x, y: source.y, z: 2 * H - source.z };
      normal = { x: 0, y: 0, z: -1 };
      break;
    default:
      throw new RangeError(`Unknown boundary surface: ${surface}`);
  }

  let t;
  if (surface === "front") {
    t = source.x / (source.x + listener.x);
  } else if (surface === "rear") {
    t = (L - source.x) / (2 * L - source.x - listener.x);
  } else if (surface === "left") {
    t = source.y / (source.y + listener.y);
  } else if (surface === "right") {
    t = (W - source.y) / (2 * W - source.y - listener.y);
  } else if (surface === "floor") {
    t = source.z / (source.z + listener.z);
  } else {
    t = (H - source.z) / (2 * H - source.z - listener.z);
  }

  const point = {
    x: image.x + t * (listener.x - image.x),
    y: image.y + t * (listener.y - image.y),
    z: image.z + t * (listener.z - image.z),
  };

  // Snap exact plane coordinate to remove floating-point noise
  if (surface === "front") point.x = 0;
  if (surface === "rear") point.x = L;
  if (surface === "left") point.y = 0;
  if (surface === "right") point.y = W;
  if (surface === "floor") point.z = 0;
  if (surface === "ceiling") point.z = H;

  const directDistanceM = dist3D(source, listener);
  const leg1 = dist3D(source, point);
  const leg2 = dist3D(point, listener);
  const reflectedDistanceM = leg1 + leg2;
  const pathDeltaM = Math.max(0, reflectedDistanceM - directDistanceM);
  const delayMs = (pathDeltaM / speedOfSound) * 1000;
  const combFirstNullHz =
    pathDeltaM > 1e-6 ? speedOfSound / (2 * pathDeltaM) : Infinity;

  // Compute exact incidence & reflection angles relative to surface normal
  const vIn = {
    x: (source.x - point.x) / (leg1 || 1),
    y: (source.y - point.y) / (leg1 || 1),
    z: (source.z - point.z) / (leg1 || 1),
  };
  const vOut = {
    x: (listener.x - point.x) / (leg2 || 1),
    y: (listener.y - point.y) / (leg2 || 1),
    z: (listener.z - point.z) / (leg2 || 1),
  };
  const dotIn = clamp(
    vIn.x * normal.x + vIn.y * normal.y + vIn.z * normal.z,
    -1,
    1
  );
  const dotOut = clamp(
    vOut.x * normal.x + vOut.y * normal.y + vOut.z * normal.z,
    -1,
    1
  );

  return {
    surface,
    point,
    directDistanceM,
    reflectedDistanceM,
    pathDeltaM,
    delayMs,
    combFirstNullHz,
    incidenceAngleDeg: (Math.acos(dotIn) * 180) / Math.PI,
    reflectionAngleDeg: (Math.acos(dotOut) * 180) / Math.PI,
  };
}

function classifySbirBand(firstNullHz) {
  if (firstNullHz >= 55 && firstNullHz <= 220) {
    return {
      zone: "critical-low-mid",
      note: "Falls inside the main bass/low-mid band (55 to 220 Hz) where porous panels need depth and an air gap.",
    };
  }
  if (firstNullHz > 220) {
    return {
      zone: "absorbable-mid",
      note: "High enough for a 100 mm mineral-wool panel with an air gap to damp cleanly.",
    };
  }
  return {
    zone: "sub-bass",
    note: "Very deep null below 55 Hz; porous treatment needs thick corner traps or flush mounting.",
  };
}

function analyzeSpeakerBoundaries(speaker, room, speedOfSound) {
  const { length, width, height } = room;
  const distances = {
    frontWall: Math.max(0.02, speaker.x),
    leftWall: Math.max(0.02, speaker.y),
    rightWall: Math.max(0.02, width - speaker.y),
    ceiling: Math.max(0.02, height - speaker.z),
    floor: Math.max(0.02, speaker.z),
    rearWall: Math.max(0.02, length - speaker.x),
  };

  const result = {};
  for (const [key, d] of Object.entries(distances)) {
    const nulls = calculateQuarterWaveNulls(d, speedOfSound);
    const band = classifySbirBand(nulls.firstNullHz);
    result[key] = {
      boundary: key,
      ...nulls,
      zone: band.zone,
      note: band.note,
    };
  }
  return result;
}

/**
 * Full SBIR and first-reflection geometry analysis for a stereo monitor setup.
 */
export function analyzeSbirAndReflections(options) {
  const { room } = options || {};
  if (
    !room ||
    !Number.isFinite(room.length) ||
    !Number.isFinite(room.width) ||
    !Number.isFinite(room.height) ||
    room.length <= 0 ||
    room.width <= 0 ||
    room.height <= 0
  ) {
    throw new RangeError("room must provide positive finite length, width, and height in meters");
  }

  const speedOfSound = resolveSpeedOfSound(options);
  const defaults = getDefaultPositions(room, options);

  const leftSpeaker = options.leftSpeaker
    ? {
        x: clamp(options.leftSpeaker.x, 0.05, room.length - 0.05),
        y: clamp(options.leftSpeaker.y, 0.05, room.width - 0.05),
        z: clamp(options.leftSpeaker.z ?? defaults.leftSpeaker.z, 0.1, room.height - 0.1),
      }
    : defaults.leftSpeaker;

  const rightSpeaker = options.rightSpeaker
    ? {
        x: clamp(options.rightSpeaker.x, 0.05, room.length - 0.05),
        y: clamp(options.rightSpeaker.y, 0.05, room.width - 0.05),
        z: clamp(options.rightSpeaker.z ?? defaults.rightSpeaker.z, 0.1, room.height - 0.1),
      }
    : defaults.rightSpeaker;

  const listener = options.listener
    ? {
        x: clamp(options.listener.x, 0.1, room.length - 0.1),
        y: clamp(options.listener.y, 0.1, room.width - 0.1),
        z: clamp(options.listener.z ?? defaults.listener.z, 0.2, room.height - 0.15),
      }
    : defaults.listener;

  const sbirLeft = analyzeSpeakerBoundaries(leftSpeaker, room, speedOfSound);
  const sbirRight = analyzeSpeakerBoundaries(rightSpeaker, room, speedOfSound);

  // Listener-to-rear-wall quarter-wave null (affects listener directly)
  const listenerRearDist = Math.max(0.05, room.length - listener.x);
  const listenerRearNull = {
    boundary: "listenerRearWall",
    ...calculateQuarterWaveNulls(listenerRearDist, speedOfSound),
    ...classifySbirBand(speedOfSound / (4 * listenerRearDist)),
  };

  // Primary summary table (nearest side wall for left speaker, front wall, ceiling, floor, listener rear)
  const primarySbir = [
    { label: "Front wall (behind L monitor)", speaker: "L", ...sbirLeft.frontWall },
    { label: "Left side wall (near L monitor)", speaker: "L", ...sbirLeft.leftWall },
    { label: "Right side wall (near R monitor)", speaker: "R", ...sbirRight.rightWall },
    { label: "Ceiling (above L monitor)", speaker: "L", ...sbirLeft.ceiling },
    { label: "Floor (below L monitor)", speaker: "L", ...sbirLeft.floor },
    { label: "Rear wall (behind listener)", speaker: "MLP", ...listenerRearNull },
  ];

  // Exact 3D first-reflection mirror points for both speakers
  const surfaces = ["left", "right", "ceiling", "floor", "rear", "front"];
  const reflections = { left: {}, right: {} };
  for (const surface of surfaces) {
    reflections.left[surface] = calculateMirrorPoint(
      leftSpeaker,
      listener,
      surface,
      room,
      speedOfSound
    );
    reflections.right[surface] = calculateMirrorPoint(
      rightSpeaker,
      listener,
      surface,
      room,
      speedOfSound
    );
  }

  // Broadband first-reflection panel placement guides (center & coverage span)
  const panelGuides = {
    leftWall: {
      surface: "left",
      primaryPoint: reflections.left.left.point,
      crossPoint: reflections.right.left.point,
      centerX: (reflections.left.left.point.x + reflections.right.left.point.x) / 2,
      spanX: Math.abs(reflections.right.left.point.x - reflections.left.left.point.x),
      centerZ: (reflections.left.left.point.z + reflections.right.left.point.z) / 2,
      primaryDelayMs: reflections.left.left.delayMs,
    },
    rightWall: {
      surface: "right",
      primaryPoint: reflections.right.right.point,
      crossPoint: reflections.left.right.point,
      centerX: (reflections.right.right.point.x + reflections.left.right.point.x) / 2,
      spanX: Math.abs(reflections.left.right.point.x - reflections.right.right.point.x),
      centerZ: (reflections.right.right.point.z + reflections.left.right.point.z) / 2,
      primaryDelayMs: reflections.right.right.delayMs,
    },
    ceilingCloud: {
      surface: "ceiling",
      leftPoint: reflections.left.ceiling.point,
      rightPoint: reflections.right.ceiling.point,
      centerX: (reflections.left.ceiling.point.x + reflections.right.ceiling.point.x) / 2,
      centerY: (reflections.left.ceiling.point.y + reflections.right.ceiling.point.y) / 2,
      spanY: Math.abs(reflections.right.ceiling.point.y - reflections.left.ceiling.point.y),
      primaryDelayMs: Math.min(
        reflections.left.ceiling.delayMs,
        reflections.right.ceiling.delayMs
      ),
    },
    rearWall: {
      surface: "rear",
      leftPoint: reflections.left.rear.point,
      rightPoint: reflections.right.rear.point,
      centerY: (reflections.left.rear.point.y + reflections.right.rear.point.y) / 2,
      spanY: Math.abs(reflections.right.rear.point.y - reflections.left.rear.point.y),
      centerZ: (reflections.left.rear.point.z + reflections.right.rear.point.z) / 2,
      primaryDelayMs: Math.min(
        reflections.left.rear.delayMs,
        reflections.right.rear.delayMs
      ),
    },
  };

  // Stereo listening triangle metrics
  const speakerSeparationM = dist3D(leftSpeaker, rightSpeaker);
  const leftToListenerM = dist3D(leftSpeaker, listener);
  const rightToListenerM = dist3D(rightSpeaker, listener);
  const symmetryDeltaM = Math.abs(leftToListenerM - rightToListenerM);

  const vL = {
    x: leftSpeaker.x - listener.x,
    y: leftSpeaker.y - listener.y,
    z: leftSpeaker.z - listener.z,
  };
  const vR = {
    x: rightSpeaker.x - listener.x,
    y: rightSpeaker.y - listener.y,
    z: rightSpeaker.z - listener.z,
  };
  const dotLR = clamp(
    (vL.x * vR.x + vL.y * vR.y + vL.z * vR.z) /
      ((leftToListenerM * rightToListenerM) || 1),
    -1,
    1
  );
  const stereoAngleDeg = (Math.acos(dotLR) * 180) / Math.PI;

  return {
    room,
    speedOfSound,
    positions: { leftSpeaker, rightSpeaker, listener },
    stereo: {
      speakerSeparationM,
      leftToListenerM,
      rightToListenerM,
      symmetryDeltaM,
      stereoAngleDeg,
      listenerDepthRatio: listener.x / room.length,
      isSymmetric: symmetryDeltaM < 0.05 && Math.abs(listener.y - room.width / 2) < 0.05,
    },
    sbir: {
      left: sbirLeft,
      right: sbirRight,
      listenerRear: listenerRearNull,
      primary: primarySbir,
    },
    reflections,
    panelGuides,
    caveats: SBIR_CAVEATS,
  };
}
