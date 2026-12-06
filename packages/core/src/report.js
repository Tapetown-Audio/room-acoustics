/**
 * Unified room analysis runner and Markdown / JSON acoustic spec-sheet exporter.
 */

import { analyzeRoomModes } from "./modes.js";
import { analyzeSbirAndReflections } from "./sbir.js";
import { compareAbsorbers, THIN_FOAM_BASELINE } from "./absorber.js";

const METERS_TO_FEET = 3.280839895;
const MM_TO_INCHES = 1 / 25.4;

export function formatLength(meters, unitSystem = "metric") {
  if (unitSystem === "imperial") {
    const totalInches = meters * 39.37007874;
    const feet = Math.floor(totalInches / 12);
    const inches = totalInches - feet * 12;
    return `${feet}' ${inches.toFixed(1)}"`;
  }
  return `${meters.toFixed(2)} m`;
}

export function formatSmallLength(meters, unitSystem = "metric") {
  if (unitSystem === "imperial") {
    const inches = meters * 39.37007874;
    return `${inches.toFixed(1)} in`;
  }
  return `${Math.round(meters * 100)} cm`;
}

export function formatThickness(mm, unitSystem = "metric") {
  if (unitSystem === "imperial") {
    return `${(mm * MM_TO_INCHES).toFixed(1)} in`;
  }
  return `${Math.round(mm)} mm`;
}

/**
 * Run all three acoustic models (Room Modes, SBIR & First Reflections, Porous Absorber)
 * in one unified call.
 */
export function analyzeStudioRoom(options) {
  const {
    room,
    temperatureC = 20,
    speedOfSound,
    rt60Seconds = 0.35,
    maxFrequency = 300,
    leftSpeaker,
    rightSpeaker,
    listener,
    listenerRatio = 0.38,
    absorber = {
      thicknessMm: 100,
      airGapMm: 100,
      flowResistivity: 12000,
    },
    referenceAbsorber = THIN_FOAM_BASELINE,
  } = options || {};

  const modes = analyzeRoomModes({
    length: room.length,
    width: room.width,
    height: room.height,
    temperatureC,
    speedOfSound,
    rt60Seconds,
    maxFrequency,
  });

  const geometry = analyzeSbirAndReflections({
    room,
    leftSpeaker,
    rightSpeaker,
    listener,
    listenerRatio,
    speedOfSound: modes.speedOfSound,
  });

  const absorberComparison = compareAbsorbers(
    {
      thicknessMm: absorber.thicknessMm ?? 100,
      airGapMm: absorber.airGapMm ?? 100,
      flowResistivity: absorber.flowResistivity ?? 12000,
      speedOfSound: modes.speedOfSound,
    },
    referenceAbsorber
  );

  return {
    schemaVersion: "1.0.0",
    tool: "@tapetown-audio/room-acoustics",
    generatedAt: new Date().toISOString(),
    modes,
    geometry,
    absorber: absorberComparison,
    caveats: [
      ...modes.caveats,
      ...geometry.caveats,
      ...absorberComparison.primary.caveats,
    ],
  };
}

/**
 * Export a clean plain-Markdown room acoustics spec sheet.
 */
