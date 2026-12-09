export interface StaffCreatedPayload {
  name: string;
  /** Shown after the name in the history: «Анна, колорист». */
  roleTitle?: string | null;
}
