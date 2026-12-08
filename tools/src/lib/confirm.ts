/**
 * Interactive gates for live runs. A live run must be started with --live AND confirmed by typing
 * exactly YES on an interactive terminal; every transaction is confirmed again before it is sent.
 * Piped or non-interactive stdin is refused, so a live run can never be scripted by accident.
 */
import { createInterface } from "node:readline/promises";

export class NotConfirmedError extends Error {
  constructor(what: string) {
    super(`Not confirmed: ${what}. Nothing was sent.`);
    this.name = "NotConfirmedError";
  }
}

/** True only for the exact answer "YES" (surrounding whitespace ignored). */
export function isYes(answer: string): boolean {
  return answer.trim() === "YES";
}

export async function askYes(question: string): Promise<boolean> {
  if (!process.stdin.isTTY) {
    throw new Error("Live runs need an interactive terminal (stdin is not a TTY). Nothing was sent.");
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return isYes(await rl.question(`${question}\nType YES to continue: `));
  } finally {
    rl.close();
  }
}

/** Throw NotConfirmedError unless the operator types YES. */
export async function requireYes(question: string, what: string): Promise<void> {
  if (!(await askYes(question))) throw new NotConfirmedError(what);
}