export function formatRoomReportMarkdown(analysis, options = {}) {
  const unit = options.unitSystem === "imperial" ? "imperial" : "metric";
  const { modes, geometry, absorber } = analysis;
  const { length, width, height } = modes.dimensions;
  const volStr =
    unit === "imperial"
      ? `${(modes.volumeM3 * METERS_TO_FEET ** 3).toFixed(0)} ft^3 (${modes.volumeM3.toFixed(1)} m^3)`
      : `${modes.volumeM3.toFixed(1)} m^3`;

  const lines = [];
  lines.push("# Studio Room Acoustics Spec Sheet");
  lines.push("");
  lines.push("Generated locally with @tapetown-audio/room-acoustics (https://acoustics.tapetownstudio.com/).");
  lines.push("");
  lines.push("## 1. Room Dimensions & Summary");
  lines.push("");
  lines.push(`- Dimensions (L x W x H): ${formatLength(length, unit)} x ${formatLength(width, unit)} x ${formatLength(height, unit)}`);
  lines.push(`- Volume: ${volStr}`);
  lines.push(`- Speed of sound: ${modes.speedOfSound.toFixed(1)} m/s`);
  lines.push(`- Normalized ratio: ${modes.bolt.normalizedRatio} (${modes.bolt.inBoltArea ? "inside Bolt area" : "outside Bolt area"})`);
  lines.push(`- Bonello 1/3-octave check (to 200 Hz): ${modes.bonello.passed ? "PASS" : "FAIL"}`);
  lines.push(`- Schroeder frequency (RT60 = ${modes.schroeder.rt60Seconds.toFixed(2)} s): ${Math.round(modes.schroeder.frequencyHz)} Hz (specular ray acoustics above ~${Math.round(modes.schroeder.rayAcousticsHz)} Hz)`);
  lines.push(`- Modes up to ${modes.maxFrequency} Hz: ${modes.counts.total} total (${modes.counts.axial} axial, ${modes.counts.tangential} tangential, ${modes.counts.oblique} oblique)`);
  lines.push("");

  lines.push("## 2. Lowest Axial Room Modes");
  lines.push("");
  lines.push("| Mode | Axis | Frequency (Hz) |");
  lines.push("| :--- | :--- | ---: |");
  const topAxial = modes.modes.filter((m) => m.type === "axial").slice(0, 12);
  for (const m of topAxial) {
    lines.push(`| ${m.label} | ${m.axis} | ${m.frequency.toFixed(1)} |`);
  }
  lines.push("");

  if (modes.clusters.length > 0) {
    lines.push("### Mode Clustering & Coincidence Notes");
    lines.push("");
    for (const w of modes.clusters.slice(0, 8)) {
      lines.push(`- [${w.severity.toUpperCase()}] ${w.message}`);
    }
    lines.push("");
  }

  lines.push("## 3. Monitor Placement & SBIR Quarter-Wave Nulls");
  lines.push("");
  lines.push(`- Left monitor (x, y, z): ${formatLength(geometry.positions.leftSpeaker.x, unit)}, ${formatLength(geometry.positions.leftSpeaker.y, unit)}, ${formatLength(geometry.positions.leftSpeaker.z, unit)}`);
  lines.push(`- Right monitor (x, y, z): ${formatLength(geometry.positions.rightSpeaker.x, unit)}, ${formatLength(geometry.positions.rightSpeaker.y, unit)}, ${formatLength(geometry.positions.rightSpeaker.z, unit)}`);
  lines.push(`- Listening position (x, y, z): ${formatLength(geometry.positions.listener.x, unit)} (${Math.round(geometry.stereo.listenerDepthRatio * 100)}% of length), ${formatLength(geometry.positions.listener.y, unit)}, ${formatLength(geometry.positions.listener.z, unit)}`);
  lines.push(`- Stereo triangle: ${formatLength(geometry.stereo.speakerSeparationM, unit)} apart, ${formatLength(geometry.stereo.leftToListenerM, unit)} L / ${formatLength(geometry.stereo.rightToListenerM, unit)} R to listener, ${geometry.stereo.stereoAngleDeg.toFixed(1)} deg angle`);
  lines.push("");
  lines.push("| Boundary | Distance | First Null (c/4d) | First Peak (c/2d) | Second Null (3c/4d) |");
  lines.push("| :--- | ---: | ---: | ---: | ---: |");
  for (const row of geometry.sbir.primary) {
    lines.push(
      `| ${row.label} | ${formatSmallLength(row.distanceM, unit)} | ${row.firstNullHz.toFixed(0)} Hz | ${row.firstPeakHz.toFixed(0)} Hz | ${row.secondNullHz.toFixed(0)} Hz |`
    );
  }
  lines.push("");

  const g = geometry.panelGuides;
  lines.push("## 4. First-Reflection Broadband Panel Coordinates");
  lines.push("");
  lines.push(`- Left wall panel center: ${formatLength(g.leftWall.centerX, unit)} from front wall, height ${formatLength(g.leftWall.centerZ, unit)} (covers near + cross points spanning ${formatSmallLength(g.leftWall.spanX, unit)}; ${g.leftWall.primaryDelayMs.toFixed(1)} ms early reflection)`);
  lines.push(`- Right wall panel center: ${formatLength(g.rightWall.centerX, unit)} from front wall, height ${formatLength(g.rightWall.centerZ, unit)} (covers near + cross points spanning ${formatSmallLength(g.rightWall.spanX, unit)}; ${g.rightWall.primaryDelayMs.toFixed(1)} ms early reflection)`);
  lines.push(`- Ceiling cloud center: ${formatLength(g.ceilingCloud.centerX, unit)} from front wall, ${formatLength(g.ceilingCloud.centerY, unit)} from left wall (L/R points span ${formatSmallLength(g.ceilingCloud.spanY, unit)}; ${g.ceilingCloud.primaryDelayMs.toFixed(1)} ms early reflection)`);
  lines.push(`- Rear wall panel center: ${formatLength(g.rearWall.centerY, unit)} from left wall, height ${formatLength(g.rearWall.centerZ, unit)} (L/R points span ${formatSmallLength(g.rearWall.spanY, unit)}; ${g.rearWall.primaryDelayMs.toFixed(1)} ms delay)`);
  lines.push("");

  const p = absorber.primary;
  const r = absorber.reference;
  lines.push("## 5. Porous Absorber Model (Miki 1990, Normal Incidence)");
  lines.push("");
  lines.push(`- Panel: ${formatThickness(p.params.thicknessMm, unit)} thick + ${formatThickness(p.params.airGapMm, unit)} air gap (total depth ${formatThickness(p.params.totalDepthMm, unit)}), gas flow resistivity ${p.params.flowResistivity.toLocaleString("en-US")} Pa*s/m^2`);
  lines.push(`- Reaches 50% absorption (alpha >= 0.50) at: ${p.halfAbsorbHz ? `${Math.round(p.halfAbsorbHz)} Hz` : "above 4,000 Hz"}`);
  lines.push(`- Estimated NRC (normal incidence): ${p.nrcEstimate.toFixed(2)}`);
  lines.push("");
  lines.push("| Frequency | Your Panel alpha | 25 mm Thin Foam (0 gap) alpha |");
  lines.push("| :--- | ---: | ---: |");
  for (const hz of ["63", "125", "250", "500", "1000", "2000", "4000"]) {
    lines.push(
      `| ${hz} Hz | ${p.octaveBands[hz].toFixed(2)} | ${r.octaveBands[hz].toFixed(2)} |`
    );
  }
  lines.push("");

  lines.push("## 6. Physical Caveats");
  lines.push("");
  lines.push("- Rectangular rigid-wall model: stud drywall, windows, doors, and sloped ceilings flex and shift real room modes.");
  lines.push("- Point-source SBIR approximation: speaker cabinet depth, rear ports, and desk reflections alter real in-room nulls.");
  lines.push("- Normal-incidence Miki (1990) model: real framed panels also benefit from edge diffraction and angled room reflections.");
  lines.push("- Confirm final monitor placement and treatment with a calibrated measurement microphone in REW.");
  lines.push("");

  return lines.join("\n");
}

