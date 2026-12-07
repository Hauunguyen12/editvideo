import type { ClipChromaKey, ClipColorAdjust } from "@/types/timeline";

export const COLOR_PRESETS: ReadonlyArray<{
  id: string;
  label: string;
  color: ClipColorAdjust | undefined;
}> = [
  { id: "reset", label: "Mặc định", color: undefined },
  {
    id: "deyellow-soft",
    label: "Khử vàng nhẹ",
    color: {
      temperature: -35,
      tint: -4,
      brightness: 4,
      contrast: 6,
      saturation: 2,
    },
  },
  {
    id: "deyellow-strong",
    label: "Khử vàng mạnh",
    color: {
      temperature: -68,
      tint: -8,
      brightness: 6,
      contrast: 8,
      saturation: 0,
    },
  },
  {
    id: "clean-skin",
    label: "Da sáng trong",
    color: {
      temperature: -45,
      tint: -10,
      brightness: 8,
      contrast: 8,
      saturation: 8,
    },
  },
];

export const CHROMA_PRESETS: ReadonlyArray<{
  id: string;
  label: string;
  key: ClipChromaKey;
}> = [
  {
    id: "green",
    label: "Xanh lá",
    key: {
      enabled: true,
      color: "#00b140",
      similarity: 0.22,
      blend: 0.08,
      despill: 0.6,
    },
  },
  {
    id: "blue",
    label: "Xanh dương",
    key: {
      enabled: true,
      color: "#0047bb",
      similarity: 0.22,
      blend: 0.08,
      despill: 0.6,
    },
  },
  {
    id: "white",
    label: "Nền trắng",
    key: {
      enabled: true,
      color: "#f4f4f4",
      similarity: 0.18,
      blend: 0.08,
      despill: 0,
    },
  },
  {
    id: "black",
    label: "Nền đen",
    key: {
      enabled: true,
      color: "#080808",
      similarity: 0.16,
      blend: 0.06,
      despill: 0,
    },
  },
];

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

export function hasColorAdjust(color?: ClipColorAdjust): boolean {
  if (!color) return false;
  return Boolean(
    color.temperature ||
      color.tint ||
      color.brightness ||
      color.contrast ||
      color.saturation,
  );
}

export function hasChromaKey(key?: ClipChromaKey): boolean {
  return Boolean(key?.enabled && /^#[0-9a-f]{6}$/i.test(key.color));
}

export function parseHexRgb(hex: string): [number, number, number] {
  const clean = /^#[0-9a-f]{6}$/i.test(hex) ? hex.slice(1) : "00b140";
  return [
    parseInt(clean.slice(0, 2), 16) / 255,
    parseInt(clean.slice(2, 4), 16) / 255,
    parseInt(clean.slice(4, 6), 16) / 255,
  ];
}

/** Neutral colors (white, gray, black) lack chroma; use RGB colorkey instead of YUV chromakey. */
export function isNeutralKeyColor(hex: string): boolean {
  const [r, g, b] = parseHexRgb(hex);
  return Math.max(r, g, b) - Math.min(r, g, b) < 0.14;
}

export function computeColorParams(color?: ClipColorAdjust) {
  const t = clamp(color?.temperature ?? 0, -100, 100) / 100;
  const g = clamp(color?.tint ?? 0, -100, 100) / 100;
  const bri = clamp(color?.brightness ?? 0, -50, 50) / 200;
  const con = 1 + clamp(color?.contrast ?? 0, -50, 50) / 100;
  const sat = 1 + clamp(color?.saturation ?? 0, -100, 100) / 100;
  const rGain = clamp((1 + 0.18 * t) * (1 - 0.06 * g), 0.5, 1.5);
  const gGain = clamp((1 + 0.03 * t) * (1 + 0.16 * g), 0.5, 1.5);
  const bGain = clamp((1 - 0.24 * t) * (1 - 0.06 * g), 0.5, 1.5);
  return { rGain, gGain, bGain, bri, con, sat };
}

/** 5x4 color matrix values string (sRGB) matching FFmpeg colorchannelmixer + eq. */
export function buildSvgColorMatrix(color?: ClipColorAdjust): {
  matrix: string;
  saturation: number;
} {
  const { rGain, gGain, bGain, bri, con, sat } = computeColorParams(color);
  const offset = 0.5 * (1 - con) + bri;
  const rr = (con * rGain).toFixed(4);
  const gg = (con * gGain).toFixed(4);
  const bb = (con * bGain).toFixed(4);
  const off = offset.toFixed(4);
  return {
    matrix: `${rr} 0 0 0 ${off} 0 ${gg} 0 0 ${off} 0 0 ${bb} 0 ${off} 0 0 0 1 0`,
    saturation: Number(sat.toFixed(4)),
  };
}

export function buildFfmpegColorFilter(color?: ClipColorAdjust): string {
  if (!hasColorAdjust(color)) return "";
  const { rGain, gGain, bGain, bri, con, sat } = computeColorParams(color);
  return `,colorchannelmixer=rr=${rGain.toFixed(4)}:gg=${gGain.toFixed(4)}:bb=${bGain.toFixed(4)},eq=brightness=${bri.toFixed(4)}:contrast=${con.toFixed(4)}:saturation=${sat.toFixed(4)}`;
}

export function despillChannel(hex: string): "green" | "blue" | null {
  if (isNeutralKeyColor(hex)) return null;
  const [r, g, b] = parseHexRgb(hex);
  if (b > g && b >= r) return "blue";
  if (g >= r && g >= b) return "green";
  return null;
}

export function buildFfmpegKeyFilter(key?: ClipChromaKey): string {
  if (!hasChromaKey(key)) return "";
  const sim = clamp(key!.similarity, 0.01, 0.65);
  const blend = clamp(key!.blend, 0, 0.45);
  const hex = "0x" + key!.color.slice(1).toLowerCase();
  if (isNeutralKeyColor(key!.color)) {
    return `,format=rgba,colorkey=color=${hex}:similarity=${sim.toFixed(3)}:blend=${blend.toFixed(3)}`;
  }
  // WebGL preview normalizes chroma distance by sqrt(0.5); FFmpeg chromakey normalizes by sqrt(2) (2x larger denominator).
  const ffSim = (sim * 0.5).toFixed(3);
  const ffBlend = (blend * 0.5).toFixed(3);
  const spillAmount = clamp(key!.despill ?? 0, 0, 1);
  const spillType = despillChannel(key!.color);
  const despill =
    spillType && spillAmount > 0
      ? `,despill=type=${spillType}:mix=${spillAmount.toFixed(3)}`
      : "";
  return `,chromakey=color=${hex}:similarity=${ffSim}:blend=${ffBlend}${despill}`;
}
