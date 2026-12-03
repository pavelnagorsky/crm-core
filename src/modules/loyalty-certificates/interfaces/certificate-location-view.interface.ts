/** A location a certificate is valid at, with what the blank prints. */
export interface CertificateLocationView {
  id: string;
  name: string;
  city: string | null;
  addressLine: string | null;
  phone: string | null;
}
