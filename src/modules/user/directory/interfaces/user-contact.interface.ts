export interface UserContact {
  id: string;
  /** First and last name, or null when the person gave none. */
  name: string | null;
  email: string | null;
  phone: string | null;
  lastSeenAt: Date | null;
  emailVerifiedAt: Date | null;
  createdAt: Date;
}
