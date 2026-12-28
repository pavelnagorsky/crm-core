import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { runAt } from '../../../shared/time/action-clock.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { BookingTrafficService } from '../../booking-traffic/services/booking-traffic.service.js';
import { ClientsService } from '../../clients/services/clients.service.js';
import { HistoryClientsDto } from '../dto/history-clients.dto.js';
import { HistoryPageStatsDto } from '../dto/history-page-stats.dto.js';
import { HistoryActorService } from './history-actor.service.js';
import { HistoryImportsService } from './history-imports.service.js';

/** What a history has besides operations: clients from before it and the visits of the booking page. */
@Injectable()
export class HistoryBackfillService {
  constructor(
    private readonly imports: HistoryImportsService,
    private readonly actors: HistoryActorService,
    private readonly clients: ClientsService,
    private readonly traffic: BookingTrafficService,
  ) {}

  /** Clients the salon had before the CRM, as an import from a file; a known phone is passed over. */
  async addClients(brandId: string, dto: HistoryClientsDto): Promise<number> {
    await this.imports.holdOpen(brandId, dto.runId);
    const now = new Date();
    if (dto.clients.some((client) => new Date(client.at) > now))
      throw new AppException(ErrorCode.HISTORY_DATE_INVALID);
    const actor = await this.actors.ownerOf(brandId);
    let created = 0;
    for (const { at, ...client } of dto.clients)
      created += await runAt(new Date(at), () =>
        this.clients.insertImported(
          brandId,
          [
            {
              firstName: client.firstName,
              lastName: client.lastName,
              phone: client.phone,
              email: null,
              birthDate: client.birthDate ?? null,
              gender: client.gender ?? null,
              notes: client.notes ?? null,
              servicesDiscountPercent: null,
              productsDiscountPercent: null,
            },
          ],
          actor,
        ),
      );
    return created;
  }

  async setPageStats(brandId: string, dto: HistoryPageStatsDto): Promise<void> {
    await this.imports.holdOpen(brandId, dto.runId);
    const locationIds = await this.actors.locationIdsOf(brandId);
    if (dto.stats.some((row) => !locationIds.has(row.locationId)))
      throw new AppException(
        ErrorCode.BOOKING_BUSINESS_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    await this.traffic.setPageStats(
      dto.stats.map((row) => ({ ...row, hour: new Date(row.hour) })),
    );
  }
}
