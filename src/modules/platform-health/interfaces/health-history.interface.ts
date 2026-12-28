import { HealthIncident } from './health-incident.interface.js';

export interface HealthHistory {
  /** False when Grafana did not answer: an empty list then says nothing. */
  available: boolean;
  incidents: HealthIncident[];
}
