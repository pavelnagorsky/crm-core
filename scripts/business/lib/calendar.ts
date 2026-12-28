/** Days as `YYYY-MM-DD` and minutes of the day in the zone of the salon. */
const DAY_MS = 86_400_000;

export const addDays = (day: string, count: number): string =>
  new Date(Date.parse(day) + count * DAY_MS).toISOString().slice(0, 10);

export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

/** 1 - Monday, 7 - Sunday. */
export const weekdayOf = (day: string): number => new Date(day).getUTCDay() || 7;

export const monthOf = (day: string): string => day.slice(0, 7);

export function monthEnd(month: string): string {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10);
}

export function addMonths(month: string, count: number): string {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number - 1 + count, 1)).toISOString().slice(0, 7);
}

export const clockText = (minute: number): string =>
  `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

export function minuteOf(clock: string): number {
  const [hours, minutes] = clock.split(':').map(Number);
  return hours * 60 + minutes;
}

export const wallText = (day: string, minute: number): string => `${day}T${clockText(minute)}:00`;

/** Wall time of the salon and moments, by the rules of its zone. */
export class SalonClock {
  private readonly format: Intl.DateTimeFormat;

  constructor(timezone: string) {
    this.format = new Intl.DateTimeFormat('sv-SE', { timeZone: timezone, dateStyle: 'short', timeStyle: 'medium' });
  }

  moment(day: string, minute: number): Date {
    const wall = Date.parse(day) + minute * 60_000;
    const offset = this.wall(new Date(wall)) - wall;
    // The offset near the moment itself, for the days when the clock is moved.
    return new Date(wall - (this.wall(new Date(wall - offset)) - (wall - offset)));
  }

  dayOf(moment: Date): string {
    return this.format.format(moment).slice(0, 10);
  }

  private wall(moment: Date): number {
    return Math.floor(Date.parse(`${this.format.format(moment).replace(' ', 'T')}Z`) / 1000) * 1000;
  }
}
