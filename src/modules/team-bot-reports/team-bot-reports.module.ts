import { Module } from '@nestjs/common';
import { I18nModule } from '../../shared/i18n/i18n.module.js';
import { BookingsAggregatesModule } from '../bookings/aggregates/bookings-aggregates.module.js';
import { DashboardModule } from '../dashboard/dashboard.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { LocationModule } from '../location/location.module.js';
import { OccupancyModule } from '../occupancy/occupancy.module.js';
import { PayrollModule } from '../payroll/payroll.module.js';
import { ReviewsModule } from '../reviews/reviews.module.js';
import { StaffModule } from '../staff/staff.module.js';
import { TelegramModule } from '../telegram/telegram.module.js';
import { TeamBotReportsController } from './controllers/team-bot-reports.controller.js';
import { TeamBotEarnings } from './services/team-bot-earnings.service.js';
import { TeamBotStock } from './services/team-bot-stock.service.js';
import { TeamBotTotals } from './services/team-bot-totals.service.js';

/** «Итоги», «Мой заработок» and «Что заканчивается» of the team bot: numbers of the cabinet, nothing is computed anew. */
@Module({
  imports: [
    BookingsAggregatesModule,
    DashboardModule,
    I18nModule,
    InventoryModule,
    LocationModule,
    OccupancyModule,
    PayrollModule,
    ReviewsModule,
    StaffModule,
    TelegramModule,
  ],
  controllers: [TeamBotReportsController],
  providers: [TeamBotEarnings, TeamBotStock, TeamBotTotals],
})
export class TeamBotReportsModule {}
