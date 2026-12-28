import { Injectable } from '@nestjs/common';
import { BookingStaff } from '../../staff/interfaces/booking-staff.interface.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { BotPlace } from '../interfaces/bot-place.interface.js';
import { isKindShown } from '../../booking-channels/rules/performers-shown.js';

/** People and resources the bot may name: online ones the booking page of the location shows. */
@Injectable()
export class BotPerformers {
  constructor(private readonly staff: StaffService) {}

  async shown(place: BotPlace): Promise<BookingStaff[]> {
    const online = await this.staff.listOnlineWithServices(place.id);
    return online.filter(({ kind }) => isKindShown(place, kind));
  }

  /** Null: a guest may not ask for them, or they are gone. */
  async find(place: BotPlace, staffId: string): Promise<BookingStaff | null> {
    return (await this.shown(place)).find(({ id }) => id === staffId) ?? null;
  }
}
