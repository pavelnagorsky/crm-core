/** How far ahead of the visit it was booked, in calendar days of the location. */
export enum LeadTimeBucket {
  SAME_DAY = 'SAME_DAY',
  D1_2 = 'D1_2',
  D3_7 = 'D3_7',
  OVER_7 = 'OVER_7',
}
