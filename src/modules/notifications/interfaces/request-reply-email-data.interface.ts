/** An answer of the administrator as its email shows it. */
export interface RequestReplyEmailData {
  /** The whole letter as the administrator wrote it. */
  text: string;
  /** What the person wrote to us. */
  message: string | null;
}
