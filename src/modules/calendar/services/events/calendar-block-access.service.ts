import { ForbiddenException, Injectable } from '@nestjs/common';
import { CalendarEvent } from '@prisma/client';
import { Claim } from '../../../access/enums/claim.enum.js';
import { Write } from '../../../access/utils/permission.js';
import { TokenPayloadDto } from '../../../auth/dto/token-payload.dto.js';
import { StaffAccessService } from '../../../staff/services/staff-access.service.js';
import { CalendarEventService } from './calendar-event.service.js';

/**
 * Who may close and open time. `calendar.blocks`: anything in the location. `calendar.blocks.own` only: a block on the
 * caller's own staff profile, and of the existing ones only those they made themselves.
 */
@Injectable()
export class CalendarBlockAccessService {
  constructor(
    private readonly staffAccess: StaffAccessService,
    private readonly events: CalendarEventService,
  ) {}

  /** `staffIds` as the block would be created: none is the whole location. */
  async mayCreate(
    token: TokenPayloadDto,
    locationId: string,
    staffIds: readonly string[] | undefined,
  ): Promise<boolean> {
    const own = await this.ownStaffId(token, locationId);
    return !own || (staffIds?.length === 1 && staffIds[0] === own);
  }

  async assertCreate(
    token: TokenPayloadDto,
    locationId: string,
    staffIds: readonly string[] | undefined,
  ): Promise<void> {
    if (!(await this.mayCreate(token, locationId, staffIds))) deny();
  }

  /** `movedTo`: whom an edit puts the block on; null is the whole location, undefined leaves it. */
  async mayChange(
    token: TokenPayloadDto,
    locationId: string,
    block: Pick<CalendarEvent, 'staffId' | 'createdByUserId'>,
    movedTo?: string | null,
  ): Promise<boolean> {
    const own = await this.ownStaffId(token, locationId);
    return (
      !own ||
      (block.staffId === own &&
        block.createdByUserId === token.sub &&
        (movedTo === undefined || movedTo === own))
    );
  }

  async assertChange(
    token: TokenPayloadDto,
    locationId: string,
    eventId: string,
    movedTo?: string | null,
  ): Promise<void> {
    // With calendar.blocks the block need not be read here.
    if (!(await this.ownStaffId(token, locationId))) return;
    const block = await this.events.findInLocation(locationId, eventId);
    if (!(await this.mayChange(token, locationId, block, movedTo))) deny();
  }

  /** The caller's staff profile when they have the own right only; undefined with `calendar.blocks`; 403 without both. */
  private ownStaffId(
    token: TokenPayloadDto,
    locationId: string,
  ): Promise<string | undefined> {
    return this.staffAccess.resolveStaffId(
      token,
      locationId,
      Write(Claim.CALENDAR_BLOCKS),
      Write(Claim.CALENDAR_BLOCKS_OWN),
    );
  }
}

function deny(): never {
  throw new ForbiddenException('Access denied');
}
