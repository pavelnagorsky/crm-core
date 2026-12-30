/** One signed-in browser. */
export interface AccountSession {
  id: string;
  userAgent: string | null;
  /** The last sign-in or refresh of the access token there. */
  lastActiveAt: Date;
  current: boolean;
}
