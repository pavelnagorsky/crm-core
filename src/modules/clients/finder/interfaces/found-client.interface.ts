import { ShownPhone } from './shown-phone.interface.js';

export interface FoundClient {
  id: string;
  firstName: string;
  lastName: string;
  phone: ShownPhone;
  visitsCount: number;
  lastVisitAt: Date | null;
}
