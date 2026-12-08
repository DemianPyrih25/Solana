/**
 * Local run records for the spike (tools/.spike/, gitignored): what was requested, what came back,
 * signatures. T7 reads the last open record to compare margins after the fill.
 */
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { toJson } from "./json";

const DIR = new URL("../../.spike/", import.meta.url);

export interface RunRecord {
  readonly kind: string;
  readonly at: string;
  readonly [key: string]: unknown;
}

export async function saveRun(kind: string, data: Record<string, unknown>): Promise<string> {
  await mkdir(DIR, { recursive: true });
  const at = new Date().toISOString();
  const file = `${at.replace(/[:.]/g, "-")}-${kind}.json`;
  await writeFile(new URL(file, DIR), toJson({ kind, at, ...data }));
  return join("tools/.spike", file);
}

/** Most recent record of a kind, or undefined. */
export async function lastRun(kind: string): Promise<RunRecord | undefined> {
  let files: string[];
  try {
    files = await readdir(DIR);
  } catch {
    return undefined;
  }
  const match = files.filter((f) => f.endsWith(`-${kind}.json`)).sort().at(-1);
  if (match === undefined) return undefined;
  return JSON.parse(await readFile(new URL(match, DIR), "utf8")) as RunRecord;
}
