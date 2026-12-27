export interface BrandDirectoryEntry {
  id: string;
  name: string;
  legalName: string | null;
  taxId: string | null;
  createdAt: Date;
  deletedAt: Date | null;
}
