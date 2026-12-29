/** What has come of «Опаздываю». */
export enum LateTold {
  /** The salon knows; the same minutes again are told already. */
  TOLD = 'TOLD',
  /** The client has changed the minutes too many times. */
  TOO_OFTEN = 'TOO_OFTEN',
  /** The visit was moved or closed at the same moment. */
  NOT_EXPECTED = 'NOT_EXPECTED',
}
