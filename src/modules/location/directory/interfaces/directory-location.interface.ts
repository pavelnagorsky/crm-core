import { BookingVisibility, BusinessType } from '@prisma/client';

export interface DirectoryLocation {
  id: string;
  brandId: string;
  name: string;
  businessType: BusinessType | null;
  city: string | null;
  addressLine: string | null;
  countryCode: string;
  currency: string;
  timezone: string;
  phone: string | null;
  bookingVisibility: BookingVisibility;
  createdAt: Date;
}
