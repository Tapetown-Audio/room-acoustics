import {
  analyzeStudioRoom,
  calculateMikiCurve,
  getDefaultPositions,
  formatLength,
  formatSmallLength,
  formatThickness,
  formatRoomReportMarkdown,
  formatRoomReportJson,
  THIN_FOAM_BASELINE,
} from "./core/index.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const METERS_TO_FEET = 3.280839895;
const FEET_TO_METERS = 1 / METERS_TO_FEET;

const state = {
  unitSystem: "metric", // "metric" | "imperial"
  room: { length: 5.0, width: 4.0, height: 2.7 },
  temperatureC: 20,
  rt60Seconds: 0.35,
  lockSymmetry: true,
  showCrossRays: false,
  modeFilter: "axial", // "axial" | "ax-tan" | "all"
  positions: null,
  absorber: {
    thicknessMm: 100,
    airGapMm: 100,
    flowResistivity: 12000,
  },
  lastAnalysis: null,
};

state.positions = getDefaultPositions(state.room);

const el = {};

function $(id) {
  return document.getElementById(id);
}

function clamp(v, min, max) {
  return Math.min(Math.max(v, min), max);
}

function svgEl(tag, attrs = {}, text = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  if (text !== null) node.textContent = text;
  return node;
}

function clearEl(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function formatTempDisplay(tempC, speedOfSound, unitSystem) {
  if (unitSystem === "imperial") {
    const tempF = Math.round((tempC * 9) / 5 + 32);
    return `${tempF} F / ${speedOfSound.toFixed(1)} m/s`;
  }
  return `${tempC} C / ${speedOfSound.toFixed(1)} m/s`;
}

function syncRoomInputsFromState() {
  const factor = state.unitSystem === "imperial" ? METERS_TO_FEET : 1;
  const step = state.unitSystem === "imperial" ? "0.1" : "0.05";

  el.roomLength.step = step;
  el.roomWidth.step = step;
  el.roomHeight.step = step;

  el.roomLength.value = (state.room.length * factor).toFixed(2);
  el.roomWidth.value = (state.room.width * factor).toFixed(2);
  el.roomHeight.value = (state.room.height * factor).toFixed(2);

  el.valLength.textContent = formatLength(state.room.length, state.unitSystem);
  el.valWidth.textContent = formatLength(state.room.width, state.unitSystem);
  el.valHeight.textContent = formatLength(state.room.height, state.unitSystem);
}

function clampPositionsToRoom() {
  const { length: L, width: W, height: H } = state.room;
  const padX = Math.min(0.15, L * 0.08);
  const padY = Math.min(0.15, W * 0.08);
  const padZ = Math.min(0.2, H * 0.1);

  for (const key of ["leftSpeaker", "rightSpeaker", "listener"]) {
    const p = state.positions[key];
    p.x = clamp(p.x, padX, L - padX);
    p.y = clamp(p.y, padY, W - padY);
    p.z = clamp(p.z, padZ, H - padZ);
  }
}

function updateSummaryCards(analysis) {
  const { modes } = analysis;

  // Bolt card
  el.statBoltRatio.textContent = modes.bolt.normalizedRatio;
  el.badgeBolt.textContent = modes.bolt.inBoltArea ? "INSIDE" : "OUTSIDE";
  el.badgeBolt.className = `badge ${modes.bolt.inBoltArea ? "badge-pass" : "badge-warn"}`;
  el.cardBolt.className = `stat-card ${modes.bolt.inBoltArea ? "status-pass" : "status-warn"}`;
  el.statBoltNote.textContent = modes.bolt.inBoltArea
    ? "Sits inside Bolt's recommended proportion area."
    : "Outside Bolt area; check Bonello & warnings.";

  // Bonello card
  el.statBonelloVal.textContent = modes.bonello.passed ? "Steady climb" : "Uneven";
  el.badgeBonello.textContent = modes.bonello.passed ? "PASS" : "FAIL";
  el.badgeBonello.className = `badge ${modes.bonello.passed ? "badge-pass" : "badge-fail"}`;
  el.cardBonello.className = `stat-card ${modes.bonello.passed ? "status-pass" : "status-fail"}`;
  el.statBonelloNote.textContent = modes.bonello.passed
    ? "1/3-octave mode density grows smoothly to 200 Hz."
    : `${modes.bonello.violations.length} drop(s), ${modes.bonello.coincidenceViolations.length} sparse double(s).`;

  // Schroeder card
  el.statSchroeder.textContent = `${Math.round(modes.schroeder.frequencyHz)} Hz`;
  el.statSchroederNote.textContent = `Volume ${modes.volumeM3.toFixed(1)} m3; ray acoustics above ~${Math.round(modes.schroeder.rayAcousticsHz)} Hz.`;

  // Lowest mode card
  if (modes.lowestMode) {
    el.statLowest.textContent = `${modes.lowestMode.frequency.toFixed(1)} Hz`;
    el.statLowestNote.textContent = `${modes.lowestMode.label} ${modes.lowestMode.axis || modes.lowestMode.type}; ${modes.counts.total} modes under 300 Hz.`;
  }
}

/* ---------- FLOOR PLAN SVG ---------- */
let floorPlanMetrics = null;

function renderFloorPlan(analysis) {
  const svg = el.floorPlanSvg;
  clearEl(svg);

  const W_SVG = 460;
  const H_SVG = 400;
  const pad = { top: 44, right: 42, bottom: 42, left: 42 };
  const availW = W_SVG - pad.left - pad.right;
  const availH = H_SVG - pad.top - pad.bottom;

  const { length: L, width: W } = state.room;
  const scale = Math.min(availW / W, availH / L);
  const roomPxW = W * scale;
  const roomPxH = L * scale;
  const originX = pad.left + (availW - roomPxW) / 2;
  const originY = pad.top + (availH - roomPxH) / 2;

  // Map room (x: front->rear, y: left->right) -> SVG (sx, sy)
  const toSvg = (pt) => ({
    sx: originX + pt.y * scale,
    sy: originY + pt.x * scale,
  });

  floorPlanMetrics = { originX, originY, scale, roomPxW, roomPxH };

  const { leftSpeaker, rightSpeaker, listener } = analysis.geometry.positions;
  const { reflections, panelGuides } = analysis.geometry;

  // Subtle meter grid inside room
  const gridGroup = svgEl("g", { stroke: "#181818", "stroke-width": 1 });
  for (let m = 1; m < W; m++) {
    const x = originX + m * scale;
    gridGroup.appendChild(svgEl("line", { x1: x, y1: originY, x2: x, y2: originY + roomPxH }));
  }
  for (let m = 1; m < L; m++) {
    const y = originY + m * scale;
    gridGroup.appendChild(svgEl("line", { x1: originX, y1: y, x2: originX + roomPxW, y2: y }));
  }
  svg.appendChild(gridGroup);

  // Room outer walls
  svg.appendChild(
    svgEl("rect", {
      x: originX,
      y: originY,
      width: roomPxW,
      height: roomPxH,
      fill: "none",
      stroke: "#ffffff",
      "stroke-width": 2,
    })
  );

  // Wall labels
  svg.appendChild(
    svgEl("text", { x: originX + roomPxW / 2, y: originY - 14, fill: "#b5b5b5", "font-size": 11, "text-anchor": "middle" }, `FRONT WALL (${formatLength(W, state.unitSystem)})`)
  );
  svg.appendChild(
    svgEl("text", { x: originX + roomPxW / 2, y: originY + roomPxH + 22, fill: "#8a8a8a", "font-size": 11, "text-anchor": "middle" }, "REAR WALL")
  );
  svg.appendChild(
    svgEl(
      "text",
      {
        x: originX - 16,
        y: originY + roomPxH / 2,
        fill: "#8a8a8a",
        "font-size": 11,
        "text-anchor": "middle",
        transform: `rotate(-90 ${originX - 16} ${originY + roomPxH / 2})`,
      },
      `LEFT WALL (${formatLength(L, state.unitSystem)})`
    )
  );
  svg.appendChild(
    svgEl(
      "text",
      {
        x: originX + roomPxW + 18,
        y: originY + roomPxH / 2,
        fill: "#8a8a8a",
        "font-size": 11,
        "text-anchor": "middle",
        transform: `rotate(90 ${originX + roomPxW + 18} ${originY + roomPxH / 2})`,
      },
      "RIGHT WALL"
    )
  );

  // Centerline & 38% length reference line
  svg.appendChild(
    svgEl("line", {
      x1: originX + roomPxW / 2,
      y1: originY,
      x2: originX + roomPxW / 2,
      y2: originY + roomPxH,
      stroke: "#262626",
      "stroke-width": 1,
      "stroke-dasharray": "4 4",
    })
  );
  const y38 = originY + 0.38 * L * scale;
  svg.appendChild(
    svgEl("line", {
      x1: originX,
      y1: y38,
      x2: originX + roomPxW,
      y2: y38,
      stroke: "#f0c164",
      "stroke-opacity": 0.45,
      "stroke-width": 1,
      "stroke-dasharray": "2 4",
    })
  );
  svg.appendChild(
    svgEl("text", { x: originX + roomPxW - 4, y: y38 - 4, fill: "#f0c164", "fill-opacity": 0.75, "font-size": 10, "text-anchor": "end" }, "38%")
  );

  const pL = toSvg(leftSpeaker);
  const pR = toSvg(rightSpeaker);
  const pM = toSvg(listener);

  // First-reflection ray paths
  const rayGroup = svgEl("g", { fill: "none", "stroke-width": 1.25 });
  const drawRay = (srcSvg, mirrorPt, color, dash = "5 4", opacity = 0.78) => {
    const mSvg = toSvg(mirrorPt);
    rayGroup.appendChild(
      svgEl("polyline", {
        points: `${srcSvg.sx},${srcSvg.sy} ${mSvg.sx},${mSvg.sy} ${pM.sx},${pM.sy}`,
        stroke: color,
        "stroke-dasharray": dash,
        "stroke-opacity": opacity,
      })
    );
    rayGroup.appendChild(
      svgEl("circle", { cx: mSvg.sx, cy: mSvg.sy, r: 3, fill: color })
    );
  };

  drawRay(pL, reflections.left.left.point, "#a8c7fa");
  drawRay(pR, reflections.right.right.point, "#a8c7fa");

  if (state.showCrossRays) {
    drawRay(pR, reflections.right.left.point, "#a8c7fa", "2 4", 0.45);
    drawRay(pL, reflections.left.right.point, "#a8c7fa", "2 4", 0.45);
    drawRay(pL, reflections.left.rear.point, "#a8c7fa", "2 4", 0.38);
    drawRay(pR, reflections.right.rear.point, "#a8c7fa", "2 4", 0.38);
  }
  svg.appendChild(rayGroup);

  // Broadband panel target markers on walls (1.2 m panel width or span+0.4 m)
  const panelHalfLen = (span) => Math.max(0.45, span / 2 + 0.25) * scale;
  const drawWallPanelV = (wallX, centerXRoom, spanM) => {
    const cy = originY + centerXRoom * scale;
    const half = panelHalfLen(spanM);
    const y1 = clamp(cy - half, originY + 4, originY + roomPxH - 4);
    const y2 = clamp(cy + half, originY + 4, originY + roomPxH - 4);
    svg.appendChild(
      svgEl("line", {
        x1: wallX,
        y1,
        x2: wallX,
        y2,
        stroke: "#7ad696",
        "stroke-width": 5,
      })
    );
  };
  drawWallPanelV(originX, panelGuides.leftWall.centerX, panelGuides.leftWall.spanX);
  drawWallPanelV(originX + roomPxW, panelGuides.rightWall.centerX, panelGuides.rightWall.spanX);

  // Rear wall panel target
  const rearCy = originX + panelGuides.rearWall.centerY * scale;
  const rearHalf = panelHalfLen(panelGuides.rearWall.spanY);
  svg.appendChild(
    svgEl("line", {
      x1: clamp(rearCy - rearHalf, originX + 4, originX + roomPxW - 4),
      y1: originY + roomPxH,
      x2: clamp(rearCy + rearHalf, originX + 4, originX + roomPxW - 4),
      y2: originY + roomPxH,
      stroke: "#7ad696",
      "stroke-width": 5,
    })
  );

  // Stereo listening triangle (direct paths)
  svg.appendChild(
    svgEl("polygon", {
      points: `${pL.sx},${pL.sy} ${pR.sx},${pR.sy} ${pM.sx},${pM.sy}`,
      fill: "none",
      stroke: "#ffffff",
      "stroke-width": 1.25,
      "stroke-opacity": 0.65,
    })
  );

  // Draggable handles: Left speaker, Right speaker, Listener
  const drawHandle = (ptSvg, key, label, shape) => {
    const g = svgEl("g", { class: "drag-handle", "data-handle": key, "data-view": "floor" });
    if (shape === "speaker") {
      g.appendChild(
        svgEl("rect", {
          x: ptSvg.sx - 10,
          y: ptSvg.sy - 10,
          width: 20,
          height: 20,
          fill: "#000000",
          stroke: "#ffffff",
          "stroke-width": 2,
        })
      );
      g.appendChild(
        svgEl("text", { x: ptSvg.sx, y: ptSvg.sy + 4, fill: "#ffffff", "font-size": 11, "font-weight": 600, "text-anchor": "middle" }, label)
      );
    } else {
      g.appendChild(
        svgEl("circle", {
          cx: ptSvg.sx,
          cy: ptSvg.sy,
          r: 12,
          fill: "#ffffff",
          stroke: "#000000",
          "stroke-width": 2,
        })
      );
      g.appendChild(
        svgEl("text", { x: ptSvg.sx, y: ptSvg.sy + 4, fill: "#000000", "font-size": 9, "font-weight": 600, "text-anchor": "middle" }, label)
      );
    }
    svg.appendChild(g);
  };

  drawHandle(pL, "leftSpeaker", "L", "speaker");
  drawHandle(pR, "rightSpeaker", "R", "speaker");
  drawHandle(pM, "listener", "MLP", "listener");
}

/* ---------- SIDE ELEVATION SVG ---------- */
let sideElevMetrics = null;

function renderSideElevation(analysis) {
  const svg = el.sideElevSvg;
  clearEl(svg);

  const W_SVG = 420;
  const H_SVG = 400;
  const pad = { top: 48, right: 34, bottom: 48, left: 42 };
  const availW = W_SVG - pad.left - pad.right;
  const availH = H_SVG - pad.top - pad.bottom;

  const { length: L, height: H } = state.room;
  const scale = Math.min(availW / L, availH / H);
  const roomPxW = L * scale;
  const roomPxH = H * scale;
  const originX = pad.left + (availW - roomPxW) / 2;
  const originY = pad.top + (availH - roomPxH) / 2;

  // Map room (x: front->rear, z: floor->ceiling) -> SVG (sx, sy)
  const toSvg = (pt) => ({
    sx: originX + pt.x * scale,
    sy: originY + (H - pt.z) * scale,
  });

  sideElevMetrics = { originX, originY, scale, roomPxW, roomPxH };

  const { leftSpeaker, listener } = analysis.geometry.positions;
  const { reflections, panelGuides } = analysis.geometry;

  // Room outline
  svg.appendChild(
    svgEl("rect", {
      x: originX,
      y: originY,
      width: roomPxW,
      height: roomPxH,
      fill: "none",
      stroke: "#ffffff",
      "stroke-width": 2,
    })
  );

  // Labels
  svg.appendChild(
    svgEl("text", { x: originX + roomPxW / 2, y: originY - 14, fill: "#b5b5b5", "font-size": 11, "text-anchor": "middle" }, `CEILING (${formatLength(L, state.unitSystem)})`)
  );
  svg.appendChild(
    svgEl("text", { x: originX + roomPxW / 2, y: originY + roomPxH + 22, fill: "#8a8a8a", "font-size": 11, "text-anchor": "middle" }, "FLOOR")
  );
  svg.appendChild(
    svgEl(
      "text",
      {
        x: originX - 16,
        y: originY + roomPxH / 2,
        fill: "#8a8a8a",
        "font-size": 11,
        "text-anchor": "middle",
        transform: `rotate(-90 ${originX - 16} ${originY + roomPxH / 2})`,
      },
      `FRONT (${formatLength(H, state.unitSystem)})`
    )
  );

  // 38% vertical reference line
  const x38 = originX + 0.38 * L * scale;
  svg.appendChild(
    svgEl("line", {
      x1: x38,
      y1: originY,
      x2: x38,
      y2: originY + roomPxH,
      stroke: "#f0c164",
      "stroke-opacity": 0.45,
      "stroke-width": 1,
      "stroke-dasharray": "2 4",
    })
  );
  svg.appendChild(
    svgEl("text", { x: x38 + 4, y: originY + 14, fill: "#f0c164", "fill-opacity": 0.75, "font-size": 10 }, "38%")
  );

  const pS = toSvg(leftSpeaker);
  const pM = toSvg(listener);

  // Direct ray
  svg.appendChild(
    svgEl("line", {
      x1: pS.sx,
      y1: pS.sy,
      x2: pM.sx,
      y2: pM.sy,
      stroke: "#ffffff",
      "stroke-width": 1.25,
      "stroke-opacity": 0.7,
    })
  );

  // Ceiling, floor, and rear reflection rays
  const drawElevRay = (mirrorPt, opacity = 0.8) => {
    const mSvg = toSvg(mirrorPt);
    svg.appendChild(
      svgEl("polyline", {
        points: `${pS.sx},${pS.sy} ${mSvg.sx},${mSvg.sy} ${pM.sx},${pM.sy}`,
        fill: "none",
        stroke: "#a8c7fa",
        "stroke-width": 1.25,
        "stroke-dasharray": "5 4",
        "stroke-opacity": opacity,
      })
    );
    svg.appendChild(svgEl("circle", { cx: mSvg.sx, cy: mSvg.sy, r: 3, fill: "#a8c7fa" }));
  };

  drawElevRay(reflections.left.ceiling.point, 0.85);
  drawElevRay(reflections.left.floor.point, 0.45);
  drawElevRay(reflections.left.rear.point, 0.45);

  // Ceiling cloud target bar
  const cloudX = originX + panelGuides.ceilingCloud.centerX * scale;
  const cloudHalf = 0.55 * scale;
  svg.appendChild(
    svgEl("line", {
      x1: clamp(cloudX - cloudHalf, originX + 4, originX + roomPxW - 4),
      y1: originY,
      x2: clamp(cloudX + cloudHalf, originX + 4, originX + roomPxW - 4),
      y2: originY,
      stroke: "#7ad696",
      "stroke-width": 5,
    })
  );

  // Rear wall absorber target bar
  const rearZ = originY + (H - panelGuides.rearWall.centerZ) * scale;
  const rearHalfZ = 0.5 * scale;
  svg.appendChild(
    svgEl("line", {
      x1: originX + roomPxW,
      y1: clamp(rearZ - rearHalfZ, originY + 4, originY + roomPxH - 4),
      x2: originX + roomPxW,
      y2: clamp(rearZ + rearHalfZ, originY + 4, originY + roomPxH - 4),
      stroke: "#7ad696",
      "stroke-width": 5,
    })
  );

  // Draggable Speaker & Listener handles in side elevation
  const gS = svgEl("g", { class: "drag-handle", "data-handle": "speakerElev", "data-view": "elev" });
  gS.appendChild(
    svgEl("rect", {
      x: pS.sx - 10,
      y: pS.sy - 10,
      width: 20,
      height: 20,
      fill: "#000000",
      stroke: "#ffffff",
      "stroke-width": 2,
    })
  );
  gS.appendChild(
    svgEl("text", { x: pS.sx, y: pS.sy + 4, fill: "#ffffff", "font-size": 10, "font-weight": 600, "text-anchor": "middle" }, "SPK")
  );
  svg.appendChild(gS);

  const gM = svgEl("g", { class: "drag-handle", "data-handle": "listenerElev", "data-view": "elev" });
  gM.appendChild(
    svgEl("circle", {
      cx: pM.sx,
      cy: pM.sy,
      r: 12,
      fill: "#ffffff",
      stroke: "#000000",
      "stroke-width": 2,
    })
  );
  gM.appendChild(
    svgEl("text", { x: pM.sx, y: pM.sy + 4, fill: "#000000", "font-size": 9, "font-weight": 600, "text-anchor": "middle" }, "EAR")
  );
  svg.appendChild(gM);
}

/* ---------- PANEL COORDS & SBIR TABLE ---------- */
function renderPanelCoordsAndSbir(analysis) {
  const u = state.unitSystem;
  const { stereo, panelGuides, sbir, positions } = analysis.geometry;

  el.stereoReadout.textContent = `Triangle: ${formatLength(stereo.speakerSeparationM, u)} wide, ${stereo.stereoAngleDeg.toFixed(0)} deg, MLP at ${Math.round(stereo.listenerDepthRatio * 100)}% length`;

  // Panel coordinate cards
  clearEl(el.panelCoordsGrid);
  const cards = [
    {
      title: "Left wall panel center",
      line1: `${formatLength(panelGuides.leftWall.centerX, u)} from front wall`,
      line2: `Height ${formatLength(panelGuides.leftWall.centerZ, u)} (near + cross span ${formatSmallLength(panelGuides.leftWall.spanX, u)}, ${panelGuides.leftWall.primaryDelayMs.toFixed(1)} ms)`,
    },
    {
      title: "Right wall panel center",
      line1: `${formatLength(panelGuides.rightWall.centerX, u)} from front wall`,
      line2: `Height ${formatLength(panelGuides.rightWall.centerZ, u)} (near + cross span ${formatSmallLength(panelGuides.rightWall.spanX, u)}, ${panelGuides.rightWall.primaryDelayMs.toFixed(1)} ms)`,
    },
    {
      title: "Ceiling cloud center",
      line1: `${formatLength(panelGuides.ceilingCloud.centerX, u)} from front wall`,
      line2: `Centered at ${formatLength(panelGuides.ceilingCloud.centerY, u)} width (L/R span ${formatSmallLength(panelGuides.ceilingCloud.spanY, u)}, ${panelGuides.ceilingCloud.primaryDelayMs.toFixed(1)} ms)`,
    },
    {
      title: "Rear wall panel center",
      line1: `${formatLength(panelGuides.rearWall.centerY, u)} from left wall`,
      line2: `Height ${formatLength(panelGuides.rearWall.centerZ, u)}, monitor ear Z ${formatSmallLength(positions.listener.z, u)} (${panelGuides.rearWall.primaryDelayMs.toFixed(1)} ms)`,
    },
  ];

  for (const c of cards) {
    const div = document.createElement("div");
    div.className = "coord-card";
    div.innerHTML = `<div class="coord-title">${c.title}</div><strong style="color:var(--bright)">${c.line1}</strong><span class="muted">${c.line2}</span>`;
    el.panelCoordsGrid.appendChild(div);
  }

  // SBIR table
  clearEl(el.sbirTbody);
  for (const row of sbir.primary) {
    const tr = document.createElement("tr");
    const badgeClass =
      row.zone === "critical-low-mid"
        ? "badge-warn"
        : row.zone === "absorbable-mid"
        ? "badge-pass"
        : "badge-info";
    const zoneLabel =
      row.zone === "critical-low-mid"
        ? "LOW-MID DIP"
        : row.zone === "absorbable-mid"
        ? "TREATABLE"
        : "SUB-BASS";

    tr.innerHTML = `
      <td><strong style="color:var(--bright)">${row.label}</strong></td>
      <td class="num">${formatSmallLength(row.distanceM, u)}</td>
      <td class="num"><strong style="color:var(--bright)">${row.firstNullHz.toFixed(0)} Hz</strong></td>
      <td class="num muted">${row.firstPeakHz.toFixed(0)} Hz</td>
      <td class="num muted">${row.secondNullHz.toFixed(0)} Hz</td>
      <td><span class="badge ${badgeClass}">${zoneLabel}</span> <span class="small muted">${row.note}</span></td>
    `;
    el.sbirTbody.appendChild(tr);
  }
}

/* ---------- MODE SPECTRUM & BONELLO CHARTS ---------- */
function renderModeCharts(analysis) {
  const { modes } = analysis;

  // 1. Mode spectrum SVG (20 Hz to 300 Hz)
  const svg = el.modeSpectrumSvg;
  clearEl(svg);

  const W_SVG = 540;
  const H_SVG = 240;
  const pad = { top: 20, right: 18, bottom: 34, left: 36 };
  const plotW = W_SVG - pad.left - pad.right;
  const plotH = H_SVG - pad.top - pad.bottom;

  const minF = 20;
  const maxF = 300;
  const xForF = (f) =>
    pad.left + ((Math.log10(f) - Math.log10(minF)) / (Math.log10(maxF) - Math.log10(minF))) * plotW;

  // Frequency gridlines
  const ticks = [25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 300];
  for (const hz of ticks) {
    const x = xForF(hz);
    svg.appendChild(
      svgEl("line", { x1: x, y1: pad.top, x2: x, y2: pad.top + plotH, stroke: "#1c1c1c", "stroke-width": 1 })
    );
    if ([25, 40, 63, 100, 160, 250, 300].includes(hz)) {
      svg.appendChild(
        svgEl("text", { x, y: H_SVG - 12, fill: "#8a8a8a", "font-size": 10, "text-anchor": "middle" }, String(hz))
      );
    }
  }
  svg.appendChild(
    svgEl("line", { x1: pad.left, y1: pad.top + plotH, x2: pad.left + plotW, y2: pad.top + plotH, stroke: "#666666", "stroke-width": 1 })
  );

  // Schroeder transition vertical marker
  const fs = modes.schroeder.frequencyHz;
  if (fs >= minF && fs <= maxF) {
    const xFs = xForF(fs);
    svg.appendChild(
      svgEl("line", {
        x1: xFs,
        y1: pad.top,
        x2: xFs,
        y2: pad.top + plotH,
        stroke: "#f0c164",
        "stroke-width": 1.25,
        "stroke-dasharray": "3 3",
      })
    );
    svg.appendChild(
      svgEl("text", { x: xFs + 4, y: pad.top + 11, fill: "#f0c164", "font-size": 10 }, `f_s ${Math.round(fs)} Hz`)
    );
  }

  // Draw oblique -> tangential -> axial so strongest modes sit on top
  const ordered = [
    ...modes.modes.filter((m) => m.type === "oblique"),
    ...modes.modes.filter((m) => m.type === "tangential"),
    ...modes.modes.filter((m) => m.type === "axial"),
  ];

  for (const m of ordered) {
    if (m.frequency < minF || m.frequency > maxF) continue;
    const x = xForF(m.frequency);
    const heightFrac = m.type === "axial" ? 0.92 : m.type === "tangential" ? 0.56 : 0.28;
    const stroke = m.type === "axial" ? "#ffffff" : m.type === "tangential" ? "#a8c7fa" : "#555555";
    const width = m.type === "axial" ? 2 : m.type === "tangential" ? 1.3 : 1;

    const line = svgEl("line", {
      x1: x,
      y1: pad.top + plotH,
      x2: x,
      y2: pad.top + plotH * (1 - heightFrac),
      stroke,
      "stroke-width": width,
      style: "cursor:pointer",
    });
    const tip = `${m.frequency.toFixed(1)} Hz ${m.label} (${m.type}${m.axis ? `, ${m.axis}` : ""})`;
    line.appendChild(svgEl("title", {}, tip));
    line.addEventListener("mouseenter", () => {
      el.modeHoverReadout.textContent = tip;
    });
    line.addEventListener("click", () => {
      el.modeHoverReadout.textContent = tip;
    });
    svg.appendChild(line);
  }

  // 2. Bonello 1/3-octave bar chart SVG (20 to 200 Hz)
  const bSvg = el.bonelloSvg;
  clearEl(bSvg);

  const BW = 340;
  const BH = 240;
  const bPad = { top: 22, right: 12, bottom: 38, left: 28 };
  const bPlotW = BW - bPad.left - bPad.right;
  const bPlotH = BH - bPad.top - bPad.bottom;

  const evalBands = modes.bonello.evaluatedBands;
  const maxCount = Math.max(6, ...evalBands.map((b) => b.count));
  const violationLabels = new Set(modes.bonello.violations.map((v) => v.bandLabel));
  const coinLabels = new Set(modes.bonello.coincidenceViolations.map((v) => v.bandLabel));

  bSvg.appendChild(
    svgEl("line", {
      x1: bPad.left,
      y1: bPad.top + bPlotH,
      x2: bPad.left + bPlotW,
      y2: bPad.top + bPlotH,
      stroke: "#666666",
      "stroke-width": 1,
    })
  );

  const slotW = bPlotW / evalBands.length;
  evalBands.forEach((band, idx) => {
    const barW = Math.max(8, slotW - 5);
    const x = bPad.left + idx * slotW + (slotW - barW) / 2;
    const h = (band.count / maxCount) * bPlotH;
    const y = bPad.top + bPlotH - h;

    let fill = "#e0e0e0";
    if (violationLabels.has(band.label)) fill = "#e05a4f";
    else if (coinLabels.has(band.label)) fill = "#f0c164";

    if (band.count > 0) {
      const rect = svgEl("rect", { x, y, width: barW, height: h, fill });
      rect.appendChild(
        svgEl("title", {}, `${band.label}: ${band.count} mode(s) (${band.axialCount} axial, ${band.tangentialCount} tan, ${band.obliqueCount} obl)`)
      );
      bSvg.appendChild(rect);
      bSvg.appendChild(
        svgEl("text", { x: x + barW / 2, y: y - 4, fill: "#b5b5b5", "font-size": 9, "text-anchor": "middle" }, String(band.count))
      );
    }

    const shortLabel = band.label.replace(" Hz", "");
    if (idx % 2 === 0 || idx === evalBands.length - 1) {
      bSvg.appendChild(
        svgEl("text", { x: x + barW / 2, y: BH - 14, fill: "#8a8a8a", "font-size": 9, "text-anchor": "middle" }, shortLabel)
      );
    }
  });

  // 3. Warnings & Mode Drawer Table
  clearEl(el.modeWarnings);
  if (modes.clusters.length === 0) {
    const ok = document.createElement("div");
    ok.className = "issue-card sev-pass";
    ok.innerHTML = `<div class="issue-title"><span class="badge badge-pass">CLEAN SPACING</span> No stacked axial coincidences below 200 Hz</div><div class="issue-detail muted">Primary axial modes are separated without exact degeneracies.</div>`;
    el.modeWarnings.appendChild(ok);
  } else {
    for (const w of modes.clusters.slice(0, 6)) {
      const card = document.createElement("div");
      card.className = `issue-card sev-${w.severity}`;
      const badgeClass = w.severity === "high" ? "badge-fail" : "badge-warn";
      card.innerHTML = `<div class="issue-title"><span class="badge ${badgeClass}">${w.severity === "high" ? "COINCIDENCE" : "CLUSTER"}</span> ${w.centerHz.toFixed(1)} Hz</div><div class="issue-detail">${w.message}</div>`;
      el.modeWarnings.appendChild(card);
    }
  }

  el.modesCountLabel.textContent = String(modes.counts.total);
  renderModesTable(modes.modes);
}

function renderModesTable(allModes) {
  clearEl(el.modesTbody);
  const filtered = allModes.filter((m) => {
    if (state.modeFilter === "axial") return m.type === "axial";
    if (state.modeFilter === "ax-tan") return m.type !== "oblique";
    return true;
  });

  for (const m of filtered) {
    const tr = document.createElement("tr");
    const badgeClass =
      m.type === "axial" ? "badge-pass" : m.type === "tangential" ? "badge-info" : "";
    tr.innerHTML = `
      <td class="num"><strong style="color:var(--bright)">${m.frequency.toFixed(1)} Hz</strong></td>
      <td class="num">${m.label}</td>
      <td><span class="badge ${badgeClass}">${m.type}</span></td>
      <td class="muted">${m.axis || "-"}</td>
    `;
    el.modesTbody.appendChild(tr);
  }
}

/* ---------- POROUS ABSORBER CURVE SVG (MIKI 1990) ---------- */
function renderAbsorberSection(analysis) {
  const u = state.unitSystem;
  const primary = analysis.absorber.primary;
  const foam = analysis.absorber.reference;
  const flatSame = calculateMikiCurve({
    thicknessMm: state.absorber.thicknessMm,
    airGapMm: 0,
    flowResistivity: state.absorber.flowResistivity,
    speedOfSound: analysis.modes.speedOfSound,
  });

  el.valThickness.textContent = formatThickness(state.absorber.thicknessMm, u);
  el.valAirgap.textContent = formatThickness(state.absorber.airGapMm, u);
  el.valSigma.textContent = `${state.absorber.flowResistivity.toLocaleString("en-US")} Pa*s/m2`;
  el.absSummaryHint.textContent = `50% cutoff: ${primary.halfAbsorbHz ? Math.round(primary.halfAbsorbHz) + " Hz" : ">4 kHz"} | NRC ~${primary.nrcEstimate.toFixed(2)}`;

  const svg = el.absorberSvg;
  clearEl(svg);

  const W_SVG = 860;
  const H_SVG = 280;
  const pad = { top: 24, right: 24, bottom: 38, left: 48 };
  const plotW = W_SVG - pad.left - pad.right;
  const plotH = H_SVG - pad.top - pad.bottom;

  const minF = 40;
  const maxF = 4000;
  const xForF = (f) =>
    pad.left + ((Math.log10(f) - Math.log10(minF)) / (Math.log10(maxF) - Math.log10(minF))) * plotW;
  const yForAlpha = (a) => pad.top + (1 - clamp(a, 0, 1)) * plotH;

  // Horizontal gridlines (alpha 0.0 to 1.0)
  for (const a of [0, 0.25, 0.5, 0.75, 1.0]) {
    const y = yForAlpha(a);
    svg.appendChild(
      svgEl("line", {
        x1: pad.left,
        y1: y,
        x2: pad.left + plotW,
        y2: y,
        stroke: a === 0 ? "#666666" : a === 0.5 ? "#333333" : "#1c1c1c",
        "stroke-dasharray": a === 0.5 ? "3 4" : null,
      })
    );
    svg.appendChild(
      svgEl("text", { x: pad.left - 8, y: y + 4, fill: "#8a8a8a", "font-size": 10, "text-anchor": "end" }, a.toFixed(2))
    );
  }

  // Vertical log-frequency gridlines
  const fTicks = [40, 63, 125, 250, 500, 1000, 2000, 4000];
  for (const f of fTicks) {
    const x = xForF(f);
    svg.appendChild(
      svgEl("line", { x1: x, y1: pad.top, x2: x, y2: pad.top + plotH, stroke: "#1c1c1c" })
    );
    const label = f >= 1000 ? `${f / 1000}k` : String(f);
    svg.appendChild(
      svgEl("text", { x, y: H_SVG - 12, fill: "#8a8a8a", "font-size": 10, "text-anchor": "middle" }, label)
    );
  }

  // Overlay room's Front-Wall SBIR 1st null directly on the absorber chart
  const frontNull = analysis.geometry.sbir.left.frontWall.firstNullHz;
  if (frontNull >= minF && frontNull <= maxF) {
    const xNull = xForF(frontNull);
    svg.appendChild(
      svgEl("line", {
        x1: xNull,
        y1: pad.top,
        x2: xNull,
        y2: pad.top + plotH,
        stroke: "#e05a4f",
        "stroke-width": 1.4,
        "stroke-dasharray": "4 3",
      })
    );
    const labelX = xNull > pad.left + plotW - 140 ? xNull - 6 : xNull + 6;
    const anchor = xNull > pad.left + plotW - 140 ? "end" : "start";
    svg.appendChild(
      svgEl("text", { x: labelX, y: pad.top + 13, fill: "#e05a4f", "font-size": 10, "text-anchor": anchor }, `Front-wall SBIR null (${Math.round(frontNull)} Hz)`)
    );
  }

  const buildPath = (pts) =>
    pts
      .map((p, idx) => `${idx === 0 ? "M" : "L"}${xForF(p.frequencyHz).toFixed(1)},${yForAlpha(p.alpha).toFixed(1)}`)
      .join(" ");

  // 25 mm thin foam baseline (dotted amber)
  svg.appendChild(
    svgEl("path", {
      d: buildPath(foam.points),
      fill: "none",
      stroke: "#f0c164",
      "stroke-width": 1.6,
      "stroke-dasharray": "2 4",
    })
  );

  // Same panel mounted flat with 0 mm air gap (dashed info blue)
  if (state.absorber.airGapMm > 0) {
    svg.appendChild(
      svgEl("path", {
        d: buildPath(flatSame.points),
        fill: "none",
        stroke: "#a8c7fa",
        "stroke-width": 1.6,
        "stroke-dasharray": "6 4",
      })
    );
  }

  // Primary panel + air gap (solid white)
  svg.appendChild(
    svgEl("path", {
      d: buildPath(primary.points),
      fill: "none",
      stroke: "#ffffff",
      "stroke-width": 2.4,
    })
  );

  // Octave table
  clearEl(el.absorberTbody);
  const rows = [
    {
      label: `Your panel (${formatThickness(state.absorber.thicknessMm, u)} + ${formatThickness(state.absorber.airGapMm, u)} gap)`,
      curve: primary,
      strong: true,
    },
    {
      label: `Same panel flat (${formatThickness(state.absorber.thicknessMm, u)} + 0 gap)`,
      curve: flatSame,
      strong: false,
    },
    {
      label: `${THIN_FOAM_BASELINE.name}`,
      curve: foam,
      strong: false,
    },
  ];

  for (const r of rows) {
    const tr = document.createElement("tr");
    const b = r.curve.octaveBands;
    const cutoff = r.curve.halfAbsorbHz ? `${Math.round(r.curve.halfAbsorbHz)} Hz` : "> 4 kHz";
    tr.innerHTML = `
      <td>${r.strong ? `<strong style="color:var(--bright)">${r.label}</strong>` : `<span class="muted">${r.label}</span>`}</td>
      <td class="num">${b["63"].toFixed(2)}</td>
      <td class="num">${b["125"].toFixed(2)}</td>
      <td class="num">${b["250"].toFixed(2)}</td>
      <td class="num">${b["500"].toFixed(2)}</td>
      <td class="num">${b["1000"].toFixed(2)}</td>
      <td class="num">${b["2000"].toFixed(2)}</td>
      <td class="num">${b["4000"].toFixed(2)}</td>
      <td class="num">${cutoff}</td>
    `;
    el.absorberTbody.appendChild(tr);
  }
}

/* ---------- MAIN RENDER LOOP ---------- */
function recomputeAndRender() {
  clampPositionsToRoom();

  const analysis = analyzeStudioRoom({
    room: state.room,
    temperatureC: state.temperatureC,
    rt60Seconds: state.rt60Seconds,
    leftSpeaker: state.positions.leftSpeaker,
    rightSpeaker: state.positions.rightSpeaker,
    listener: state.positions.listener,
    absorber: state.absorber,
  });

  state.lastAnalysis = analysis;

  el.valTemp.textContent = formatTempDisplay(
    state.temperatureC,
    analysis.modes.speedOfSound,
    state.unitSystem
  );
  el.valRt60.textContent = `${state.rt60Seconds.toFixed(2)} s`;

  updateSummaryCards(analysis);
  renderFloorPlan(analysis);
  renderSideElevation(analysis);
  renderPanelCoordsAndSbir(analysis);
  renderModeCharts(analysis);
  renderAbsorberSection(analysis);
}

/* ---------- POINTER DRAGGING FOR SVGS ---------- */
function setupSvgDragging(svg, viewType) {
  let activeHandle = null;

  function clientToSvgPoint(evt) {
    const pt = svg.createSVGPoint();
    pt.x = evt.clientX;
    pt.y = evt.clientY;
    const ctm = svg.getScreenCTM();
    return ctm ? pt.matrixTransform(ctm.inverse()) : { x: 0, y: 0 };
  }

  svg.addEventListener("pointerdown", (evt) => {
    const handle = evt.target.closest(".drag-handle");
    if (!handle) return;
    activeHandle = handle.getAttribute("data-handle");
    handle.classList.add("is-dragging");
    svg.setPointerCapture(evt.pointerId);
    evt.preventDefault();
  });

  svg.addEventListener("pointermove", (evt) => {
    if (!activeHandle) return;
    const pt = clientToSvgPoint(evt);
    const { length: L, width: W, height: H } = state.room;
    const padX = Math.min(0.15, L * 0.08);
    const padY = Math.min(0.15, W * 0.08);
    const padZ = Math.min(0.2, H * 0.1);

    if (viewType === "floor" && floorPlanMetrics) {
      const { originX, originY, scale } = floorPlanMetrics;
      const roomY = clamp((pt.x - originX) / scale, padY, W - padY);
      const roomX = clamp((pt.y - originY) / scale, padX, L - padX);

      if (activeHandle === "leftSpeaker") {
        state.positions.leftSpeaker.x = roomX;
        state.positions.leftSpeaker.y = state.lockSymmetry
          ? clamp(roomY, padY, W / 2 - 0.2)
          : roomY;
        if (state.lockSymmetry) {
          state.positions.rightSpeaker.x = state.positions.leftSpeaker.x;
          state.positions.rightSpeaker.y = W - state.positions.leftSpeaker.y;
        }
      } else if (activeHandle === "rightSpeaker") {
        state.positions.rightSpeaker.x = roomX;
        state.positions.rightSpeaker.y = state.lockSymmetry
          ? clamp(roomY, W / 2 + 0.2, W - padY)
          : roomY;
        if (state.lockSymmetry) {
          state.positions.leftSpeaker.x = state.positions.rightSpeaker.x;
          state.positions.leftSpeaker.y = W - state.positions.rightSpeaker.y;
        }
      } else if (activeHandle === "listener") {
        state.positions.listener.x = roomX;
        state.positions.listener.y = state.lockSymmetry ? W / 2 : roomY;
      }
      recomputeAndRender();
    } else if (viewType === "elev" && sideElevMetrics) {
      const { originX, originY, scale } = sideElevMetrics;
      const roomX = clamp((pt.x - originX) / scale, padX, L - padX);
      const roomZ = clamp(H - (pt.y - originY) / scale, padZ, H - padZ);

      if (activeHandle === "speakerElev") {
        state.positions.leftSpeaker.x = roomX;
        state.positions.leftSpeaker.z = roomZ;
        if (state.lockSymmetry) {
          state.positions.rightSpeaker.x = roomX;
          state.positions.rightSpeaker.z = roomZ;
        }
      } else if (activeHandle === "listenerElev") {
        state.positions.listener.x = roomX;
        state.positions.listener.z = roomZ;
      }
      recomputeAndRender();
    }
  });

  const endDrag = (evt) => {
    if (!activeHandle) return;
    activeHandle = null;
    try {
      svg.releasePointerCapture(evt.pointerId);
    } catch (_) {
      // ignore if already released
    }
  };
  svg.addEventListener("pointerup", endDrag);
  svg.addEventListener("pointercancel", endDrag);
}

/* ---------- EXPORT HELPERS ---------- */
function downloadText(filename, text, mimeType) {
  const blob = new Blob([text], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/* ---------- INIT ---------- */
function init() {
  el.roomLength = $("room-length");
  el.roomWidth = $("room-width");
  el.roomHeight = $("room-height");
  el.valLength = $("val-length");
  el.valWidth = $("val-width");
  el.valHeight = $("val-height");
  el.roomTemp = $("room-temp");
  el.valTemp = $("val-temp");
  el.roomRt60 = $("room-rt60");
  el.valRt60 = $("val-rt60");

  el.cardBolt = $("card-bolt");
  el.statBoltRatio = $("stat-bolt-ratio");
  el.badgeBolt = $("badge-bolt");
  el.statBoltNote = $("stat-bolt-note");

  el.cardBonello = $("card-bonello");
  el.statBonelloVal = $("stat-bonello-val");
  el.badgeBonello = $("badge-bonello");
  el.statBonelloNote = $("stat-bonello-note");

  el.statSchroeder = $("stat-schroeder");
  el.statSchroederNote = $("stat-schroeder-note");
  el.statLowest = $("stat-lowest");
  el.statLowestNote = $("stat-lowest-note");

  el.lockSymmetry = $("lock-symmetry");
  el.showCrossRays = $("show-cross-rays");
  el.reset38Btn = $("reset-38-btn");
  el.stereoReadout = $("stereo-readout");
  el.floorPlanSvg = $("floor-plan-svg");
  el.sideElevSvg = $("side-elev-svg");
  el.panelCoordsGrid = $("panel-coords-grid");
  el.sbirTbody = $("sbir-tbody");

  el.modeSpectrumSvg = $("mode-spectrum-svg");
  el.modeHoverReadout = $("mode-hover-readout");
  el.bonelloSvg = $("bonello-svg");
  el.modeWarnings = $("mode-warnings");
  el.modesCountLabel = $("modes-count-label");
  el.modesTbody = $("modes-tbody");

  el.absThickness = $("abs-thickness");
  el.absAirgap = $("abs-airgap");
  el.absSigma = $("abs-sigma");
  el.valThickness = $("val-thickness");
  el.valAirgap = $("val-airgap");
  el.valSigma = $("val-sigma");
  el.absSummaryHint = $("abs-summary-hint");
  el.absorberSvg = $("absorber-svg");
  el.absorberTbody = $("absorber-tbody");

  el.copyMdBtn = $("copy-md-btn");
  el.downloadMdBtn = $("download-md-btn");
  el.downloadJsonBtn = $("download-json-btn");

  // Unit toggle
  document.querySelectorAll("[data-unit]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.unitSystem = btn.getAttribute("data-unit");
      document.querySelectorAll("[data-unit]").forEach((b) => {
        b.setAttribute("aria-pressed", String(b === btn));
      });
      syncRoomInputsFromState();
      recomputeAndRender();
    });
  });

  // Room dimension inputs
  const onDimChange = () => {
    const factor = state.unitSystem === "imperial" ? FEET_TO_METERS : 1;
    const l = parseFloat(el.roomLength.value) * factor;
    const w = parseFloat(el.roomWidth.value) * factor;
    const h = parseFloat(el.roomHeight.value) * factor;
    if (Number.isFinite(l) && l >= 1.2 && l <= 30) state.room.length = l;
    if (Number.isFinite(w) && w >= 1.2 && w <= 30) state.room.width = w;
    if (Number.isFinite(h) && h >= 1.6 && h <= 12) state.room.height = h;
    el.valLength.textContent = formatLength(state.room.length, state.unitSystem);
    el.valWidth.textContent = formatLength(state.room.width, state.unitSystem);
    el.valHeight.textContent = formatLength(state.room.height, state.unitSystem);
    recomputeAndRender();
  };
  el.roomLength.addEventListener("input", onDimChange);
  el.roomWidth.addEventListener("input", onDimChange);
  el.roomHeight.addEventListener("input", onDimChange);

  // Room presets
  document.querySelectorAll(".preset-room-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.room.length = parseFloat(btn.dataset.l);
      state.room.width = parseFloat(btn.dataset.w);
      state.room.height = parseFloat(btn.dataset.h);
      state.positions = getDefaultPositions(state.room);
      syncRoomInputsFromState();
      recomputeAndRender();
    });
  });

  el.roomTemp.addEventListener("input", () => {
    state.temperatureC = parseFloat(el.roomTemp.value);
    recomputeAndRender();
  });

  el.roomRt60.addEventListener("input", () => {
    state.rt60Seconds = parseFloat(el.roomRt60.value);
    recomputeAndRender();
  });

  el.lockSymmetry.addEventListener("change", () => {
    state.lockSymmetry = el.lockSymmetry.checked;
    if (state.lockSymmetry) {
      state.positions.rightSpeaker.x = state.positions.leftSpeaker.x;
      state.positions.rightSpeaker.y = state.room.width - state.positions.leftSpeaker.y;
      state.positions.rightSpeaker.z = state.positions.leftSpeaker.z;
      state.positions.listener.y = state.room.width / 2;
      recomputeAndRender();
    }
  });

  el.showCrossRays.addEventListener("change", () => {
    state.showCrossRays = el.showCrossRays.checked;
    recomputeAndRender();
  });

  el.reset38Btn.addEventListener("click", () => {
    state.positions = getDefaultPositions(state.room);
    recomputeAndRender();
  });

  // Mode table filter
  document.querySelectorAll("[data-mode-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.modeFilter = btn.getAttribute("data-mode-filter");
      document.querySelectorAll("[data-mode-filter]").forEach((b) => {
        b.setAttribute("aria-pressed", String(b === btn));
      });
      if (state.lastAnalysis) renderModesTable(state.lastAnalysis.modes.modes);
    });
  });

  // Absorber controls & presets
  const onAbsorberChange = () => {
    state.absorber.thicknessMm = parseFloat(el.absThickness.value);
    state.absorber.airGapMm = parseFloat(el.absAirgap.value);
    state.absorber.flowResistivity = parseFloat(el.absSigma.value);
    recomputeAndRender();
  };
  el.absThickness.addEventListener("input", onAbsorberChange);
  el.absAirgap.addEventListener("input", onAbsorberChange);
  el.absSigma.addEventListener("input", onAbsorberChange);

  document.querySelectorAll(".abs-preset-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.absorber.flowResistivity = parseFloat(btn.dataset.sigma);
      state.absorber.thicknessMm = parseFloat(btn.dataset.thick);
      state.absorber.airGapMm = parseFloat(btn.dataset.gap);
      el.absSigma.value = String(state.absorber.flowResistivity);
      el.absThickness.value = String(state.absorber.thicknessMm);
      el.absAirgap.value = String(state.absorber.airGapMm);
      recomputeAndRender();
    });
  });

  // Export actions
  el.copyMdBtn.addEventListener("click", async () => {
    if (!state.lastAnalysis) return;
    const md = formatRoomReportMarkdown(state.lastAnalysis, {
      unitSystem: state.unitSystem,
    });
    try {
      await navigator.clipboard.writeText(md);
      const prev = el.copyMdBtn.textContent;
      el.copyMdBtn.textContent = "Copied Markdown";
      setTimeout(() => {
        el.copyMdBtn.textContent = prev;
      }, 1800);
    } catch (_) {
      downloadText("room-acoustics-report.md", md, "text/markdown;charset=utf-8");
    }
  });

  el.downloadMdBtn.addEventListener("click", () => {
    if (!state.lastAnalysis) return;
    const md = formatRoomReportMarkdown(state.lastAnalysis, {
      unitSystem: state.unitSystem,
    });
    downloadText("room-acoustics-report.md", md, "text/markdown;charset=utf-8");
  });

  el.downloadJsonBtn.addEventListener("click", () => {
    if (!state.lastAnalysis) return;
    const json = formatRoomReportJson(state.lastAnalysis, true);
    downloadText("studio-layout.room.json", json, "application/json;charset=utf-8");
  });

  setupSvgDragging(el.floorPlanSvg, "floor");
  setupSvgDragging(el.sideElevSvg, "elev");

  syncRoomInputsFromState();
  recomputeAndRender();
}

document.addEventListener("DOMContentLoaded", init);
