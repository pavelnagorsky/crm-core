import { PlatformBusinessStage } from '@prisma/client';

export interface StageHistory {
  stage: PlatformBusinessStage;
  /** The first day of the current run of the stage; null when the business never launched. */
  sinceDay: string | null;
  everWorked: boolean;
}
