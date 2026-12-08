/** JSON helpers that survive bigint and Uint8Array values (Rise and @solana/kit use both). */

function replacer(_key: string, value: unknown): unknown {
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Uint8Array) return `<${value.length} bytes>`;
  return value;
}

/** Pretty JSON for console output and run records. */
export function toJson(value: unknown, indent = 2): string {
  return JSON.stringify(value, replacer, indent);
}

/** Error message without a stack, for one-line reporting of REST or RPC refusals. */
export function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    const cause = (error as Error & { cause?: unknown }).cause;
    return cause === undefined ? error.message : `${error.message} (cause: ${errorMessage(cause)})`;
  }
  return typeof error === "string" ? error : toJson(error, 0);
}
