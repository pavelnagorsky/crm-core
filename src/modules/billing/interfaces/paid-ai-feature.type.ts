import { AI_FEATURES } from '../constants/ai-features.js';

/** A feature of the AI that is paid apart from the plan. */
export type PaidAiFeature = {
  [
    K in keyof typeof AI_FEATURES
  ]: (typeof AI_FEATURES)[K]['kind'] extends 'paid' ? K : never;
}[keyof typeof AI_FEATURES];
