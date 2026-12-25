/** Whose requests to the AI ran out, in the email to the owners. */
export enum AiStoppedVariant {
  /** Of a business that has not paid yet: one allowance, more with the plan. */
  TRIAL = 'TRIAL',
  /** Of a month: new ones come with the next month. */
  REQUESTS = 'REQUESTS',
}
