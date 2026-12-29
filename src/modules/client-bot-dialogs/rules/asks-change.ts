const CHANGE = [
  /(?<!\p{L})не\s+(?:могу|можем)\s+(?:\p{L}+\s+)?(?:прийти|придти|приехать|быть)(?!\p{L})/iu,
  /(?<!\p{L})не\s+(?:смогу|сможем|приду|прид[её]м|приеду|получ(?:ится|ается))(?!\p{L})/iu,
  /(?<!\p{L})(?:отмен(?:ить|ите|и|ю|им|яю|яем|а|у)|перенес(?:ти|ите|и|[её]м|у)|перенос(?:а|у)?|перезапи\p{L}+|сдвинуть)(?!\p{L})/iu,
];
const OTHER_TIME =
  /(?<!\p{L})(?:друг(?:ое|ой)|измени\p{L}+|поменя\p{L}+)\s+(?:время|день|дат[ау])(?!\p{L})/iu;
const BOOKING =
  /(?<!\p{L})(?:запиш(?:ите|и|усь|емся)|запис(?:аться|ать)|хочу\s+на(?!\p{L}))(?!\p{L})/iu;

/** «Запишите на другой день»: a new visit, not a change of one. */
export function asksBooking(fresh: readonly string[]): boolean {
  return BOOKING.test(fresh.join('\n'));
}

/** «Не смогу прийти», «перенесите»: the buttons for it are under the visits of the person. */
export function asksChange(fresh: readonly string[]): boolean {
  const text = fresh.join('\n');
  return (
    CHANGE.some((words) => words.test(text)) ||
    (OTHER_TIME.test(text) && !asksBooking(fresh))
  );
}
