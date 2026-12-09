const SERIAL_NUMBER_QUERY_PATTERN = /^(?:№\s*)?(\d+)$/u;
const MAX_SERIAL_NUMBER = 2_147_483_647;

/** Reads a number-only search such as "1042", "№1042" or "№ 1042". */
export function parseSerialNumberQuery(search: string): number | null {
  const match = SERIAL_NUMBER_QUERY_PATTERN.exec(search.trim());
  if (!match) return null;

  const number = Number(match[1]);
  if (!Number.isSafeInteger(number) || number < 1 || number > MAX_SERIAL_NUMBER)
    return null;

  return number;
}
