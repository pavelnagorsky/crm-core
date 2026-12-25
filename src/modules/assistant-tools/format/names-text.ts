/** «Стрижка, Укладка»: each name once. */
export const namesText = (names: readonly string[]): string =>
  [...new Set(names)].join(', ');
