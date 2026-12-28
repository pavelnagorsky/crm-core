import { Module } from '@nestjs/common';
import { PassportModule } from '@nestjs/passport';
import { ExportModule } from '../../shared/export/export.module.js';
import { I18nModule } from '../../shared/i18n/i18n.module.js';
import { RateLimitModule } from '../../shared/rate-limit/rate-limit.module.js';
import { AccessModule } from '../access/access.module.js';
import { BillingCoreModule } from '../billing/billing-core.module.js';
import { BrandCountersModule } from '../brand/counters/brand-counters.module.js';
import { CalendarModule } from '../calendar/calendar.module.js';
import { OccupancyModule } from '../occupancy/occupancy.module.js';
import { ClientsModule } from '../clients/clients.module.js';
import { LocationModule } from '../location/location.module.js';
import { GroupSessionOccupancyModule } from '../group-sessions/group-session-occupancy.module.js';
import { GroupSessionsModule } from '../group-sessions/group-sessions.module.js';
import { LoyaltyModule } from '../loyalty/loyalty.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { ProductsModule } from '../products/products.module.js';
import { PhoneVerificationModule } from '../phone-verification/phone-verification.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { ReviewsModule } from '../reviews/reviews.module.js';
import { PricingModule } from '../pricing/pricing.module.js';
import { ServiceCatalogModule } from '../services/catalog/service-catalog.module.js';
import { StaffModule } from '../staff/staff.module.js';
import { BookingCommands } from './booking-commands.js';
import { BookingsFacade } from './bookings.facade.js';
import { BookingsController } from './controllers/bookings.controller.js';
import { BookingPaymentController } from './controllers/booking-payment.controller.js';
import { BookingSetupController } from './controllers/booking-setup.controller.js';
import { BookingLinkController } from './controllers/booking-link.controller.js';
import { PublicSlotsController } from './controllers/public-slots.controller.js';
import { BookingsExportService } from './export/services/bookings-export.service.js';
import { BookingClientTokenModule } from './booking-client-token.module.js';
import { BookingClientService } from './services/booking-client.service.js';
import { BookingLinkTokenService } from './services/booking-link-token.service.js';
import { BookingAccessService } from './services/booking-access.service.js';
import { BookingBulkActionsService } from './services/write/booking-bulk-actions.service.js';
import { BookingCronService } from './services/booking-cron.service.js';
import { BookingRequestsUnansweredCron } from './services/booking-requests-unanswered.cron.js';
import { BookingEventsService } from './services/booking-events.service.js';
import { BookingStatusStepWriter } from './services/write/booking-status-step.writer.js';
import { BookingPhoneCronService } from './services/booking-phone-cron.service.js';
import { BookingPhoneGuardService } from './services/booking-phone-guard.service.js';
import { BookingCreatePreparation } from './services/write/booking-create-preparation.service.js';
import { BookingStore } from './services/write/booking-store.service.js';
import { GroupSeatsService } from './services/write/group-seats.service.js';
import { VisitGuards } from './services/write/visit-guards.service.js';
import { BookingRepricingService } from './services/write/booking-repricing.service.js';
import { BookingSchedulingService } from './services/booking-scheduling.service.js';
import { BookingSelectionService } from './services/booking-selection.service.js';
import { BookingSlotLockService } from './services/booking-slot-lock.service.js';
import { BookingStaffLoadService } from './services/booking-staff-load.service.js';
import { BookingStaffingPreviewService } from './services/booking-staffing-preview.service.js';
import { PublicGroupSessionsController } from './controllers/public-group-sessions.controller.js';
import { BookingMovePricing } from './services/booking-move-pricing.service.js';
import { PublicGroupSessionsService } from './services/read/public-group-sessions.service.js';
import { StaffMoveSessionsService } from './services/read/staff-move-sessions.service.js';
import { PublicSlotPricingService } from './services/public-slot-pricing.service.js';
import { BookingWriteLockService } from './services/booking-write-lock.service.js';
import { BookingAbonementReleaseService } from './services/write/booking-abonement-release.service.js';
import { BookingAbonementReleaseSubscriber } from './subscribers/booking-abonement-release.subscriber.js';
import { BookingChangeDraftService } from './services/write/booking-change-draft.service.js';
import { BookingAbonementService } from './services/booking-abonement.service.js';
import { BookingClientLinkService } from './services/write/booking-client-link.service.js';
import { BookingOccupancyModule } from './booking-occupancy.module.js';
import { BookingReadModule } from './booking-read.module.js';
import { ClientNotificationsModule } from '../client-notifications/client-notifications.module.js';
import { BookingHistoryImportService } from './services/write/booking-history-import.service.js';
import { BookingLifecycleService } from './services/write/booking-lifecycle.service.js';
import { BookingMutationService } from './services/write/booking-mutation.service.js';
import { BookingPaymentService } from './services/write/booking-payment.service.js';
import { BookingRescheduleService } from './services/write/booking-reschedule.service.js';
import { BookingCompositionService } from './services/booking-composition.service.js';
import { PublicBookingRateLimiter } from './services/public-booking-rate-limiter.js';
import { BookingCalendarReadService } from './services/read/booking-calendar-read.service.js';
import { BookingHistoryReadService } from './services/read/booking-history-read.service.js';
import { ClientBookingHistoryService } from './services/read/client-booking-history.service.js';
import { BookingPaymentReadService } from './services/read/booking-payment-read.service.js';
import { BookingPriceRuleStatsService } from './services/read/booking-price-rule-stats.service.js';
import { BookingPriceAnalyticsService } from './services/read/booking-price-analytics.service.js';
import { BookingPromotionReportService } from './services/read/booking-promotion-report.service.js';
import { ClientVisitsReadService } from './services/read/client-visits-read.service.js';
import { BookingReadService } from './services/read/booking-read.service.js';
import { BookingReviewRequestReadService } from './services/read/booking-review-request-read.service.js';
import { BookingSummaryReadService } from './services/read/booking-summary-read.service.js';
import { BookingSetupService } from './services/setup/booking-setup.service.js';
import { JwtBookingClientStrategy } from './strategies/jwt-booking-client.strategy.js';

