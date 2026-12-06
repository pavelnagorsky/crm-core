import { Module } from '@nestjs/common';
import { AppCacheModule } from '../../shared/cache/app-cache.module.js';
import { ExportModule } from '../../shared/export/export.module.js';
import { I18nModule } from '../../shared/i18n/i18n.module.js';
import { BookingVisitsModule } from '../bookings/visits/booking-visits.module.js';
import { LocationModule } from '../location/location.module.js';
import { PublicReviewsController } from './controllers/public-reviews.controller.js';
import { ReviewsController } from './controllers/reviews.controller.js';
import { ReviewsExportService } from './export/services/reviews-export.service.js';
import { ReviewsFacade } from './reviews.facade.js';
import { ReviewAggregatesService } from './services/review-aggregates.service.js';
import { ClientReviewStatsService } from './services/client-review-stats.service.js';
import { ReviewImportStoreService } from './services/review-import-store.service.js';
import { ReviewModerationService } from './services/review-moderation.service.js';
import { ReviewsService } from './services/reviews.service.js';

@Module({
  imports: [
    AppCacheModule,
    ExportModule,
    I18nModule,
    LocationModule,
    BookingVisitsModule,
  ],
  controllers: [PublicReviewsController, ReviewsController],
  providers: [
    ReviewsService,
    ReviewModerationService,
    ReviewAggregatesService,
    ReviewImportStoreService,
    ReviewsExportService,
    ReviewsFacade,
    ClientReviewStatsService,
  ],
  exports: [ReviewsFacade, ClientReviewStatsService],
})
export class ReviewsModule {}
