import { LocationHours } from '../../location/hours/interfaces/location-hours.interface.js';

/** When a location works, enough to count working time. */
export interface WorkSchedule {
  hours: LocationHours;
  timezone: string;
}
