import { AI_FEATURES } from '../constants/ai-features.js';

/** A feature of the AI that comes with the plan. */
export type PlanAiFeature = {
  [K in keyof typeof AI_FEATURES]: (typeof AI_FEATURES)[K]['kind'] extends 'plan'
    ? K
    : never;
}[keyof typeof AI_FEATURES];
