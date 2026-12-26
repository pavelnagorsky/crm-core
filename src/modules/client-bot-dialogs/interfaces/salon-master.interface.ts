export interface SalonMaster {
  ref: string;
  id: string;
  name: string;
  role: string | null;
  about: string | null;
  serviceIds: ReadonlySet<string>;
}
