import { Module } from '@nestjs/common';
import { I18nModule } from '../../../../shared/i18n/i18n.module.js';
import { BookingsAnalyticsModule } from '../../../bookings/analytics/bookings-analytics.module.js';
import { ClientsAnalyticsModule } from '../../../clients/analytics/clients-analytics.module.js';
import { ClientsModule } from '../../../clients/clients.module.js';
import { DashboardModule } from '../../../dashboard/dashboard.module.js';
import { LocationModule } from '../../../location/location.module.js';
import { MailingsModule } from '../../../mailings/mailings.module.js';
import { ProductsAnalyticsModule } from '../../../products/analytics/products-analytics.module.js';
import { ServicesAnalyticsModule } from '../../../services/analytics/services-analytics.module.js';
import { StaffInsightsModule } from '../../../staff-insights/staff-insights.module.js';
import { CabinetLinks } from '../../services/cabinet-links.service.js';
import { BookingsReportSection } from './report/bookings-report.section.js';
import { ClientsReportSection } from './report/clients-report.section.js';
import { LoyaltyReportSection } from './report/loyalty-report.section.js';
import { MoneyReportSection } from './report/money-report.section.js';
import { OverviewReportSection } from './report/overview-report.section.js';
import { ProductsReportSection } from './report/products-report.section.js';
import { ServicesReportSection } from './report/services-report.section.js';
import { SourcesReportSection } from './report/sources-report.section.js';
import { StaffReportSection } from './report/staff-report.section.js';
import { WeekReportSection } from './report/week-report.section.js';

const SECTIONS = [
  OverviewReportSection,
  WeekReportSection,
  MoneyReportSection,
  BookingsReportSection,
  StaffReportSection,
  ServicesReportSection,
  ProductsReportSection,
  ClientsReportSection,
  SourcesReportSection,
  LoyaltyReportSection,
];

/** The sections of get_report over the analytics reports, and the cabinet links every insights tool ends with. */
@Module({
  imports: [
    BookingsAnalyticsModule,
    ClientsAnalyticsModule,
    ClientsModule,
    DashboardModule,
    I18nModule,
    LocationModule,
    MailingsModule,
    ProductsAnalyticsModule,
    ServicesAnalyticsModule,
    StaffInsightsModule,
  ],
  providers: [CabinetLinks, ...SECTIONS],
  exports: [CabinetLinks, ...SECTIONS],
})
export class InsightsSectionsModule {}
