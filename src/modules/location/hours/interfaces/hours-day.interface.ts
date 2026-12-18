/** Open hours of one weekday, in minutes from local midnight: 0 <= openMinute < closeMinute <= 1440. */
export interface HoursDay {
  /** 1 - Monday, 7 - Sunday (ISO). */
  weekday: number;
  openMinute: number;
  closeMinute: number;
}
