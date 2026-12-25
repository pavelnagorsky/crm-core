/** The start of a text, up to `limit`, never with half of an emoji: Postgres refuses it in `jsonb`. */
export function textStart(text: string, limit: number): string {
  const start = text.slice(0, Math.max(0, limit));
  const last = start.charCodeAt(start.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? start.slice(0, -1) : start;
}
