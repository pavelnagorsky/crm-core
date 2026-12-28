const SHORTEST = 4;

/**
 * Short names of records for the model: the same record has the same name in every answer, so what the talk says stays
 * true, and a name out of thin air means nothing.
 */
export function refsOf(
  ids: readonly string[],
  prefix: string,
): Map<string, string> {
  const unique = [...new Set(ids)];
  const hex = (id: string) => id.replaceAll('-', '');
  for (let length = SHORTEST; ; length++) {
    const refs = new Map(
      unique.map((id) => [id, prefix + hex(id).slice(0, length)]),
    );
    if (new Set(refs.values()).size === unique.length) return refs;
  }
}
