export interface SmsSender {
  name: string;
  /** False: waits for registration, messages cannot go out from it. */
  ready: boolean;
}
