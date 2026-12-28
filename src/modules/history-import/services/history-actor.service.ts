import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AccessDirectoryService } from '../../access/directory/services/access-directory.service.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { LocationDirectoryService } from '../../location/directory/services/location-directory.service.js';
import { UserDirectoryService } from '../../user/directory/services/user-directory.service.js';

/** Whose hands fill the history: the owner of the salon, never the platform admin who runs the script. */
@Injectable()
export class HistoryActorService {
  constructor(
    private readonly access: AccessDirectoryService,
    private readonly users: UserDirectoryService,
    private readonly locations: LocationDirectoryService,
  ) {}

  async ownerOf(brandId: string): Promise<AuditActor> {
    const [ownerId] = (await this.access.ownersOf([brandId])).get(brandId) ?? [];
    if (!ownerId)
      throw new AppException(
        ErrorCode.HISTORY_IMPORT_NO_OWNER,
        HttpStatus.CONFLICT,
      );
    const [owner] = await this.users.contacts([ownerId]);
    return {
      id: ownerId,
      name: owner?.name ?? 'Владелец',
      role: AuditActorRole.OWNER,
    };
  }

  async locationIdsOf(brandId: string): Promise<Set<string>> {
    const locations = await this.locations.byBrands([brandId]);
    return new Set(locations.map((location) => location.id));
  }
}
