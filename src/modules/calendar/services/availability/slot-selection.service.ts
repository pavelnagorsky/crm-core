import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { BookingExecutionMode } from '@prisma/client';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { LocationService } from '../../../location/services/location.service.js';
import { ServiceCatalogFacade } from '../../../services/catalog/service-catalog.facade.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { AvailableSlotsRequestDto } from '../../dto/available-slots-request.dto.js';
import { CalendarSlotCandidate } from '../../interfaces/calendar-slot-candidate.interface.js';
import { CalendarSlotSelection } from '../../interfaces/calendar-slot-selection.interface.js';
import { PlannedLine } from '../../interfaces/planned-line.interface.js';
import { chosenDurations } from '../../../services/rules/booking-line.rules.js';
import { ServiceDuration } from '../../../services/interfaces/service-duration.interface.js';
import { planLines } from '../../rules/booking-lines.js';
import { lineStaffRequest } from '../../rules/line-staff-request.js';
import { LineDurationChannel } from '../../../services/enums/line-duration-channel.enum.js';

/** Item key of a request without services (free starts only). */
const START_ONLY_ITEM = 'start';

/**
 * What a slot request asks for: the visit items in order with their lengths, and who may take
 * each of them (the requested staff member, or every active member who performs the service).
 */
@Injectable()
export class SlotSelectionService {
  constructor(
    private readonly staff: StaffService,
    private readonly locationService: LocationService,
    private readonly serviceCatalog: ServiceCatalogFacade,
  ) {}

  /**
   * The location's booking settings and the selection. `manual`: a request without services
   * asks for free starts, see `resolveStartSelection`. The public list always needs a service.
   */
  async resolve(
    locationId: string,
    dto: AvailableSlotsRequestDto,
    manual = false,
  ) {
    const startOnly =
      manual && !dto.bundleId && !dto.serviceId && !dto.serviceIds?.length;
    const [business, selection] = await Promise.all([
      this.locationService.getBookingSettings(locationId),
      startOnly ? null : this.resolveSlotSelection(locationId, dto, manual),
    ]);

    if (!business) throw new NotFoundException('Location not found');
    return {
      business,
      ...(selection ??
        (await this.resolveStartSelection(
          locationId,
          dto,
          business.slotIntervalMinutes,
        ))),
    };
  }

  /**
   * No service chosen yet: starts where the requested staff member, or anyone who performs
   * services, is free for one booking step. The visit length is not known, so this is only
   * a free start, not a fitting visit.
   */
  private async resolveStartSelection(
    locationId: string,
    dto: AvailableSlotsRequestDto,
    stepMinutes: number,
  ): Promise<CalendarSlotSelection> {
    if (dto.staffAssignments?.length) {
      throw new AppException(
        ErrorCode.BOOKING_STAFF_ASSIGNMENT_INVALID,
        HttpStatus.BAD_REQUEST,
      );
    }
    const directory = await this.staff.listActiveWithServices(locationId);
    const candidates = directory
      .filter((member) =>
        dto.staffId
          ? member.id === dto.staffId
          : member.staffServices.length > 0,
      )
      .map((member) => ({ id: member.id }));
    if (dto.staffId && candidates.length === 0) {
      throw new AppException(
        ErrorCode.BOOKING_STAFF_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    }
    return {
      candidateStaff: candidates,
      slotItems: [
        {
          serviceId: START_ONLY_ITEM,
          stage: 0,
          serviceMinutes: stepMinutes,
          bufferMinutes: 0,
          people: 1,
        },
      ],
      candidatesByLine: [candidates],
    };
  }

  private async resolveSlotSelection(
    locationId: string,
    dto: AvailableSlotsRequestDto,
    manual: boolean,
  ): Promise<CalendarSlotSelection> {
    if (dto.bundleId && (dto.serviceIds?.length || dto.serviceId)) {
      throw new AppException(
        ErrorCode.BOOKING_SELECTION_CONFLICT,
        HttpStatus.BAD_REQUEST,
      );
    }
    if (dto.bundleId) {
      const bundle = await this.serviceCatalog.resolveBundleForAvailability(
        locationId,
        dto.bundleId,
      );
      const services = bundle.items.map((item) => item.service);
      const lines = planLines({
        services,
        bundle: {
          people: bundle.people,
          together: bundle.executionMode === BookingExecutionMode.PARALLEL,
        },
        partySize: dto.partySize,
        cabinet: manual,
      });
      return this.selection(locationId, dto, manual, services, lines);
    }

    const serviceIds = dto.serviceIds?.length
      ? dto.serviceIds
      : dto.serviceId
        ? [dto.serviceId]
        : [];
    if (serviceIds.length === 0)
      throw new NotFoundException('Service not found');
    const ordered = await this.serviceCatalog.resolveServicesForAvailability(
      locationId,
      serviceIds,
    );
    const lines = planLines({
      services: ordered,
      bundle: null,
      partySize: dto.partySize,
      cabinet: manual,
    });
    return this.selection(locationId, dto, manual, ordered, lines);
  }

  /**
   * The lines with their lengths and who may take each of them. An hourly service takes the
   * length `durations` chose for it (docs/resources-rental-tech.md, 8.6).
   */
  private async selection(
    locationId: string,
    dto: AvailableSlotsRequestDto,
    manual: boolean,
    services: readonly (ServiceDuration & {
      id: string;
      bufferMinutes: number;
    })[],
    lines: readonly PlannedLine[],
  ): Promise<CalendarSlotSelection> {
    const chosen = chosenDurations(
      new Map(services.map((service) => [service.id, service])),
      dto.durations?.map((entry) => ({
        key: entry.serviceId,
        minutes: entry.minutes,
      })),
      manual ? LineDurationChannel.CABINET : LineDurationChannel.ONLINE,
    );
    const staffLines = lines.map((line) => ({
      serviceId: services[line.service].id,
      stage: line.stage,
      clientShare: line.clientShare,
    }));
    const requested = lineStaffRequest(
      staffLines,
      dto.staffId,
      dto.staffAssignments,
      [],
      !manual,
    );
    // The public booking offers only masters shown in online booking; the cabinet offers all.
    const directory = manual
      ? await this.staff.listActiveWithServices(locationId)
      : await this.staff.listOnlineWithServices(locationId);
    const candidatesByLine = staffLines.map((line, index) => {
      const staffId = requested[index];
      const candidates = directory
        .filter(
          (member) =>
            (!staffId || member.id === staffId) &&
            member.staffServices.some(
              (entry) => entry.serviceId === line.serviceId,
            ),
        )
        .map((member) => ({ id: member.id }));
      if (staffId && candidates.length === 0)
        throw new AppException(
          ErrorCode.BOOKING_STAFF_NOT_FOUND,
          HttpStatus.NOT_FOUND,
        );
      return candidates;
    });
    return {
      candidateStaff: this.uniqueCandidates(candidatesByLine),
      slotItems: lines.map((line) => {
        const service = services[line.service];
        return {
          serviceId: service.id,
          stage: line.stage,
          serviceMinutes: chosen.get(service.id) ?? service.durationMinutes,
          bufferMinutes: service.bufferMinutes,
          people: line.people,
        };
      }),
      candidatesByLine,
    };
  }

  private uniqueCandidates(
    candidatesByLine: readonly CalendarSlotCandidate[][],
  ): CalendarSlotCandidate[] {
    const byId = new Map<string, CalendarSlotCandidate>();
    for (const candidates of candidatesByLine) {
      for (const candidate of candidates) byId.set(candidate.id, candidate);
    }
    return [...byId.values()];
  }
}
