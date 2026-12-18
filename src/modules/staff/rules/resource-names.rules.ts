/** «Пул 4» -> { base: 'Пул', number: 4 }; a name without a trailing number has none. */
export function splitNumberedName(name: string): { base: string; number: number | null } {
  const match = /^(.*\S)\s+(\d{1,4})$/.exec(name.trim());
  return match
    ? { base: match[1], number: Number(match[2]) }
    : { base: name.trim(), number: null };
}

/**
 * Names of `count` resources created at once (docs/resources-rental-tech.md, 3.1): «Пул» and 3 with «Пул 1», «Пул 2»
 * taken give «Пул 3», «Пул 4», «Пул 5». One resource keeps the name as typed.
 */
export function numberedResourceNames(
  name: string,
  count: number,
  takenNames: readonly string[],
): string[] {
  if (count === 1) return [name.trim()];
  const { base } = splitNumberedName(name);
  const key = base.toLocaleLowerCase('ru');
  const taken = takenNames
    .map(splitNumberedName)
    .filter((item) => item.base.toLocaleLowerCase('ru') === key && item.number !== null)
    .map((item) => item.number as number);
  const first = taken.length ? Math.max(...taken) + 1 : 1;
  return Array.from({ length: count }, (_, index) => `${base} ${first + index}`);
}
