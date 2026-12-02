import { Injectable } from '@nestjs/common';
import { LocationService } from '../../location/services/location.service.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { SmsLengthContext } from '../interfaces/sms-length-context.interface.js';
import { SmsLocationProfile } from '../interfaces/sms-location-profile.interface.js';
import { smsAddress } from '../rules/sms-text.rules.js';
import { BookingShortLinkService } from './booking-short-link.service.js';

/** Location values SMS texts are rendered and measured with; read through the cached profiles. */
@Injectable()
export class SmsLocationService {
  constructor(
    private readonly locations: LocationService,
    private readonly staff: StaffService,
    private readonly shortLinks: BookingShortLinkService,
  ) {}

  async profile(locationId: string): Promise<SmsLocationProfile> {
    const location = await this.locations.findPublicProfile(locationId);
    return {
      timezone: location.timezone,
      salon: location.brand.name,
      address: smsAddress(location.city, location.addressLine),
      locationPhone: location.phone ?? '',
    };
  }

  /** «Собирать отзывы» of the location: off means no review requests at all. */
  async reviewsEnabled(locationId: string): Promise<boolean> {
    return (await this.locations.getBookingSettings(locationId)).reviewsEnabled;
  }

  async lengthContext(locationId: string): Promise<SmsLengthContext> {
    const [profile, staff] = await Promise.all([
      this.profile(locationId),
      this.staff.listActiveWithServices(locationId),
    ]);
    const longestStaff = staff
      .map((member) => member.name.trim())
      .reduce((longest, name) => (name.length > longest.length ? name : longest), '');
    return {
      salon: profile.salon,
      address: profile.address || null,
      locationPhone: profile.locationPhone || null,
      longestStaff,
      link: this.shortLinks.sample(),
    };
  }
}
