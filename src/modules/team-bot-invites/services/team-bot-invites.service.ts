import { ForbiddenException, Injectable } from '@nestjs/common';
import { ClientInviteMarkKind } from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { mayInvite } from '../../access/utils/may-invite.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { ClientVisitReadService } from '../../bookings/aggregates/services/client-visit-read.service.js';
import { BrandService } from '../../brand/services/brand.service.js';
import { DayBoardService } from '../../calendar/api/services/day-board.service.js';
import { ClientFinderService } from '../../clients/finder/services/client-finder.service.js';
import { ClientPhoneAccessService } from '../../clients/finder/services/client-phone-access.service.js';
import { ClientInviteCandidate } from '../../clients/interfaces/client-invite-candidate.interface.js';
import { ClientInviteReadService } from '../../clients/services/client-invite-read.service.js';
import { ClientsService } from '../../clients/services/clients.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { TelegramChatAccess } from '../../telegram/services/telegram-chat-access.service.js';
import {
  INVITES_SHOWN,
  LAST_VISIT_DAYS,
} from '../constants/team-bot-invites.constants.js';
import { InviteClient } from '../interfaces/invite-client.interface.js';
import { InviteDetails } from '../interfaces/invite-details.interface.js';
import { InviteList } from '../interfaces/invite-list.interface.js';
import { InvitePlace } from '../interfaces/invite-place.interface.js';
import { byInviteOrder, inviteReason } from '../rules/invite-reason.js';
import { freeStaff, staffOf } from '../rules/invite-staff.js';
import { inviteText } from '../texts/invite.text.js';
import { ClientInviteMarks } from './client-invite-marks.service.js';

/** «Кого позвать»: clients whose time has come and whose master is free that day. Nothing is sent to them. */
@Injectable()
export class TeamBotInvites {
  constructor(
    private readonly locations: LocationService,
    private readonly brands: BrandService,
    private readonly people: StaffService,
    private readonly board: DayBoardService,
    private readonly candidates: ClientInviteReadService,
    private readonly visits: ClientVisitReadService,
    private readonly marks: ClientInviteMarks,
    private readonly clients: ClientsService,
    private readonly finder: ClientFinderService,
    private readonly phones: ClientPhoneAccessService,
    private readonly chat: TelegramChatAccess,
  ) {}

  async list(
    locationId: string,
    day: string,
    from: number,
    token: TokenPayloadDto,
    now = new Date(),
  ): Promise<InviteList> {
    const place = await this.place(locationId, day, token, now);
    const { staff } = place;
    const candidates = staff.length ? await this.free(place, now) : [];
    const terms = await this.visits.repeatTerms(
      candidates.map(({ id }) => id),
      await this.brandLocationIds(place),
    );
    const clients = candidates
      .flatMap((client): InviteClient[] => {
        const master = staffOf(client, staff);
        const reason = inviteReason(
          client,
          terms.get(client.id) ?? null,
          place.day,
        );
        return master && reason
          ? [{ id: client.id, name: nameOf(client), staff: master, reason }]
          : [];
      })
      .sort((a, b) => byInviteOrder(a.reason, b.reason));
    return {
      ...place,
      clients: clients.slice(from, from + INVITES_SHOWN),
      total: clients.length,
    };
  }

