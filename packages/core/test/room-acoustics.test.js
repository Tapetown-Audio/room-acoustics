import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  speedOfSoundFromTemperature,
  checkBoltArea,
  calculateRoomModes,
  evaluateBonello,
  detectModeClusters,
  calculateSchroederFrequency,
  analyzeRoomModes,
  getDefaultPositions,
  calculateQuarterWaveNulls,
  calculateMirrorPoint,
  analyzeSbirAndReflections,
  ABSORBER_PRESETS,
  THIN_FOAM_BASELINE,
  calculateMikiPoint,
  calculateMikiCurve,
  compareAbsorbers,
  analyzeStudioRoom,
  formatRoomReportMarkdown,
  formatRoomReportJson,
} from "../src/index.js";

function approxEqual(actual, expected, tolerance, label = "") {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${label}: expected ${expected} (+/- ${tolerance}), got ${actual}`
  );
}

test("Room modes match textbook axial, tangential, and oblique values for 5.0 x 4.0 x 2.7 m at 343 m/s", () => {
  const modes = calculateRoomModes({
    length: 5.0,
    width: 4.0,
    height: 2.7,
    speedOfSound: 343,
    maxFrequency: 300,
  });

  const findMode = (nx, ny, nz) =>
    modes.find((m) => m.nx === nx && m.ny === ny && m.nz === nz);

  const m100 = findMode(1, 0, 0);
  const m010 = findMode(0, 1, 0);
  const m001 = findMode(0, 0, 1);
  const m200 = findMode(2, 0, 0);
  const m110 = findMode(1, 1, 0);
  const m101 = findMode(1, 0, 1);
  const m111 = findMode(1, 1, 1);

  assert.ok(m100 && m010 && m001 && m200 && m110 && m101 && m111);

  assert.equal(m100.type, "axial");
  assert.equal(m100.axis, "length");
  approxEqual(m100.frequency, 34.3, 1e-6, "(1,0,0)");

  assert.equal(m010.type, "axial");
  assert.equal(m010.axis, "width");
  approxEqual(m010.frequency, 42.875, 1e-6, "(0,1,0)");

  assert.equal(m001.type, "axial");
  assert.equal(m001.axis, "height");
  approxEqual(m001.frequency, 343 / 5.4, 1e-6, "(0,0,1)");

  assert.equal(m200.type, "axial");
  approxEqual(m200.frequency, 68.6, 1e-6, "(2,0,0)");

  assert.equal(m110.type, "tangential");
  approxEqual(
    m110.frequency,
    171.5 * Math.sqrt(1 / 25 + 1 / 16),
    1e-6,
    "(1,1,0)"
  );

  assert.equal(m101.type, "tangential");
  approxEqual(
    m101.frequency,
    171.5 * Math.sqrt(1 / 25 + 1 / (2.7 * 2.7)),
    1e-6,
    "(1,0,1)"
  );

  assert.equal(m111.type, "oblique");
  approxEqual(
    m111.frequency,
    171.5 * Math.sqrt(1 / 25 + 1 / 16 + 1 / (2.7 * 2.7)),
    1e-6,
    "(1,1,1)"
  );

  // Confirm ascending sort order and cutoff
  for (let i = 1; i < modes.length; i++) {
    assert.ok(modes[i].frequency >= modes[i - 1].frequency - 1e-9);
    assert.ok(modes[i].frequency <= 300 + 1e-9);
  }
});

test("Temperature adjusts speed of sound and shifts modal frequencies proportionally", () => {
  const c10 = speedOfSoundFromTemperature(10);
  const c25 = speedOfSoundFromTemperature(25);
  approxEqual(c10, 337.36, 1e-6, "10 C");
  approxEqual(c25, 346.45, 1e-6, "25 C");

  const cold = calculateRoomModes({
    length: 5,
    width: 4,
    height: 2.7,
    temperatureC: 10,
  });
  const warm = calculateRoomModes({
    length: 5,
    width: 4,
    height: 2.7,
    temperatureC: 25,
  });

  approxEqual(warm[0].frequency / cold[0].frequency, c25 / c10, 1e-6, "temp ratio");
});

test("Bolt-area check passes well-proportioned rooms and rejects cubes and degenerate ratios", () => {
  assert.equal(checkBoltArea(5.0, 4.0, 2.7).inBoltArea, true);
  assert.equal(checkBoltArea(1.9, 1.4, 1.0).inBoltArea, true); // Louden
  assert.equal(checkBoltArea(1.54, 1.28, 1.0).inBoltArea, true); // Sepmeyer B
  assert.equal(checkBoltArea(2.33, 1.60, 1.0).inBoltArea, true); // Sepmeyer C

  assert.equal(checkBoltArea(3.0, 3.0, 3.0).inBoltArea, false); // Cube
  assert.equal(checkBoltArea(6.0, 3.0, 3.0).inBoltArea, false); // Double cube
  assert.equal(checkBoltArea(4.5, 4.5, 3.0).inBoltArea, false); // Square floor
  assert.equal(checkBoltArea(9.0, 3.0, 2.5).inBoltArea, false); // Long corridor
});

test("Bonello 1/3-octave criterion passes well-proportioned rooms and fails degenerate cubes", () => {
  const goodModes = calculateRoomModes({
    length: 5.0,
    width: 4.0,
    height: 2.7,
    speedOfSound: 343,
  });
  const goodBonello = evaluateBonello(goodModes);
  assert.equal(goodBonello.monotonic, true);
  assert.equal(goodBonello.passed, true);

  const cubeModes = calculateRoomModes({
    length: 3.0,
    width: 3.0,
    height: 3.0,
    speedOfSound: 343,
  });
  const cubeBonello = evaluateBonello(cubeModes);
  assert.equal(cubeBonello.passed, false);
  assert.ok(
    cubeBonello.coincidenceViolations.length > 0 || !cubeBonello.monotonic
  );

  const cubeWarnings = detectModeClusters(cubeModes);
  assert.ok(cubeWarnings.some((w) => w.severity === "high"));
});

test("Schroeder transition frequency matches 2000 * sqrt(RT60 / V)", () => {
  const volume = 5.0 * 4.0 * 2.7; // 54 m^3
  const res = calculateSchroederFrequency(volume, 0.35);
  const expected = 2000 * Math.sqrt(0.35 / 54);
  approxEqual(res.frequencyHz, expected, 1e-6, "Schroeder f_s");
  approxEqual(res.rayAcousticsHz, 4 * expected, 1e-6, "4 * f_s");
});

test("SBIR quarter-wave null math matches f = c / (4 * d) and harmonics", () => {
  const halfMeter = calculateQuarterWaveNulls(0.5, 343);
  approxEqual(halfMeter.firstNullHz, 171.5, 1e-6, "0.5m first null");
  approxEqual(halfMeter.firstPeakHz, 343.0, 1e-6, "0.5m first peak");
  approxEqual(halfMeter.secondNullHz, 514.5, 1e-6, "0.5m second null");

  const oneMeter = calculateQuarterWaveNulls(1.0, 343);
  approxEqual(oneMeter.firstNullHz, 85.75, 1e-6, "1.0m first null");
  approxEqual(oneMeter.firstPeakHz, 171.5, 1e-6, "1.0m first peak");
});

test("3D law-of-reflection mirror points obey angle_i == angle_r on every boundary", () => {
  const room = { length: 5.0, width: 4.0, height: 2.7 };
  const source = { x: 0.7, y: 1.15, z: 1.25 };
  const listener = { x: 1.9, y: 2.1, z: 1.15 }; // deliberately slightly asymmetric

  const surfaces = ["left", "right", "ceiling", "floor", "front", "rear"];
  for (const surface of surfaces) {
    const ref = calculateMirrorPoint(source, listener, surface, room, 343);

    // Angle of incidence must equal angle of reflection identically
    approxEqual(
      ref.incidenceAngleDeg,
      ref.reflectionAngleDeg,
      1e-6,
      `${surface} law of reflection`
    );

    // Point lies on boundary plane and inside room extents
    assert.ok(ref.point.x >= -1e-9 && ref.point.x <= room.length + 1e-9);
    assert.ok(ref.point.y >= -1e-9 && ref.point.y <= room.width + 1e-9);
    assert.ok(ref.point.z >= -1e-9 && ref.point.z <= room.height + 1e-9);

    if (surface === "left") approxEqual(ref.point.y, 0, 1e-9, "left plane");
    if (surface === "right") approxEqual(ref.point.y, room.width, 1e-9, "right plane");
    if (surface === "ceiling") approxEqual(ref.point.z, room.height, 1e-9, "ceiling plane");
    if (surface === "floor") approxEqual(ref.point.z, 0, 1e-9, "floor plane");
    if (surface === "front") approxEqual(ref.point.x, 0, 1e-9, "front plane");
    if (surface === "rear") approxEqual(ref.point.x, room.length, 1e-9, "rear plane");

    // Reflected path is longer than direct path
    assert.ok(ref.reflectedDistanceM > ref.directDistanceM);
    assert.ok(ref.delayMs > 0);
  }

  // Exact analytical check on left wall: t = y_s / (y_s + y_m)
  const leftRef = calculateMirrorPoint(source, listener, "left", room, 343);
  const tExpected = source.y / (source.y + listener.y);
  approxEqual(
    leftRef.point.x,
    source.x + tExpected * (listener.x - source.x),
    1e-9,
    "left mirror x"
  );
});

test("SBIR full analysis produces symmetric default layout at 38% room length", () => {
  const room = { length: 5.0, width: 4.0, height: 2.7 };
  const positions = getDefaultPositions(room);
  approxEqual(positions.listener.x, 1.9, 1e-6, "38% of 5.0m");
  approxEqual(positions.listener.y, 2.0, 1e-6, "centered width");

  const analysis = analyzeSbirAndReflections({ room, speedOfSound: 343 });
  assert.equal(analysis.stereo.isSymmetric, true);
  approxEqual(analysis.stereo.listenerDepthRatio, 0.38, 1e-6, "38% rule");
  assert.equal(analysis.sbir.primary.length, 6);
  assert.ok(analysis.panelGuides.leftWall.centerX > 0);
  assert.ok(analysis.panelGuides.ceilingCloud.centerX > 0);
});

test("Miki (1990) porous absorber stays strictly within 0 <= alpha <= 1 and models air-gap bass gain", () => {
  // Check bounds across all presets, thicknesses, and air gaps including half-wave resonance
  for (const preset of ABSORBER_PRESETS) {
    for (const thicknessMm of [25, 100, 200]) {
      for (const airGapMm of [0, 50, 100, 200]) {
        const curve = calculateMikiCurve({
          thicknessMm,
          airGapMm,
          flowResistivity: preset.flowResistivity,
          speedOfSound: 343,
        });
        for (const pt of curve.points) {
          assert.ok(
            Number.isFinite(pt.alpha) && pt.alpha >= 0 && pt.alpha <= 1,
            `alpha out of bounds (${pt.alpha}) at ${pt.frequencyHz} Hz for ${preset.id}`
          );
        }
      }
    }
  }

  // Exact air-gap half-wavelength singularity check: dAir = 0.1 m, c = 343 => f = 1715 Hz (k0*dAir = pi)
  const atHalfWave = calculateMikiPoint(1715, {
    thicknessMm: 100,
    airGapMm: 100,
    flowResistivity: 12000,
    speedOfSound: 343,
  });
  assert.ok(Number.isFinite(atHalfWave.alpha));
  assert.ok(atHalfWave.alpha >= 0 && atHalfWave.alpha <= 1);

  // Zero thickness must return zero absorption
  const zeroPanel = calculateMikiPoint(500, { thicknessMm: 0, airGapMm: 100 });
  assert.equal(zeroPanel.alpha, 0);

  // Air gap physics: 100 mm panel + 100 mm air gap must absorb noticeably more at 125 Hz than 0 mm air gap
  const noGap = calculateMikiCurve({
    thicknessMm: 100,
    airGapMm: 0,
    flowResistivity: 12000,
    speedOfSound: 343,
  });
  const withGap = calculateMikiCurve({
    thicknessMm: 100,
    airGapMm: 100,
    flowResistivity: 12000,
    speedOfSound: 343,
  });
  assert.ok(
    withGap.octaveBands["125"] > noGap.octaveBands["125"] + 0.15,
    `Expected strong 125 Hz boost with air gap: noGap=${noGap.octaveBands["125"].toFixed(3)}, withGap=${withGap.octaveBands["125"].toFixed(3)}`
  );
  assert.ok(
    withGap.halfAbsorbHz < noGap.halfAbsorbHz,
    "Air gap should push 50% absorption cutoff lower in frequency"
  );

  // Comparison against 25 mm thin foam: mineral wool crushes foam at 125 Hz & 250 Hz
  const comparison = compareAbsorbers(
    { thicknessMm: 100, airGapMm: 100, flowResistivity: 12000, speedOfSound: 343 },
    THIN_FOAM_BASELINE
  );
  assert.ok(comparison.reference.octaveBands["125"] < 0.12);
  assert.ok(comparison.primary.octaveBands["125"] > 0.55);
  assert.ok(comparison.reference.octaveBands["4000"] > 0.70);
  assert.ok(comparison.lowMidGainAt125Hz > 0.45);
});

test("Unified room analysis and Markdown/JSON report exporters work in metric and imperial", () => {
  const analysis = analyzeStudioRoom({
    room: { length: 5.0, width: 4.0, height: 2.7 },
    speedOfSound: 343,
    rt60Seconds: 0.35,
    absorber: { thicknessMm: 100, airGapMm: 100, flowResistivity: 12000 },
  });

  assert.equal(analysis.modes.bolt.inBoltArea, true);
  assert.equal(analysis.modes.bonello.passed, true);
  assert.ok(analysis.caveats.length >= 6);

  const mdMetric = formatRoomReportMarkdown(analysis, { unitSystem: "metric" });
  const mdImperial = formatRoomReportMarkdown(analysis, { unitSystem: "imperial" });
  assert.ok(mdMetric.includes("5.00 m x 4.00 m x 2.70 m"));
  assert.ok(mdImperial.includes("16' 4.9\""));
  assert.equal(mdMetric.includes("\u2014"), false, "No em-dashes in Markdown report");

  const jsonStr = formatRoomReportJson(analysis);
  const parsed = JSON.parse(jsonStr);
  assert.equal(parsed.tool, "@tapetown-audio/room-acoustics");
  assert.equal(parsed.summary.inBoltArea, true);
  assert.equal(parsed.summary.bonelloPassed, true);
});

test("Absorber preset buttons on the page match the presets in the library", () => {
  const html = readFileSync(new URL("../../../site/public/index.html", import.meta.url), "utf8");
  const onPage = [...html.matchAll(/abs-preset-btn" data-sigma="(\d+)" data-thick="(\d+)" data-gap="(\d+)"/g)]
    .map((m) => m.slice(1).map(Number));
  const inCore = ABSORBER_PRESETS.map((p) => [p.flowResistivity, p.recommendedThicknessMm, p.recommendedAirGapMm]);
  assert.deepEqual(onPage, inCore);
  assert.equal(ABSORBER_PRESETS.find((p) => p.id === "rockwool-rw3").flowResistivity, 28000);
});
