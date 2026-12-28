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
  /** Of the registrations in the analytics only. */
  signUpOrigin?: string;
  signUpMethodKey?: string;
  exceptIds?: string[];
  /** Leaves out people whose every business is one of these: the owner and the team of a test business. */
  exceptOnlyInBrands?: string[];
}
