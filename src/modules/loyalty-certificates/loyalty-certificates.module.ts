import { Module } from '@nestjs/common';
import { I18nModule } from '../../shared/i18n/i18n.module.js';
import { BrandModule } from '../brand/brand.module.js';
import { ClientNotificationsModule } from '../client-notifications/client-notifications.module.js';
import { ClientsModule } from '../clients/clients.module.js';
import { DashboardModule } from '../dashboard/dashboard.module.js';
import { LocationModule } from '../location/location.module.js';
import { LoyaltyModule } from '../loyalty/loyalty.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { PayrollModule } from '../payroll/payroll.module.js';
import { CertificatesController } from './controllers/certificates.controller.js';
import { ClientCertificatesController } from './controllers/client-certificates.controller.js';
import { LocationCertificatesController } from './controllers/location-certificates.controller.js';
import { CertificateEventsService } from './services/certificate-events.service.js';
import { CertificateExpiryService } from './services/certificate-expiry.service.js';
import { CertificateExportService } from './services/certificate-export.service.js';
import { CertificateNoticesService } from './services/certificate-notices.service.js';
import { CertificateOperationsService } from './services/certificate-operations.service.js';
import { CertificateReadService } from './services/certificate-read.service.js';
import { CertificateSendService } from './services/certificate-send.service.js';

/**
 * Gift certificates for the cabinet: list, card, journal, client link, extension, void, send,
 * the notices and the expiry job (docs/loyalty-stage1-api.md, sections 5, 6 and 9). A module of
 * its own: it needs orders and payments, which import the core loyalty module.
 */
@Module({
  imports: [
    BrandModule,
    ClientNotificationsModule,
    ClientsModule,
    DashboardModule,
    I18nModule,
    LocationModule,
    LoyaltyModule,
    NotificationsModule,
    OrdersModule,
    PaymentsModule,
    PayrollModule,
  ],
  controllers: [
    CertificatesController,
    LocationCertificatesController,
    ClientCertificatesController,
  ],
  providers: [
    CertificateEventsService,
    CertificateReadService,
    CertificateOperationsService,
    CertificateNoticesService,
    CertificateSendService,
    CertificateExpiryService,
    CertificateExportService,
  ],
})
export class LoyaltyCertificatesModule {}
