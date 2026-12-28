export interface IMonitoringConfig {
  /** Grafana for the «Состояние системы» page. Without the address or the token the page says «Нет данных». */
  grafanaUrl?: string;
  grafanaToken?: string;
  /** The address people open. */
  grafanaPublicUrl?: string;
  /** Alerts go to an email or Telegram. */
  alertsConfigured: boolean;
}
