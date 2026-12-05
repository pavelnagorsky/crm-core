import { Module } from '@nestjs/common';
import { I18nModule } from '../../shared/i18n/i18n.module.js';
import { BookingsModule } from '../bookings/bookings.module.js';
import { BrandModule } from '../brand/brand.module.js';
import { ClientsModule } from '../clients/clients.module.js';
import { DashboardModule } from '../dashboard/dashboard.module.js';
import { LocationModule } from '../location/location.module.js';
import { LoyaltyModule } from '../loyalty/loyalty.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { PayrollModule } from '../payroll/payroll.module.js';
import { AbonementsController } from './controllers/abonements.controller.js';
import { ClientAbonementsController } from './controllers/client-abonements.controller.js';
import { AbonementEventsService } from './services/abonement-events.service.js';
import { AbonementExpiryService } from './services/abonement-expiry.service.js';
import { AbonementExportService } from './services/abonement-export.service.js';
import { AbonementOperationsService } from './services/abonement-operations.service.js';
import { AbonementReadService } from './services/abonement-read.service.js';
import { AbonementReserveService } from './services/abonement-reserve.service.js';
import { AbonementTermService } from './services/abonement-term.service.js';
import { AbonementVisitsService } from './services/abonement-visits.service.js';
import { AbonementBookingEventsSubscriber } from './subscribers/abonement-booking-events.subscriber.js';

/**
 * Sold abonements (docs/loyalty-stage3-api.md, sections 6-9 and 12): the list, the card, the
 * operations, the visit write-off by booking events and the hourly job. Templates and the ledger
 * live in the loyalty module, which orders and payments import; this module needs bookings,
 * orders and payments, so nothing imports it.
 */
@Module({
  imports: [
    BookingsModule,
    BrandModule,
    ClientsModule,
    DashboardModule,
    I18nModule,
    LocationModule,
    LoyaltyModule,
    OrdersModule,
    PaymentsModule,
    PayrollModule,
  ],
  controllers: [AbonementsController, ClientAbonementsController],
  providers: [
    AbonementEventsService,
    AbonementReserveService,
    AbonementReadService,
    AbonementTermService,
    AbonementVisitsService,
    AbonementOperationsService,
    AbonementExpiryService,
    AbonementExportService,
    AbonementBookingEventsSubscriber,
  ],
})
export class LoyaltyAbonementsModule {}
