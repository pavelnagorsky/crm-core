import { AiFeature } from '@prisma/client';

export interface AiPersonUsage {
  userId: string;
  name: string;
  requests: number;
}

/** What the owners see about a feature of the AI in their business. */
export interface AiUsage {
  feature: AiFeature;
  /** Of the current period; null: the AI is off. */
  requests: {
    used: number;
    limit: number;
    /** The limit is set for this brand, not by its plan. */
    isOwnLimit: boolean;
    renewsOn: string | null;
  } | null;
  /** Who used the requests of the period, the most active first. */
  people: AiPersonUsage[];
}