import { GroupSeriesEnrollmentController } from './controllers/group-series-enrollment.controller.js';
import { GroupSessionWindowController } from './controllers/group-session-window.controller.js';
import { GroupSessionWindowService } from './services/read/group-session-window.service.js';
import { GroupSeriesEnrollmentService } from './services/write/group-series-enrollment.service.js';
import { GroupSeriesFillService } from './services/write/group-series-fill.service.js';
import { MemberBookingsService } from './services/write/member-bookings.service.js';
import { GroupParticipantsController } from './controllers/group-participants.controller.js';
import { GroupParticipantsCron } from './services/group-participants.cron.js';
import { GroupParticipantService } from './services/write/group-participant.service.js';
import { GroupParticipantsSyncService } from './services/write/group-participants-sync.service.js';
import { GroupParticipantsSubscriber } from './subscribers/group-participants.subscriber.js';
import { WaitlistEnrollmentSubscriber } from './subscribers/waitlist-enrollment.subscriber.js';
import { WaitlistEnrollmentCron } from './services/waitlist-enrollment.cron.js';
import { WaitlistEnrollmentService } from './services/write/waitlist-enrollment.service.js';
import { GroupWaitlistJoinService } from './services/write/group-waitlist-join.service.js';
import { WaitlistGuestLeaveService } from './services/write/waitlist-guest-leave.service.js';
import { WaitlistGuestService } from './services/read/waitlist-guest.service.js';
import { SessionSeatsReader } from './services/read/session-seats.service.js';
import { GroupWaitlistController } from './controllers/group-waitlist.controller.js';
import { JwtWaitlistClientStrategy } from './strategies/jwt-waitlist-client.strategy.js';

