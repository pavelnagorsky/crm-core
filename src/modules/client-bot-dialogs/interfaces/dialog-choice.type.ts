/** Buttons of the dialogue. */
export type DialogChoice =
  { do: 'say'; text: string } | { do: 'talkPlace'; locationId: string };
