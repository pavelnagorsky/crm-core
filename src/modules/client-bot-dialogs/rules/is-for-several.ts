const SEVERAL =
  /(?<!\p{L})(?:вдво[её]м|втро[её]м|вчетвером|одновременно|(?:на|нас)\s+(?:двое|двоих|трое|троих|четверо|четверых)|(?:мы|нас|меня)\s+с\s+\p{L}+(?:ой|ей|ем|ом)(?!\p{L}))/iu;

export function isForSeveral(fresh: readonly string[]): boolean {
  return SEVERAL.test(fresh.join('\n'));
}
