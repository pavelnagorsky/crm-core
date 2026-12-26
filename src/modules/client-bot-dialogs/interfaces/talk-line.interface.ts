/** A line of the talk as the model reads it. */
export interface TalkLine {
  who: 'client' | 'bot' | 'admin';
  text: string;
  buttons?: string[];
}
