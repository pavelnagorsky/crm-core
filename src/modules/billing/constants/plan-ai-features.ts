import { AiFeature } from '@prisma/client';
import { PlanAiFeature } from '../interfaces/plan-ai-feature.type.js';

/** Features of the AI that come with the plan, as an enum of a route. */
export const PLAN_AI_FEATURES = {
  [AiFeature.TEAM_ASSISTANT]: AiFeature.TEAM_ASSISTANT,
} as const satisfies { [K in PlanAiFeature]: K };
