import { HealthStatus } from '../enums/health-status.enum.js';

const WEIGHT: Record<HealthStatus, number> = {
  [HealthStatus.OK]: 0,
  [HealthStatus.NO_DATA]: 1,
  [HealthStatus.WARNING]: 2,
  [HealthStatus.DOWN]: 3,
};

export function worstStatus(...statuses: HealthStatus[]): HealthStatus {
  return statuses.reduce(
    (worst, status) => (WEIGHT[status] > WEIGHT[worst] ? status : worst),
    HealthStatus.OK,
  );
}
