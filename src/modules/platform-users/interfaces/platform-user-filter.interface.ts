import { SignUpMethod, TrafficSource } from '@prisma/client';
import { PlatformUserSegment } from '../enums/platform-user-segment.enum.js';

export interface PlatformUserFilter {
  search?: string;
  segment?: PlatformUserSegment;
  signUpMethod?: SignUpMethod[];
  signUpSource?: TrafficSource[];
  emailConfirmed?: boolean;
  invited?: boolean;
  admins?: boolean;
  /** ISO instants, both included. */
  createdFrom?: string;
  createdTo?: string;
}
