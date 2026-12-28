/** A piece of a line in one look. Never markup: the words of a person stay words. */
export interface TextSpan {
  text: string;
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  url?: string;
}
