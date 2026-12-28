const SPACES = /\s+/;
const WORDS = /([\s-])/;
/** «Ростов-на-Дону». */
const SMALL_WORDS = new Set(['на', 'над', 'под']);

/** The city is typed by hand: «минск» and «МИНСК» are «Минск». Null: no city. */
export function cityName(typed: string | null | undefined): string | null {
  const city = (typed ?? '').trim().split(SPACES).join(' ');
  if (!city) return null;
  const lower = city.toLocaleLowerCase('ru');
  if (city !== lower && city !== city.toLocaleUpperCase('ru')) return city;
  return lower
    .split(WORDS)
    .map((word, index) =>
      index && SMALL_WORDS.has(word)
        ? word
        : word.charAt(0).toLocaleUpperCase('ru') + word.slice(1),
    )
    .join('');
}
