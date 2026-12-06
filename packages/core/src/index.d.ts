export declare const DEFAULT_SPEED_OF_SOUND: number;
export declare const DEFAULT_TEMPERATURE_C: number;
export declare const DEFAULT_AIR_DENSITY: number;
export declare const BOLT_POLYGON: ReadonlyArray<readonly [number, number]>;
export declare const ROOM_MODE_CAVEATS: ReadonlyArray<string>;
export declare const SBIR_CAVEATS: ReadonlyArray<string>;
export declare const ABSORBER_CAVEATS: ReadonlyArray<string>;

export type ModeType = "axial" | "tangential" | "oblique";
export type RoomAxis = "length" | "width" | "height";
export type BoundarySurface = "front" | "rear" | "left" | "right" | "floor" | "ceiling";
export type UnitSystem = "metric" | "imperial";

export interface RoomDimensions {
  length: number;
  width: number;
  height: number;
}

export interface Point3D {
  x: number;
  y: number;
  z: number;
}

export interface SpeedOptions {
  speedOfSound?: number;
  temperatureC?: number;
}

export interface RoomMode {
  nx: number;
  ny: number;
  nz: number;
  frequency: number;
  type: ModeType;
  axis: RoomAxis | null;
  relativeWeight: number;
  label: string;
}

export interface BoltCheckResult {
  inBoltArea: boolean;
  ratioW: number;
  ratioL: number;
  widthToHeight: number;
  lengthToHeight: number;
  normalizedRatio: string;
  polygon: ReadonlyArray<readonly [number, number]>;
  summary: string;
}

export interface BonelloBand {
  label: string;
  nominalHz: number;
  centerHz: number;
  lowHz: number;
  highHz: number;
  count: number;
  axialCount: number;
  tangentialCount: number;
  obliqueCount: number;
  modes: RoomMode[];
}

export interface BonelloResult {
  passed: boolean;
  monotonic: boolean;
  firstOccupiedBand: string | null;
  violations: Array<{
    bandLabel: string;
    count: number;
    previousLabel: string;
    previousCount: number;
  }>;
  coincidenceViolations: Array<{
    bandLabel: string;
    frequencyHz: number;
    modes: [string, string];
    bandCount: number;
  }>;
  evaluatedBands: BonelloBand[];
  bands: BonelloBand[];
  summary: string;
}

export interface ModeClusterWarning {
  kind: "axial-coincidence" | "axial-tight-pair" | "mode-cluster";
  severity: "high" | "medium";
  centerHz: number;
  spanHz: number;
  modes: RoomMode[];
  message: string;
}

export interface SchroederResult {
  frequencyHz: number;
  rayAcousticsHz: number;
  volumeM3: number;
  rt60Seconds: number;
}

export interface RoomModeAnalysis {
  dimensions: RoomDimensions;
  volumeM3: number;
  surfaceAreaM2: number;
  speedOfSound: number;
  maxFrequency: number;
  modes: RoomMode[];
  counts: {
    total: number;
    axial: number;
    tangential: number;
    oblique: number;
  };
  lowestMode: RoomMode | null;
  bolt: BoltCheckResult;
  bonello: BonelloResult;
  clusters: ModeClusterWarning[];
  schroeder: SchroederResult;
  caveats: ReadonlyArray<string>;
}

export interface QuarterWaveNulls {
  distanceM: number;
  firstNullHz: number;
  firstPeakHz: number;
  secondNullHz: number;
  thirdNullHz: number;
}

export interface BoundarySbirEntry extends QuarterWaveNulls {
  boundary: string;
  zone: "critical-low-mid" | "absorbable-mid" | "sub-bass";
  note: string;
  label?: string;
  speaker?: string;
}

export interface MirrorReflectionResult {
  surface: BoundarySurface;
  point: Point3D;
  directDistanceM: number;
  reflectedDistanceM: number;
  pathDeltaM: number;
  delayMs: number;
  combFirstNullHz: number;
  incidenceAngleDeg: number;
  reflectionAngleDeg: number;
}

export interface SbirAndReflectionsAnalysis {
  room: RoomDimensions;
  speedOfSound: number;
  positions: {
    leftSpeaker: Point3D;
    rightSpeaker: Point3D;
    listener: Point3D;
  };
  stereo: {
    speakerSeparationM: number;
    leftToListenerM: number;
    rightToListenerM: number;
    symmetryDeltaM: number;
    stereoAngleDeg: number;
    listenerDepthRatio: number;
    isSymmetric: boolean;
  };
  sbir: {
    left: Record<string, BoundarySbirEntry>;
    right: Record<string, BoundarySbirEntry>;
    listenerRear: BoundarySbirEntry;
    primary: BoundarySbirEntry[];
  };
  reflections: {
    left: Record<BoundarySurface, MirrorReflectionResult>;
    right: Record<BoundarySurface, MirrorReflectionResult>;
  };
  panelGuides: {
    leftWall: {
      surface: "left";
      primaryPoint: Point3D;
      crossPoint: Point3D;
      centerX: number;
      spanX: number;
      centerZ: number;
      primaryDelayMs: number;
    };
    rightWall: {
      surface: "right";
      primaryPoint: Point3D;
      crossPoint: Point3D;
      centerX: number;
      spanX: number;
      centerZ: number;
      primaryDelayMs: number;
    };
    ceilingCloud: {
      surface: "ceiling";
      leftPoint: Point3D;
      rightPoint: Point3D;
      centerX: number;
      centerY: number;
      spanY: number;
      primaryDelayMs: number;
    };
    rearWall: {
      surface: "rear";
      leftPoint: Point3D;
      rightPoint: Point3D;
      centerY: number;
      spanY: number;
      centerZ: number;
      primaryDelayMs: number;
    };
  };
  caveats: ReadonlyArray<string>;
}

