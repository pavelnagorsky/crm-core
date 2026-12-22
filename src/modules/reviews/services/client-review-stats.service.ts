import { Injectable } from '@nestjs/common';
import { ReviewStatus } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/fragments/active-business.where.js';
import { ClientReviewTotals } from '../interfaces/client-review-totals.interface.js';

/** Reviews of one client for the client card. Hidden reviews never count. */
@Injectable()
export class ClientReviewStatsService {
  constructor(private readonly db: DatabaseService) {}

  async totals(clientId: string): Promise<ClientReviewTotals> {
    const result = await this.db.review.aggregate({
      where: {
        clientId,
        status: ReviewStatus.PUBLISHED,
        location: ACTIVE_LOCATION_WHERE,
      },
      _count: { _all: true },
      _sum: { rating: true },
    });
    return {
      count: result._count._all,
      ratingSum: result._sum.rating ?? 0,
    };
  }
}
