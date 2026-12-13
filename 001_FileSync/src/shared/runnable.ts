import type { Action } from "./types";
export function runnable(a: Action): boolean {
  return a.kind !== "conflict" && (a.kind !== "noop" || !!a.seedBaseline);
}
