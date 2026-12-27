import { LaunchStepsDto } from '../../location-setup/dto/launch-steps.dto.js';
import { FeatureUse } from '../../platform-activity/interfaces/feature-use.interface.js';
import { PlatformBusinessRow } from './platform-business-row.interface.js';

export interface PlatformBusinessCard {
  row: PlatformBusinessRow;
  /** Used in the last 30 days. */
  features: FeatureUse[];
  /** New bookings of the 30 days before the last 30. */
  previousBookings30: number;
  /** By location id. */
  steps: Map<string, LaunchStepsDto>;
}
