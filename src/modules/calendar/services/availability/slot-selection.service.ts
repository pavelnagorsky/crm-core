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
import { normalizeStaffAssignments } from '../../rules/normalize-staff-assignments.js';
import { modeStages } from '../../rules/stage-layout.js';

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
        { serviceId: START_ONLY_ITEM, stage: 0, durationMinutes: stepMinutes },
      ],
      candidatesByService: new Map([[START_ONLY_ITEM, candidates]]),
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
      const stages = modeStages(
        services.length,
        bundle.executionMode === BookingExecutionMode.PARALLEL,
      );
      const candidatesByService = await this.candidatesByService(
        locationId,
        services.map((service) => service.id),
        normalizeStaffAssignments(
          services.map((service) => service.id),
          stages,
          dto.staffId,
          dto.staffAssignments,
        ),
        manual,
      );
      return {
        candidateStaff: this.uniqueCandidates(candidatesByService),
        slotItems: services.map((service, index) => ({
          serviceId: service.id,
          stage: stages[index],
          durationMinutes: service.durationMinutes + service.bufferMinutes,
        })),
        candidatesByService,
      };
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
    const candidatesByService = await this.candidatesByService(
      locationId,
      serviceIds,
      normalizeStaffAssignments(
        serviceIds,
        modeStages(serviceIds.length, false),
        dto.staffId,
        dto.staffAssignments,
      ),
      manual,
    );
    return {
      candidateStaff: this.uniqueCandidates(candidatesByService),
      slotItems: ordered.map((service, index) => ({
        serviceId: service.id,
        stage: index,
        durationMinutes: service.durationMinutes + service.bufferMinutes,
      })),
      candidatesByService,
    };
  }

  private async candidatesByService(
    locationId: string,
    serviceIds: string[],
    requested: ReadonlyMap<string, string>,
    manual: boolean,
  ): Promise<Map<string, CalendarSlotCandidate[]>> {
    // The public booking offers only masters shown in online booking; the cabinet offers all.
    const directory = manual
      ? await this.staff.listActiveWithServices(locationId)
      : await this.staff.listOnlineWithServices(locationId);
    return new Map(
      [...new Set(serviceIds)].map((serviceId) => {
        const staffId = requested.get(serviceId);
        const candidates = directory
          .filter(
            (member) =>
              (!staffId || member.id === staffId) &&
              member.staffServices.some(
                (entry) => entry.serviceId === serviceId,
              ),
          )
          .map((member) => ({ id: member.id }));
        if (staffId && candidates.length === 0) {
          throw new AppException(
            ErrorCode.BOOKING_STAFF_NOT_FOUND,
            HttpStatus.NOT_FOUND,
          );
        }
        return [serviceId, candidates];
      }),
    );
  }

  private uniqueCandidates(
    candidatesByService: Map<string, CalendarSlotCandidate[]>,
  ): CalendarSlotCandidate[] {
    const byId = new Map<string, CalendarSlotCandidate>();
    for (const candidates of candidatesByService.values()) {
      for (const candidate of candidates) byId.set(candidate.id, candidate);
    }
    return [...byId.values()];
  }
}
