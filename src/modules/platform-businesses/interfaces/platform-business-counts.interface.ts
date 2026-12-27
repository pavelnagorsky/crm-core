import { PlatformBusinessStage } from '@prisma/client';

export interface PlatformBusinessCounts {
  all: number;
  byStage: Record<PlatformBusinessStage, number>;
  /** Cities of the filter, by name. */
  cities: string[];
}
