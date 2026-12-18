/** An exhaustive switch: the compiler fails when a case is missing, the runtime when a value is unknown. */
export function assertNever(value: never): never {
  throw new Error(`Unexpected value ${String(value)}`);
}
