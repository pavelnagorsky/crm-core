import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service.js';

/** Certificates and abonements a staff member sold: for the deletion hint. */
@Injectable()
export class LoyaltySellerHistoryService {
  constructor(private readonly db: DatabaseService) {}

  async hasSold(staffId: string): Promise<boolean> {
    return (
      (await this.db.loyaltyAccount.count({
        where: { sellerStaffId: staffId },
        take: 1,
      })) > 0
    );
  }
}
