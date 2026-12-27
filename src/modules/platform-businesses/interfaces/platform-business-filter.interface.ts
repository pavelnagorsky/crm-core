import { BusinessType, PlatformBusinessStage } from '@prisma/client';
import { PlatformSubscriptionMark } from '../enums/platform-subscription-mark.enum.js';

export interface PlatformBusinessFilter {
  search?: string;
  stage?: PlatformBusinessStage;
  businessType?: BusinessType[];
  city?: string[];
  subscription?: PlatformSubscriptionMark[];
  noPhone?: boolean;
  includeTest?: boolean;
  includeDeleted?: boolean;
  createdFrom?: string;
  createdTo?: string;
}
