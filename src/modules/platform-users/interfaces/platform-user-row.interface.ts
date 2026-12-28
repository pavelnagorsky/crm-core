import { SignUpMethod, TrafficSource, UserRole } from '@prisma/client';
import { PlatformUserSegment } from '../enums/platform-user-segment.enum.js';

export interface PlatformUserRow {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  role: UserRole;
  emailVerifiedAt: Date | null;
  phoneVerifiedAt: Date | null;
  signUpMethod: SignUpMethod | null;
  signUpSource: TrafficSource | null;
  signUpSourceDetail: string | null;
  signUpCampaign: string | null;
  lastSeenAt: Date | null;
  createdAt: Date;
  segment: PlatformUserSegment;
  invited: boolean;
}
