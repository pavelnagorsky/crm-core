/** What a brand may use of a feature of the AI now. */
export type AiAccess =
  | {
      on: true;
      /** Requests in the period. */
      limit: number;
      /** 2026-12 in the time zone of the subscription, or «trial»: one allowance until the first payment. */
      period: string;
      /** First day of the next period, YYYY-MM-DD; null: a trial is not renewed. */
      renewsOn: string | null;
    }
  | { on: false };
