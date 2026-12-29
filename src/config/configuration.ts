import { appRole } from './app-role.config.js';
import { databasePoolSize } from './database.config.js';
import { emailSubjectMark } from './email-subject-mark.config.js';
import { metricsHost, metricsPort } from './metrics.config.js';
import { redisUrl } from './redis.config.js';
import { stateBackend } from './state.config.js';

export default () => {
  const redis = redisUrl();
  return {
    port: parseInt(process.env.PORT ?? '', 10) || 3000,
    logging: {
      level: process.env.LOG_LEVEL ?? 'info',
      directory: process.env.LOG_DIRECTORY ?? 'logs',
    },
    cache: {
      enabled: process.env.CACHE_ENABLED !== 'false',
    },
    googleCloud: {
      projectId: process.env['GOOGLE_PROJECT_ID'],
      credentialsFile:
        process.env['GOOGLE_APPLICATION_CREDENTIALS'] ??
        'secrets/google-credentials.json',
      bucketName: process.env['GOOGLE_BUCKET_NAME'],
      privateBucketName: process.env['GOOGLE_PRIVATE_BUCKET_NAME'],
      clientId: process.env['GOOGLE_CLOUD_CLIENT_ID'],
      clientSecret: process.env['GOOGLE_CLOUD_CLIENT_SECRET'],
    },
    yandexCloud: {
      clientId: process.env['YANDEX_CLIENT_ID'],
      clientSecret: process.env['YANDEX_CLIENT_SECRET'],
    },
    vk: {
      clientId: process.env['VK_CLIENT_ID'],
      codeVerifier: process.env['VK_CODE_VERIFIER'],
    },
    database: {
      url: process.env['DATABASE_URL'],
      poolSize: databasePoolSize(),
    },
    redis: {
      url: redis,
    },
    metrics: {
      host: metricsHost(),
      port: metricsPort(),
    },
    // Cache, rate limits and cron locks: one switch for all of them, see StateBackend.
    state: {
      backend: stateBackend(redis),
    },
    jwt: {
      accessTokenSecret: process.env['ACCESS_TOKEN_SECRET'],
      emailTokenSecret: process.env['EMAIL_TOKEN_SECRET'],
      refreshTokenSecret: process.env['REFRESH_TOKEN_SECRET'],
      bookingClientTokenSecret: process.env['BOOKING_CLIENT_TOKEN_SECRET'],
    },
    frontend: {
      domain: process.env['DOMAIN'],
    },
    // Where other services call us. Needed only while online payments are on, checked at startup then.
    api: {
      publicUrl: process.env['API_PUBLIC_URL']?.trim() || undefined,
    },
    // AI agents over MCP: the public address of the MCP host and the secret of its access tokens (not the cabinet's).
    mcp: {
      publicUrl: process.env['MCP_PUBLIC_URL'],
      accessTokenSecret: process.env['MCP_ACCESS_TOKEN_SECRET'],
    },
    // The Telegram bot of the team (docs/telegram-bot-api.md). None set: the feature is off; only some set: the app does not start.
    telegram: {
      botKey: process.env['TELEGRAM_BOT_KEY']?.trim() || undefined,
      outboxKey: process.env['BOT_OUTBOX_KEY']?.trim() || undefined,
      outboxUrl: process.env['BOT_OUTBOX_URL']?.trim() || undefined,
      botUsername: process.env['TELEGRAM_BOT_USERNAME']?.trim() || undefined,
    },
    // Bots of salons for their clients (docs/client-bot-api.md). None set: the feature is off; only some set: the app does not start.
    clientBot: {
      key: process.env['CLIENT_BOT_KEY']?.trim() || undefined,
      outboxKey: process.env['CLIENT_BOT_OUTBOX_KEY']?.trim() || undefined,
      outboxUrl: process.env['CLIENT_BOT_OUTBOX_URL']?.trim() || undefined,
      tokensKey: process.env['CLIENT_BOT_TOKENS_KEY']?.trim() || undefined,
      managedUrl: process.env['TEAM_BOT_MANAGED_URL']?.trim() || undefined,
    },
    // The AI of Klendo (docs/telegram-bot-api.md): any service with OpenAI Chat Completions. No key or model: it is off.
    ai: {
      baseUrl:
        process.env['AI_BASE_URL']?.trim() || 'https://openrouter.ai/api/v1',
      apiKey: process.env['AI_API_KEY']?.trim() || undefined,
      model: process.env['AI_MODEL']?.trim() || undefined,
    },
    emailConfig: {
      email: process.env['EMAIL'],
      // Same SMTP server and password; unset means the default mailbox (a dev machine with one test mailbox).
      salesEmail: process.env['SALES_EMAIL'] || process.env['EMAIL'],
      supportEmail: process.env['SUPPORT_EMAIL'] || process.env['EMAIL'],
      emailPw: process.env['EMAIL_PW'],
      smtpHost: process.env['SMTP_HOST'] ?? 'smtp.hoster.by',
      smtpPort: parseInt(process.env['SMTP_PORT'] ?? '', 10) || 465,
      subjectMark: emailSubjectMark(),
    },
    notificationsConfig: {
      // Enabled by default. CLIENT_NOTIFICATIONS_ENABLED=false (dev/stage) mutes only emails to a business's clients: those
      // environments hold fake bookings that may still carry real contacts. Emails to CRM accounts (registration,
      // password reset, invitations, staff and billing notices) and to people who wrote to Klendo (support and demo requests)
      // are always sent. SMS codes of online booking go to the log instead of the phone.
      clientNotificationsEnabled:
        process.env['CLIENT_NOTIFICATIONS_ENABLED'] !== 'false',
    },
    sms: {
      rocketApiUrl:
        process.env['ROCKET_SMS_API_URL'] || 'https://api.rocketsms.by/simple',
      rocketLogin: process.env['ROCKET_SMS_LOGIN'],
      rocketPasswordMd5: process.env['ROCKET_SMS_PASSWORD_MD5'],
      rocketSender: process.env['ROCKET_SMS_SENDER'],
    },
    // Locations' own SMS services: the key that encrypts their passwords, checked at startup.
    smsConnections: {
      credentialsKey: process.env['SMS_CREDENTIALS_KEY'],
    },
    // Cards charged for auto-renewal: the key that encrypts their tokens, checked when a provider that keeps cards is set.
    savedCards: { key: process.env['SAVED_CARDS_KEY'] },
    // The «Состояние системы» page of the admin panel. All optional.
    monitoring: {
      grafanaUrl: process.env['GRAFANA_INTERNAL_URL']?.trim() || undefined,
      grafanaToken: process.env['GRAFANA_API_TOKEN']?.trim() || undefined,
      grafanaPublicUrl: process.env['GRAFANA_PUBLIC_URL']?.trim() || undefined,
      // compose.yaml puts a mark here when an alert email or a Telegram chat is set.
      alertsConfigured: !['', 'false'].includes(
        process.env['ALERTS_CONFIGURED']?.trim() ?? '',
      ),
    },
    app: {
      locale: process.env['APP_LOCALE'] ?? 'ru',
      role: appRole(),
    },
  };
};
