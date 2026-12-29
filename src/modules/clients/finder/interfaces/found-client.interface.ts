export interface FoundClient {
  id: string;
  firstName: string;
  lastName: string;
  /** The full number, or only «···-45-67» when the person may not see it. */
  phone: string;
  phoneVisible: boolean;
  visitsCount: number;
  lastVisitAt: Date | null;
}
