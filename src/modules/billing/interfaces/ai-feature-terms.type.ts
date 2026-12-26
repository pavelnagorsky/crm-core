import { AiPaidFeatureTerms } from './ai-paid-feature-terms.interface.js';
import { AiPlanFeatureTerms } from './ai-plan-feature-terms.interface.js';

export type AiFeatureTerms = AiPlanFeatureTerms | AiPaidFeatureTerms;
