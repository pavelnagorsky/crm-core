/** The AI of Klendo; it works only with a key and a model. */
export interface IAiConfig {
  /** Of an API in the format of OpenAI Chat Completions, without «/chat/completions». */
  baseUrl: string;
  apiKey?: string;
  model?: string;
}