  /** 404 for a client the business does not have. */
  async details(
    clientId: string,
    locationId: string,
    day: string,
    token: TokenPayloadDto,
    now = new Date(),
  ): Promise<InviteDetails> {
    const place = await this.place(locationId, day, token, now);
    const { location } = place;
    const { brandId } = location;
    const client = await this.clients.findInBrand(brandId, clientId);
    const locations = await this.locations.listByBrand(brandId);
    const [known, terms, mark, isBooked, phone, brandName] = await Promise.all([
      this.candidates.find(clientId),
      this.visits.repeatTerms(
        [clientId],
        locations.map(({ id }) => id),
      ),
      this.marks.find(clientId, now),
      this.visits.hasFutureBooking(
        clientId,
        locations.map(({ id }) => id),
        startOfToday(place),
      ),
      this.finder.phone(clientId, await this.phones.reach(token, brandId)),
      this.brands.findName(brandId),
    ]);
    const staff = known && staffOf(known, place.staff);
    const refusesInvites = !!client.bannedAt || !!client.mailingsOptOutAt;
    const salon = [brandName, locations.length > 1 && location.name]
      .filter(Boolean)
      .join(', ');
    return {
      place,
      id: clientId,
      name: nameOf(client),
      phone,
      lastVisit: known?.lastVisitDay ?? null,
      staff,
      reason:
        known && inviteReason(known, terms.get(clientId) ?? null, place.day),
      isBooked,
      refusesInvites,
      text:
        staff && !refusesInvites && !isBooked
          ? inviteText(client.firstName, salon, place, staff, now)
          : null,
      mark,
    };
  }

  async mark(
    clientId: string,
    locationId: string,
    kind: ClientInviteMarkKind,
    token: TokenPayloadDto,
    now = new Date(),
  ): Promise<void> {
    const { brandId } = await this.allowed(locationId, token, now);
    await this.clients.findInBrand(brandId, clientId);
    await this.marks.put({ clientId, brandId }, kind, token.sub, now);
  }

  async unmark(
    clientId: string,
    locationId: string,
    token: TokenPayloadDto,
    now = new Date(),
  ): Promise<void> {
    const { brandId } = await this.allowed(locationId, token, now);
    await this.clients.findInBrand(brandId, clientId);
    await this.marks.remove(clientId);
  }

  private async allowed(locationId: string, token: TokenPayloadDto, now: Date) {
    const location = await this.locations.findById(locationId);
    if (!mayInvite(token, { locationId, brandId: location.brandId }))
      throw new ForbiddenException();
    await this.chat.assertOpen(token, location.brandId, now);
    return location;
  }

  /** A button of yesterday's message opens today. */
  private async place(
    locationId: string,
    asked: string,
    token: TokenPayloadDto,
    now: Date,
  ): Promise<InvitePlace> {
    const location = await this.allowed(locationId, token, now);
    const today = TimeUtils.zonedDateStr(now, location.timezone);
    const day = asked < today ? today : asked;
    const [board, trainers] = await Promise.all([
      this.board.read(locationId, day, undefined, now),
      this.people.groupOnlyStaffIds(locationId),
    ]);
    return { location, today, day, staff: freeStaff(board, trainers) };
  }

  /** Clients of the free masters without a booking ahead and without a mark. */
  private async free(
    place: InvitePlace,
    now: Date,
  ): Promise<ClientInviteCandidate[]> {
    const { location, staff, day } = place;
    const [candidates, hidden, booked] = await Promise.all([
      this.candidates.candidates(
        { locationId: location.id, brandId: location.brandId },
        staff.map(({ id }) => id),
        TimeUtils.addDaysStr(day, -LAST_VISIT_DAYS),
      ),
      this.marks.hiddenClients(location.brandId, now),
      this.visits.clientsWithFutureBooking(
        await this.brandLocationIds(place),
        startOfToday(place),
      ),
    ]);
    return candidates.filter(({ id }) => !hidden.has(id) && !booked.has(id));
  }

  private async brandLocationIds({ location }: InvitePlace): Promise<string[]> {
    const locations = await this.locations.listByBrand(location.brandId);
    return locations.map(({ id }) => id);
  }
}

/** A visit of today that is not finished yet counts as a booking: the client may be in the chair. */
const startOfToday = ({ location, today }: InvitePlace) =>
  TimeUtils.zonedDateStart(today, location.timezone);

const nameOf = ({
  firstName,
  lastName,
}: Pick<ClientInviteCandidate, 'firstName' | 'lastName'>) =>
  `${firstName} ${lastName}`.trim() || 'Без имени';
