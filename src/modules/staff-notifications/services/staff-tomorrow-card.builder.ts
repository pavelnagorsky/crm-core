import { Injectable, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TelegramCard } from '@prisma/client';
import { IFrontendConfig } from '../../../config/interfaces/frontend-config.interface.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { DayBoardService } from '../../calendar/api/services/day-board.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { TelegramCardKind } from '../../telegram/enums/telegram-card-kind.enum.js';
import { TelegramCardBuilder } from '../../telegram/interfaces/telegram-card-builder.interface.js';
import { TelegramScreen } from '../../telegram/interfaces/telegram-screen.type.js';
import { TelegramCardsService } from '../../telegram/services/telegram-cards.service.js';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';
import { StaffTomorrowCardPayload } from '../interfaces/staff-tomorrow-card-payload.interface.js';
import {
  staffNotificationPath,
  staffNotificationUrl,
} from '../rules/staff-notification-path.rules.js';
import { answersOwnRequests } from '../rules/staff-principal.rules.js';
import { StaffCardAssistant } from './staff-card-assistant.service.js';
import { StaffDailyCardAccess } from './staff-daily-card-access.service.js';
import { StaffNotificationPlaceService } from './staff-notification-place.service.js';

type TomorrowScreen = Extract<TelegramScreen, { kind: 'tomorrow' }>;
type Shift = TomorrowScreen['data']['shifts'][number];

/** «Расписание на завтра»: the person's own column of the day board in every location where they work that day. */
@Injectable()
export class StaffTomorrowCardBuilder
  implements TelegramCardBuilder, OnModuleInit
{
  private readonly frontendDomain: string;

  constructor(
    private readonly cards: TelegramCardsService,
    private readonly daily: StaffDailyCardAccess,
    private readonly assistant: StaffCardAssistant,
    private readonly locations: LocationService,
    private readonly staff: StaffService,
    private readonly board: DayBoardService,
    private readonly places: StaffNotificationPlaceService,
    config: ConfigService,
  ) {
    this.frontendDomain = config.get<IFrontendConfig>('frontend')!.domain;
  }

  onModuleInit(): void {
    this.cards.registerBuilder(TelegramCardKind.TOMORROW, this);
  }

  async build(
    { brandId, payload }: TelegramCard,
    userId: string,
    now: Date,
  ): Promise<TomorrowScreen | null> {
    const { day, timezone } = payload as unknown as StaffTomorrowCardPayload;
    const [principal, locations, profiles] = await Promise.all([
      this.daily.principal(userId),
      this.locations.listByBrand(brandId),
      this.staff.accessProfilesForUser(userId),
    ]);
    if (!principal) return null;
    const found = await Promise.all(
      profiles.map(async ({ id: staffId, locationId }) => {
        const location = locations.find(
          (item) => item.id === locationId && item.timezone === timezone,
        );
        return location
          ? this.shift(principal, staffId, location, day, now)
          : null;
      }),
    );
    const shifts = found
      .filter((shift) => shift !== null)
      .sort((a, b) => a.hours.from.localeCompare(b.hours.from));
    if (!shifts.length) return null;
    const path = staffNotificationPath(
      {
        type: StaffNotificationLinkType.CALENDAR_DAY,
        locationId: shifts[0].location.id,
        day,
      },
      brandId,
    );
    return {
      kind: 'tomorrow',
      data: {
        day,
        brand: await this.places.brandName(brandId, principal),
        shifts,
        canInvite: await this.assistant.invites(
          principal,
          { brandId, locationId: shifts[0].location.id },
          now,
        ),
        calendarUrl: staffNotificationUrl(path, null, this.frontendDomain),
      },
    };
  }

  /** Null: no shift that day, or the message about this location is off. */
  private async shift(
    principal: TokenPayloadDto,
    staffId: string,
    { id, name }: { id: string; name: string },
    day: string,
    now: Date,
  ): Promise<Shift | null> {
    const [wanted] = await this.daily.wanting(
      [principal.sub],
      id,
      'tomorrowSchedule',
    );
    if (!wanted) return null;
    const { staff } = await this.board.read(id, day, staffId, now);
    const [column] = staff;
    const answers = answersOwnRequests(principal, id);
    return column?.shift
      ? {
          location: { id, name },
          hours: column.shift,
          // Asked only of who may answer.
          bookings: column.bookings.map((booking) => ({
            ...booking,
            waiting: booking.waiting && answers,
          })),
        }
      : null;
  }
}
