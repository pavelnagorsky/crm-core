/** Whether a person may ask the AI in a business, and what is left. */
export interface AiAllowance {
  on: boolean;
  /** Null: the AI is off, or an administrator of Klendo asks and nothing is counted. */
  allowance: { used: number; limit: number; renewsOn: string | null } | null;
}
