/** Month bounds of the setup hints in the brand zone: instants, `to` exclusive. */
export interface BonusPreviewPeriods {
  /** The last full months the average check is taken over. */
  checkFrom: Date;
  /** Start of the current month: the end of both periods. */
  to: Date;
  /** Start of the last full month. */
  lastMonthFrom: Date;
  /** `YYYY-MM` of the last full month. */
  lastMonth: string;
}