export interface AbsorberPreset {
  id: string;
  name: string;
  flowResistivity: number;
  recommendedThicknessMm: number;
  recommendedAirGapMm: number;
  note: string;
}

export interface AbsorberOptions extends SpeedOptions {
  thicknessMm: number;
  airGapMm?: number;
  flowResistivity?: number;
  airDensity?: number;
  minFreqHz?: number;
  maxFreqHz?: number;
  numPoints?: number;
}

export interface MikiPoint {
  frequencyHz: number;
  alpha: number;
  reflectionMag: number;
  impedanceRe: number;
  impedanceIm: number;
  fOverSigma: number;
}

export interface MikiCurveResult {
  params: {
    thicknessMm: number;
    airGapMm: number;
    totalDepthMm: number;
    flowResistivity: number;
    speedOfSound: number;
    minFreqHz: number;
    maxFreqHz: number;
  };
  points: MikiPoint[];
  octaveBands: Record<"63" | "125" | "250" | "500" | "1000" | "2000" | "4000", number>;
  nrcEstimate: number;
  quarterWaveHz: number;
  halfAbsorbHz: number | null;
  caveats: ReadonlyArray<string>;
}

export interface AbsorberComparison {
  primary: MikiCurveResult;
  reference: MikiCurveResult;
  lowMidGainAt125Hz: number;
  lowMidGainAt250Hz: number;
}

export interface StudioRoomAnalysis {
  schemaVersion: string;
  tool: string;
  generatedAt: string;
  modes: RoomModeAnalysis;
  geometry: SbirAndReflectionsAnalysis;
  absorber: AbsorberComparison;
  caveats: string[];
}

export declare const ABSORBER_PRESETS: ReadonlyArray<AbsorberPreset>;
export declare const THIN_FOAM_BASELINE: {
  id: string;
  name: string;
  thicknessMm: number;
  airGapMm: number;
  flowResistivity: number;
};

export declare function speedOfSoundFromTemperature(temperatureC?: number): number;
export declare function resolveSpeedOfSound(options?: SpeedOptions): number;
export declare function checkBoltArea(length: number, width: number, height: number): BoltCheckResult;
export declare function calculateRoomModes(
  options: RoomDimensions & SpeedOptions & { maxFrequency?: number }
): RoomMode[];
export declare function evaluateBonello(
  modes: RoomMode[],
  options?: { maxBandHz?: number; coincidenceToleranceHz?: number }
): BonelloResult;
export declare function detectModeClusters(
  modes: RoomMode[],
  options?: {
    maxFrequency?: number;
    axialThresholdHz?: number;
    axialPercentThreshold?: number;
    clusterWindowHz?: number;
  }
): ModeClusterWarning[];
export declare function calculateSchroederFrequency(
  volumeM3: number,
  rt60Seconds?: number
): SchroederResult;
export declare function analyzeRoomModes(
  options: RoomDimensions & SpeedOptions & { maxFrequency?: number; rt60Seconds?: number }
): RoomModeAnalysis;

export declare function getDefaultPositions(
  room: RoomDimensions,
  options?: { listenerRatio?: number; speakerFrontOffset?: number; earHeight?: number }
): { leftSpeaker: Point3D; rightSpeaker: Point3D; listener: Point3D };
export declare function calculateQuarterWaveNulls(
  distanceM: number,
  speedOfSound?: number
): QuarterWaveNulls;
export declare function calculateMirrorPoint(
  source: Point3D,
  listener: Point3D,
  surface: BoundarySurface,
  room: RoomDimensions,
  speedOfSound?: number
): MirrorReflectionResult;
export declare function analyzeSbirAndReflections(
  options: SpeedOptions & {
    room: RoomDimensions;
    leftSpeaker?: Partial<Point3D> & { x: number; y: number };
    rightSpeaker?: Partial<Point3D> & { x: number; y: number };
    listener?: Partial<Point3D> & { x: number; y: number };
    listenerRatio?: number;
    speakerFrontOffset?: number;
    earHeight?: number;
  }
): SbirAndReflectionsAnalysis;

export declare function calculateMikiPoint(
  frequencyHz: number,
  options: AbsorberOptions
): MikiPoint;
export declare function calculateMikiCurve(options?: Partial<AbsorberOptions>): MikiCurveResult;
export declare function compareAbsorbers(
  primaryOptions?: Partial<AbsorberOptions>,
  referenceOptions?: Partial<AbsorberOptions>
): AbsorberComparison;

export declare function formatLength(meters: number, unitSystem?: UnitSystem): string;
export declare function formatSmallLength(meters: number, unitSystem?: UnitSystem): string;
export declare function formatThickness(mm: number, unitSystem?: UnitSystem): string;
export declare function analyzeStudioRoom(options: {
  room: RoomDimensions;
  temperatureC?: number;
  speedOfSound?: number;
  rt60Seconds?: number;
  maxFrequency?: number;
  leftSpeaker?: Point3D;
  rightSpeaker?: Point3D;
  listener?: Point3D;
  listenerRatio?: number;
  absorber?: { thicknessMm?: number; airGapMm?: number; flowResistivity?: number };
  referenceAbsorber?: Partial<AbsorberOptions>;
}): StudioRoomAnalysis;
export declare function formatRoomReportMarkdown(
  analysis: StudioRoomAnalysis,
  options?: { unitSystem?: UnitSystem }
): string;
export declare function formatRoomReportJson(
  analysis: StudioRoomAnalysis,
  pretty?: boolean
): string;
