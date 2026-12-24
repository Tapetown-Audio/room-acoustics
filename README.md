# room-acoustics (`@tapetown-audio/room-acoustics`)

A room mode is a bass note that fits between two walls, and the lowest one is the speed of sound divided by twice the distance: about 34 Hz in a room 5 metres long. Use it at [acoustics.tapetownstudio.com](https://acoustics.tapetownstudio.com/).

Zero-dependency studio room acoustics engine and browser-local workbench for **`acoustics.tapetownstudio.com`**.

Built by [Tapetown Studio](https://www.tapetownstudio.com/) (Rasmus Bredvig, producer and mixing engineer, and Gustav Scheel, mixing and mastering engineer): mix studio in central Aarhus (open and operating), recording studio on Djursland, and building [The Reserve](https://thereserve.dk/) at Friland on Djursland inside Mols Bjerge National Park (about 30 minutes from Aarhus, under 10 minutes from Aarhus Airport), opening in 2027.

## What is inside

- **`packages/core` (`@tapetown-audio/room-acoustics`)**: Pure ESM JavaScript with full TypeScript `.d.ts` definitions and zero external dependencies.
  - **Room Modes (`src/modes.js`)**: Axial, tangential, and oblique standing-wave frequencies up to 300 Hz with temperature-adjustable speed of sound, Bolt (1946) room-ratio check, Bonello (1981) 1/3-octave modal density criterion, mode-clustering and axial-coincidence warnings, and Schroeder transition frequency (`f_s = 2000 * sqrt(RT60 / V)`).
  - **SBIR & First-Reflection Geometry (`src/sbir.js`)**: Exact quarter-wave Speaker-Boundary Interference Response (SBIR) first-null (`f = c / 4d`) and peak frequencies for front wall, side walls, ceiling, floor, and rear wall, plus exact 3D image-source law-of-reflection mirror-point coordinates for side panels, ceiling cloud, and rear wall treatment.
  - **Porous Absorber Model (`src/absorber.js`)**: Exact Miki (1990) normal-incidence complex impedance and absorption-coefficient curve (`alpha(f)` from 40 Hz to 4,000 Hz) for mineral wool, Rockwool, and rigid fiberglass panels by thickness (mm), air gap behind panel (mm), and gas flow resistivity (`Pa*s/m^2`), with side-by-side comparison against 25 mm thin acoustic foam.
  - **Spec-Sheet Exporters (`src/report.js`)**: Unified room analysis plus Markdown and JSON (`.room.json`) export in metric or imperial units.
- **`site/` (`acoustics.tapetownstudio.com`)**: Static, zero-tracking, zero-upload Cloudflare Workers site featuring draggable Floor Plan and Side Elevation SVGs, mode spectrum and Bonello bar charts, SBIR readout table, interactive Miki absorber curves, metric/imperial toggle, and plain-language studio acoustics explanations.

## Quick start

```sh
npm test
npm run build
npm run dev
```

Then open `http://127.0.0.1:8789/` in your browser.

## Library usage

```js
import {
  analyzeStudioRoom,
  formatRoomReportMarkdown,
} from "@tapetown-audio/room-acoustics";

const analysis = analyzeStudioRoom({
  room: { length: 5.0, width: 4.0, height: 2.7 },
  temperatureC: 20,
  rt60Seconds: 0.35,
  absorber: {
    thicknessMm: 100,
    airGapMm: 100,
    flowResistivity: 12000, // Pa*s/m^2 (Rockwool Flexi / RW3 range)
  },
});

console.log(analysis.modes.bolt.inBoltArea); // true
console.log(analysis.modes.bonello.passed); // true
console.log(analysis.modes.schroeder.frequencyHz); // ~161 Hz
console.log(analysis.geometry.sbir.left.frontWall.firstNullHz);
console.log(analysis.absorber.primary.octaveBands["125"]); // ~0.61
console.log(formatRoomReportMarkdown(analysis, { unitSystem: "metric" }));
```

## Physical caveats

- **Rectangular rigid-wall baseline**: Modal math assumes flat, parallel, rigid walls. Stud drywall, windows, doors, and suspended ceilings flex at low frequencies and shift or damp real peaks.
- **Non-rectangular rooms**: Sloped ceilings, angled walls, and open alcoves change modal behavior relative to a shoebox room.
- **Point-source SBIR**: Real studio monitors have cabinet depth, baffle diffraction, and bass ports, and desks introduce an early bounce not modeled in bare-room wall geometry.
- **Normal-incidence porous model**: Miki (1990) models perpendicular incidence on a rigid-backed layer; real framed studio panels also see angled reflections and edge diffraction.
- **Measure the physical room**: Always confirm final monitor placement and bass treatment with a calibrated measurement microphone in REW.

## References

- R. H. Bolt, "Note on Normal Frequency Statistics for Rectangular Rooms," *J. Acoust. Soc. Am.* 18(1), 130-133 (1946).
- O. J. Bonello, "A New Criterion for the Distribution of Normal Room Modes," *J. Audio Eng. Soc.* 29(9), 597-606 (1981).
- M. R. Schroeder, "Statistical Parameters of the Frequency Response Curves of Large Rooms," *J. Audio Eng. Soc.* 35(5), 299-306 (1987).
- Y. Miki, "Acoustical properties of porous materials - Modifications of Delany-Bazley models," *J. Acoust. Soc. Jpn. (E)* 11(1), 19-24 (1990).

## License

MIT. See [LICENSE](./LICENSE) and [CITATION.cff](./CITATION.cff).
