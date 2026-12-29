/** Who the documents are made out to. */
export interface Payer {
  name: string;
  legalName: string | null;
  taxId: string | null;
  legalAddress: string | null;
}
