import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PlatformLeaveReason, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { BrandDirectoryService } from '../../brand/directory/services/brand-directory.service.js';
import { PlatformBusinessProfileChanges } from '../interfaces/platform-business-profile-changes.interface.js';

/** What the administrator notes down about a business. */
@Injectable()
export class PlatformBusinessProfilesService {
  private readonly logger = new Logger(PlatformBusinessProfilesService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly brands: BrandDirectoryService,
  ) {}

  update(
    actorId: string,
    brandId: string,
    changes: PlatformBusinessProfileChanges,
  ): Promise<void> {
    return this.save(actorId, brandId, 'profile', {
      isTest: changes.isTest,
      heardFrom: changes.heardFrom,
      contactName: changes.contactName,
      contactPhone: changes.contactPhone,
    });
  }

  markNotRenewing(
    actorId: string,
    brandId: string,
    reason: PlatformLeaveReason,
    note: string | null,
  ): Promise<void> {
    return this.save(actorId, brandId, 'not-renewing', {
      notRenewingAt: new Date(),
      notRenewReason: reason,
      notRenewNote: note,
    });
  }

  async clearNotRenewing(actorId: string, brandId: string): Promise<void> {
    await this.clear({ brandId });
    this.logAction(actorId, brandId, 'not-renewing-cleared');
  }

  /** The business paid or got more days: a mark made after that stays. */
  clearNotRenewingBefore(brandId: string, moment: Date): Promise<void> {
    return this.clear({ brandId, notRenewingAt: { lt: moment } });
  }

  private async clear(
    where: Prisma.PlatformBusinessProfileWhereInput,
  ): Promise<void> {
    await this.db.platformBusinessProfile.updateMany({
      where,
      data: { notRenewingAt: null, notRenewReason: null, notRenewNote: null },
    });
  }

  private async save(
    actorId: string,
    brandId: string,
    action: string,
    data: Omit<Prisma.PlatformBusinessProfileUncheckedCreateInput, 'brandId'>,
  ): Promise<void> {
    const [brand] = await this.brands.findMany([brandId]);
    if (!brand || brand.deletedAt)
      throw new NotFoundException('Business not found');
    await this.db.platformBusinessProfile.upsert({
      where: { brandId },
      create: { brandId, ...data },
      update: data,
    });
    this.logAction(actorId, brandId, action);
  }

  private logAction(actorId: string, brandId: string, action: string): void {
    this.logger.log(
      `platform action: actor=${actorId} subject=${brandId} action=${action}`,
    );
  }
}
