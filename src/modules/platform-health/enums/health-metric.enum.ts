/** The `refId` of a query to Grafana. */
export enum HealthMetric {
  SCRAPED_AT = 'scrapedAt',
  RESPONSE_SECONDS = 'responseSeconds',
  BOOKING_REQUESTS = 'bookingRequests',
  BOOKING_SUCCESSES = 'bookingSuccesses',
  CRON_SUCCESS_AT = 'cronSuccessAt',
  JOBS_WAITING = 'jobsWaiting',
  JOBS_STUCK = 'jobsStuck',
  DB_CONNECTIONS = 'dbConnections',
  DB_CONNECTIONS_MAX = 'dbConnectionsMax',
  NODE_UP = 'nodeUp',
  MEMORY_PERCENT = 'memoryPercent',
  DISK_PERCENT = 'diskPercent',
  BACKUP_AT = 'backupAt',
}
