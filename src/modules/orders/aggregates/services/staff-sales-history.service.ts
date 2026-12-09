import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../../database/database.service.js';

/** Sales of a staff member as the seller of order lines: for the deletion hint. */
@Injectable()
export class StaffSalesHistoryService {
  constructor(private readonly db: DatabaseService) {}

  async hasSales(staffId: string): Promise<boolean> {
    return (
      (await this.db.orderItem.count({
        where: { sellerStaffId: staffId },
        take: 1,
      })) > 0
    );
  }
}
