import { OccupancyCalculationResult } from './occupancy-calculation-result.interface.js';

export interface OccupancyRangeResult {
  result: OccupancyCalculationResult;
  timezone: string;
  slotIntervalMinutes: number;
}
