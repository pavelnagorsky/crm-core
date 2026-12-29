/** What the step about the client waits for. */
export enum ClientAnswer {
  /** A name, a number or its last four digits. */
  ANY = 'ANY',
  /** The name of a new client. */
  NAME = 'NAME',
  /** The number of a new client. */
  PHONE = 'PHONE',
}
