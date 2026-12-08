/**
 * Reads the uniform annotations the design's shaders use (shaders/*.glsl, pen.dev format):
 *
 *   /**
 *    * @label Target
 *    * @color
 *    * @default #4E7A5D
 *    *\/
 *   uniform vec3 u_up;
 *
 * `@resolution` and `@time` mark the uniforms the canvas feeds (u_resolution, u_time).
 * The GLSL itself is used as-is (WebGL 1, GLSL ES 1.00).
 */

export type UniformType = "float" | "int" | "bool" | "vec2" | "vec3" | "vec4";

export interface UniformSpec {
  readonly name: string;
  readonly type: UniformType;
  readonly label?: string;
  readonly role?: "resolution" | "time";
  readonly color: boolean;
  /** Default as floats (a color becomes [r, g, b] in 0..1). */
  readonly defaultValue?: readonly number[];
  readonly range?: readonly [number, number];
}

/** A value a caller can pass: a number, a "#RRGGBB" color, or a float tuple. */
export type UniformValue = number | string | readonly number[];

const SIZES: Record<UniformType, number> = { float: 1, int: 1, bool: 1, vec2: 2, vec3: 3, vec4: 4 };

// An optional /** … */ block (never crossing its own end) directly before `uniform <type> <name>;`.
const UNIFORM_RE = /(?:\/\*\*((?:(?!\*\/)[\s\S])*)\*\/\s*)?uniform\s+(?:(?:lowp|mediump|highp)\s+)?(\w+)\s+(\w+)\s*;/g;

export function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(hex.trim());
  if (!m?.[1]) return null;
  const n = Number.parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function parseNumbers(text: string): number[] {
  return text
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number)
    .filter((n) => Number.isFinite(n));
}

export function parseUniforms(source: string): UniformSpec[] {
  const out: UniformSpec[] = [];
  for (const m of source.matchAll(UNIFORM_RE)) {
    const doc = m[1] ?? "";
    const type = m[2] as UniformType;
    const name = m[3] ?? "";
    if (!(type in SIZES)) continue;
    const tags = new Map<string, string>();
    for (const line of doc.split("\n")) {
      const t = /@(\w+)\s*(.*)$/.exec(line.replace(/^\s*\*\s?/, ""));
      if (t?.[1]) tags.set(t[1], (t[2] ?? "").trim());
    }
    const color = tags.has("color");
    const rawDefault = tags.get("default");
    let defaultValue: number[] | undefined;
    if (rawDefault !== undefined) {
      defaultValue = color || rawDefault.startsWith("#") ? (hexToRgb(rawDefault) ?? undefined) : parseNumbers(rawDefault);
    }
    const range = tags.has("range") ? parseNumbers(tags.get("range") ?? "") : [];
    const role = tags.has("resolution") || name === "u_resolution" ? "resolution" : tags.has("time") || name === "u_time" ? "time" : undefined;
    out.push({
      name,
      type,
      color,
      ...(tags.get("label") ? { label: tags.get("label") } : {}),
      ...(role ? { role } : {}),
      ...(defaultValue && defaultValue.length > 0 ? { defaultValue } : {}),
      ...(range.length === 2 ? { range: [range[0] ?? 0, range[1] ?? 0] as const } : {}),
    });
  }
  return out;
}

/** Converts a caller value to floats for `spec`, or null if it does not fit. */
export function toFloats(spec: UniformSpec, value: UniformValue): number[] | null {
  const size = SIZES[spec.type];
  let v: number[] | null;
  if (typeof value === "string") v = hexToRgb(value);
  else if (typeof value === "number") v = [value];
  else v = [...value];
  if (!v) return null;
  if (v.length === size) return v;
  if (size === 4 && v.length === 3) return [...v, 1];
  return null;
}
