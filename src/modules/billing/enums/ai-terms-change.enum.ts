/** What happened to the terms of the AI: `change` in the payload of AI_TERMS_CHANGED. */
export enum AiTermsChange {
  /** The dialogues of the trial ran out: paid months start at once. */
  TRIAL_SPENT = 'TRIAL_SPENT',
  DAYS_GIVEN = 'DAYS_GIVEN',
  DIALOGS_GIVEN = 'DIALOGS_GIVEN',
  OWN_TERMS = 'OWN_TERMS',
}
