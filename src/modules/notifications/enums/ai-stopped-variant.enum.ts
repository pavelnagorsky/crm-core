/** Whose requests to the AI ran out, in the email to the owners. */
export enum AiStoppedVariant {
  /** Of a business that has not paid yet: one allowance, more with the plan. */
  TRIAL = 'TRIAL',
  /** Of a month: new ones come with the next month. */
  REQUESTS = 'REQUESTS',
  /** The AI for clients: dialogues of the trial. */
  CLIENT_TRIAL = 'CLIENT_TRIAL',
  /** The AI for clients: dialogues of a paid month. */
  CLIENT_PACK = 'CLIENT_PACK',
}
