import { PickType } from '@nestjs/swagger';
import { ManualCreateBookingDto } from './manual-create-booking.dto.js';

/** «На все следующие занятия»: the client and the seats, as in a booking by staff. */
export class EnrollInSeriesDto extends PickType(ManualCreateBookingDto, [
  'clientId',
  'firstName',
  'lastName',
  'phone',
  'email',
  'partySize',
  'allowOverbook',
  'notifyClient',
] as const) {
  /** PickType builds a new class, so the staff rule is restated: a stored client needs no contacts. */
  static requiresClientContacts(dto: EnrollInSeriesDto): boolean {
    return !dto.clientId;
  }
}
