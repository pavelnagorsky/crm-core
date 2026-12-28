import { HttpStatus, Injectable } from '@nestjs/common';
import { BusinessRole } from '@prisma/client';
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
    const members = await this.access.membersOf(brandId);
    const [first] = members
      .filter((one) => one.role === BusinessRole.OWNER)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    if (!first)
      throw new AppException(
        ErrorCode.HISTORY_IMPORT_NO_OWNER,
        HttpStatus.CONFLICT,
      );
    const [owner] = await this.users.contacts([first.userId]);
    return {
      id: first.userId,
      name: owner?.name ?? 'Владелец',
      role: AuditActorRole.OWNER,
    };
  }

  async locationIdsOf(brandId: string): Promise<Set<string>> {
    const locations = await this.locations.byBrands([brandId]);
    return new Set(locations.map((location) => location.id));
  }
}
