import { Module } from '@nestjs/common';
import { ExportModule } from '../../shared/export/export.module.js';
import { I18nModule } from '../../shared/i18n/i18n.module.js';
import { BookingsModule } from '../bookings/bookings.module.js';
import { BrandModule } from '../brand/brand.module.js';
import { ClientLoyaltyNoticesModule } from '../client-notifications/loyalty/client-loyalty-notices.module.js';
import { ClientsModule } from '../clients/clients.module.js';
import { DashboardModule } from '../dashboard/dashboard.module.js';
import { LocationModule } from '../location/location.module.js';
import { AbonementsController } from '../loyalty-abonements/controllers/abonements.controller.js';
import { ClientAbonementsController } from '../loyalty-abonements/controllers/client-abonements.controller.js';
import { AbonementExpiryHandler } from '../loyalty-abonements/services/abonement-expiry.handler.js';
import { AbonementExportService } from '../loyalty-abonements/services/abonement-export.service.js';
import { AbonementOperationsService } from '../loyalty-abonements/services/abonement-operations.service.js';
import { AbonementReadService } from '../loyalty-abonements/services/abonement-read.service.js';
import { AbonementTermService } from '../loyalty-abonements/services/abonement-term.service.js';
import { AbonementVisitsService } from '../loyalty-abonements/services/abonement-visits.service.js';
import { AbonementBookingEventsSubscriber } from '../loyalty-abonements/subscribers/abonement-booking-events.subscriber.js';
import { CertificatesController } from '../loyalty-certificates/controllers/certificates.controller.js';
import { ClientCertificatesController } from '../loyalty-certificates/controllers/client-certificates.controller.js';
import { LocationCertificatesController } from '../loyalty-certificates/controllers/location-certificates.controller.js';
import { CertificateExpiryHandler } from '../loyalty-certificates/services/certificate-expiry.handler.js';
import { CertificateExportService } from '../loyalty-certificates/services/certificate-export.service.js';
import { CertificateOperationsService } from '../loyalty-certificates/services/certificate-operations.service.js';
import { CertificateReadService } from '../loyalty-certificates/services/certificate-read.service.js';
import { CertificateSendService } from '../loyalty-certificates/services/certificate-send.service.js';
import { LoyaltyModule } from '../loyalty/loyalty.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { LOYALTY_EXPIRY_HANDLERS } from './constants/loyalty-cabinet.constants.js';
import { LoyaltyExpiringController } from './controllers/loyalty-expiring.controller.js';
import { LoyaltyExportController } from './controllers/loyalty-export.controller.js';
import { LoyaltyExportFactory } from './factories/loyalty-export.factory.js';
import { LoyaltyExpiryRemindersController } from './controllers/loyalty-expiry-reminders.controller.js';
import { LoyaltyExpiringReadService } from './services/loyalty-expiring-read.service.js';
import { LoyaltyExpiryRemindersService } from './services/loyalty-expiry-reminders.service.js';
import { LoyaltyExpiryJob } from './jobs/loyalty-expiry.job.js';
import { AccountOperationsService } from './services/account-operations.service.js';
import { LoyaltyAccountEventsService } from './services/loyalty-account-events.service.js';

/**
 * Sold certificates and abonements in the cabinet (docs/loyalty-stage1-api.md, sections 5, 6 and 9;
 * docs/loyalty-stage3-api.md, sections 6-9 and 12): lists, cards, the operations every type shares
 * (`AccountOperationsService`) and its own, the visit write-off by booking events and one hourly
 * expiry job with a handler per type. The code of each type stays in its folder
 * (`loyalty-certificates`, `loyalty-abonements`). Templates and the ledger live in the loyalty
 * module, which orders and payments import; this module needs bookings, orders and payments, so
 * only the history import takes its expiry job.
 */
@Module({
  imports: [
    BookingsModule,
    BrandModule,
    ClientLoyaltyNoticesModule,
    ClientsModule,
    DashboardModule,
    ExportModule,
    I18nModule,
    LocationModule,
    LoyaltyModule,
    OrdersModule,
    PaymentsModule,
  ],
  controllers: [
    CertificatesController,
    LocationCertificatesController,
    ClientCertificatesController,
    AbonementsController,
    ClientAbonementsController,
    LoyaltyExpiringController,
    LoyaltyExportController,
    LoyaltyExpiryRemindersController,
  ],
  providers: [
    LoyaltyExportFactory,
    AccountOperationsService,
    LoyaltyAccountEventsService,
    LoyaltyExpiryJob,
    LoyaltyExpiringReadService,
    LoyaltyExpiryRemindersService,
    CertificateReadService,
    CertificateOperationsService,
    CertificateSendService,
    CertificateExportService,
    CertificateExpiryHandler,
    AbonementReadService,
    AbonementTermService,
    AbonementVisitsService,
    AbonementOperationsService,
    AbonementExportService,
    AbonementExpiryHandler,
    AbonementBookingEventsSubscriber,
    {
      provide: LOYALTY_EXPIRY_HANDLERS,
      useFactory: (
        certificates: CertificateExpiryHandler,
        abonements: AbonementExpiryHandler,
      ) => [certificates, abonements],
      inject: [CertificateExpiryHandler, AbonementExpiryHandler],
    },
  ],
  exports: [LoyaltyExpiryJob],
})
export class LoyaltyCabinetModule {}
