import { PopularService } from '../../bookings/interfaces/popular-service.interface.js';
import { AnalyticsSnapshot } from './analytics-snapshot.interface.js';

export interface ServicesSnapshot extends AnalyticsSnapshot {
  services: PopularService[];
}