/**
 * Export structured JSON room specification (.room.json).
 */
export function formatRoomReportJson(analysis, pretty = true) {
  const payload = {
    schemaVersion: analysis.schemaVersion,
    tool: analysis.tool,
    generatedAt: analysis.generatedAt,
    room: analysis.modes.dimensions,
    speedOfSound: analysis.modes.speedOfSound,
    rt60Seconds: analysis.modes.schroeder.rt60Seconds,
    summary: {
      volumeM3: Number(analysis.modes.volumeM3.toFixed(2)),
      normalizedRatio: analysis.modes.bolt.normalizedRatio,
      inBoltArea: analysis.modes.bolt.inBoltArea,
      bonelloPassed: analysis.modes.bonello.passed,
      schroederHz: Number(analysis.modes.schroeder.frequencyHz.toFixed(1)),
      modeCounts: analysis.modes.counts,
    },
    positions: analysis.geometry.positions,
    stereo: analysis.geometry.stereo,
    sbirPrimary: analysis.geometry.sbir.primary,
    panelGuides: analysis.geometry.panelGuides,
    absorber: {
      params: analysis.absorber.primary.params,
      octaveBands: analysis.absorber.primary.octaveBands,
      nrcEstimate: analysis.absorber.primary.nrcEstimate,
      halfAbsorbHz: analysis.absorber.primary.halfAbsorbHz,
      thinFoamComparisonOctaves: analysis.absorber.reference.octaveBands,
    },
    caveats: analysis.caveats,
  };
  return JSON.stringify(payload, null, pretty ? 2 : 0);
}