@Module({
  imports: [
    BookingClientTokenModule,
    BookingOccupancyModule,
    BookingReadModule,
    ExportModule,
    PassportModule,
    AccessModule,
    BillingCoreModule,
    BrandCountersModule,
    LocationModule,
    LoyaltyModule,
    CalendarModule,
    OccupancyModule,
    GroupSessionOccupancyModule,
    GroupSessionsModule,
    ClientsModule,
    StaffModule,
    PricingModule,
    ServiceCatalogModule,
    ProductsModule,
    OrdersModule,
    PaymentsModule,
    ReviewsModule,
    NotificationsModule,
    ClientNotificationsModule,
    PhoneVerificationModule,
    I18nModule,
    RateLimitModule,
  ],
  controllers: [
    BookingsController,
    BookingSetupController,
    BookingPaymentController,
    GroupParticipantsController,
    GroupSeriesEnrollmentController,
    GroupSessionWindowController,
    GroupWaitlistController,
    BookingLinkController,
    PublicSlotsController,
    PublicGroupSessionsController,
  ],
  providers: [
    BookingClientService,
    BookingLinkTokenService,
    BookingAccessService,
    BookingCreatePreparation,
    BookingStore,
    VisitGuards,
    GroupSeatsService,
    GroupParticipantService,
    GroupParticipantsSyncService,
    MemberBookingsService,
    GroupSeriesEnrollmentService,
    GroupSeriesFillService,
    GroupSessionWindowService,
    GroupParticipantsSubscriber,
    GroupParticipantsCron,
    SessionSeatsReader,
    GroupWaitlistJoinService,
    WaitlistEnrollmentService,
    WaitlistEnrollmentSubscriber,
    WaitlistEnrollmentCron,
    WaitlistGuestService,
    WaitlistGuestLeaveService,
    BookingPhoneGuardService,
    BookingPhoneCronService,
    BookingRepricingService,
    BookingSelectionService,
    BookingSchedulingService,
    BookingSlotLockService,
    BookingStaffLoadService,
    PublicSlotPricingService,
    BookingMovePricing,
    PublicGroupSessionsService,
    StaffMoveSessionsService,
    BookingStaffingPreviewService,
    BookingEventsService,
    BookingStatusStepWriter,
    BookingWriteLockService,
    BookingLifecycleService,
    BookingHistoryImportService,
    BookingBulkActionsService,
    BookingRescheduleService,
    BookingCompositionService,
    BookingClientLinkService,
    BookingAbonementReleaseService,
    BookingAbonementReleaseSubscriber,
    BookingChangeDraftService,
    BookingAbonementService,
    BookingPaymentService,
    BookingPaymentReadService,

    BookingsFacade,
    BookingCommands,
    BookingCronService,
    BookingRequestsUnansweredCron,
    BookingMutationService,
    BookingCalendarReadService,
    BookingReadService,
    BookingReviewRequestReadService,
    BookingSummaryReadService,
    BookingPriceRuleStatsService,
    BookingPriceAnalyticsService,
    BookingPromotionReportService,
    BookingHistoryReadService,
    ClientBookingHistoryService,
    ClientVisitsReadService,
    BookingSetupService,
    BookingsExportService,
    PublicBookingRateLimiter,
    JwtBookingClientStrategy,
    JwtWaitlistClientStrategy,
  ],
  exports: [
    BookingClientTokenModule,
    BookingCalendarReadService,
    BookingCompositionService,
    BookingCommands,
    BookingsFacade,
    BookingAccessService,
    BookingClientService,
    BookingHistoryImportService,
    BookingHistoryReadService,
    ClientBookingHistoryService,
    ClientVisitsReadService,
    PublicGroupSessionsService,
    PublicSlotPricingService,
    BookingSetupService,
    GroupWaitlistJoinService,
    WaitlistGuestService,
    WaitlistGuestLeaveService,
  ],
})
export class BookingsModule {}
