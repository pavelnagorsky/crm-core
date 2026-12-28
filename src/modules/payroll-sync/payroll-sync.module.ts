import { Module } from '@nestjs/common';
import { BookingsModule } from '../bookings/bookings.module.js';
import { GroupSessionsModule } from '../group-sessions/group-sessions.module.js';
import { LocationModule } from '../location/location.module.js';
import { LoyaltyModule } from '../loyalty/loyalty.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { PayrollModule } from '../payroll/payroll.module.js';
import { StaffModule } from '../staff/staff.module.js';
import { PayrollCorrectionPreviewController } from './controllers/payroll-correction-preview.controller.js';
import { PayrollSyncFailuresController } from './controllers/payroll-sync-failures.controller.js';
import { PayrollConvergenceService } from './services/payroll-convergence.service.js';
import { PayrollCorrectionPreviewService } from './services/payroll-correction-preview.service.js';
import { PayrollSourceSyncService } from './services/payroll-source-sync.service.js';
import { PayrollSyncFailuresService } from './services/payroll-sync-failures.service.js';
import { PayrollEarningsSubscriber } from './subscribers/payroll-earnings.subscriber.js';

/**
 * Staff commissions as a reaction to visits, sales, group sessions and loyalty (docs/refactoring-plan.md, D1): the
 * one module that knows both payroll and its sources, so bookings, orders and loyalty do not
 * import payroll and payroll does not import them. Also previews the corrections a visit change
 * would make in closed periods (D3) and lists the visits and sales whose commissions failed.
 */
@Module({
  imports: [
    BookingsModule,
    GroupSessionsModule,
    OrdersModule,
    LoyaltyModule,
    LocationModule,
    PayrollModule,
    PaymentsModule,
    StaffModule,
  ],
  controllers: [
    PayrollCorrectionPreviewController,
    PayrollSyncFailuresController,
  ],
  providers: [
    PayrollSourceSyncService,
    PayrollEarningsSubscriber,
    PayrollCorrectionPreviewService,
    PayrollSyncFailuresService,
    PayrollConvergenceService,
  ],
  exports: [PayrollConvergenceService],
})
export class PayrollSyncModule {}
