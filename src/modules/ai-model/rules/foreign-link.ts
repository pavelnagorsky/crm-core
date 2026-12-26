/** Addresses with and without «https://», names of Telegram and Instagram. */
const LINK =
  /(?:https?:\/\/|www\.)[^\s<>«»"')\]]+|(?<![\p{L}\p{N}._])@[a-z][\w.]{3,}|(?<![\p{L}\p{N}@])(?:[a-z\d-]+\.)+[a-z]{2,}(?![\p{L}\p{N}])[^\s<>«»"')\]]*/giu;

/** The first link of a text the model could not have read anywhere; null: there is none. */
export function foreignLink(text: string, read: string): string | null {
  const known = read.toLowerCase();
  const isForeign = (link: string) => !known.includes(bare(link));
  return (text.match(LINK) ?? []).find(isForeign) ?? null;
}

function bare(link: string): string {
  return link
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/[/.,!?:;]+$/, '');
}
