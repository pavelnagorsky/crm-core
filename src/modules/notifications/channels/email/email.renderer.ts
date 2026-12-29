import { Injectable, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { readFileSync } from 'fs';
import Handlebars from 'handlebars';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { IAppConfig } from '../../../../config/interfaces/app-config.interface.js';
import { IFrontendConfig } from '../../../../config/interfaces/frontend-config.interface.js';
import { I18nLocale } from '../../../../shared/interfaces/i18n-locale.interface.js';
import { EmailFooter } from '../../enums/email-footer.enum.js';
import { EmailTemplate } from '../../enums/email-template.enum.js';
import { RenderedEmail } from '../../interfaces/rendered-email.interface.js';
import { EMAIL_SENDER_RULES } from '../../rules/email-sender.rules.js';
import { EMAIL_CHIP_COLORS, EMAIL_CHIP_TONES } from './email-chips.js';

type CompiledTemplate = Handlebars.TemplateDelegate;

const LANG_TO_INTL_LOCALE: Record<string, string> = { ru: 'ru-RU' };
const PLATFORM_BUTTON_COLOR = '#00A76F';
const BRAND_BUTTON_COLOR = '#1C252E';
/** Sent by Klendo itself: Klendo sender, logo and footer; the brand is named in the text. */
const PLATFORM_TEMPLATES: ReadonlySet<EmailTemplate> = new Set([
  EmailTemplate.CONFIRM_EMAIL,
  EmailTemplate.RESET_PASSWORD,
  EmailTemplate.PASSWORD_HELP,
  EmailTemplate.SUBSCRIPTION_TRIAL_ENDING,
  EmailTemplate.SUBSCRIPTION_PERIOD_ENDING,
  EmailTemplate.SUBSCRIPTION_ACCESS_ENDED,
  EmailTemplate.SUBSCRIPTION_ACCESS_LIMITED,
  EmailTemplate.SUBSCRIPTION_PAYMENT_REQUESTED,
  EmailTemplate.SUBSCRIPTION_PAYMENT_RECEIVED,
  EmailTemplate.ADMIN_SUBSCRIPTION_PAYMENT_REQUESTED,
  EmailTemplate.SUBSCRIPTION_MONEY_HELD,
  EmailTemplate.SUBSCRIPTION_PAYMENT_REFUNDED,
  EmailTemplate.SUBSCRIPTION_PRICE_AGREED,
  EmailTemplate.SUBSCRIPTION_RENEWAL,
  EmailTemplate.ADMIN_ONLINE_MONEY,
  EmailTemplate.ADMIN_CUSTOM_PLAN_REQUESTED,
  EmailTemplate.SMTP_TEST,
  EmailTemplate.PHONE_SMS_ALERT,
  EmailTemplate.AI_PLATFORM_CONNECTED,
  EmailTemplate.TELEGRAM_CONNECTED,
  EmailTemplate.STAFF_WEEK_SUMMARY,
  EmailTemplate.AI_STOPPED,
  EmailTemplate.AI_PAUSED,
  EmailTemplate.SUPPORT_REQUEST_RECEIVED,
  EmailTemplate.SUPPORT_REQUEST_FORWARDED,
  EmailTemplate.FEEDBACK_RECEIVED,
  EmailTemplate.FEEDBACK_FORWARDED,
  EmailTemplate.REQUEST_REPLY,
  EmailTemplate.LEAD_REPLY,
]);
/** Sent to the brand's own team: the salon's contacts mean nothing to them. */
const TEAM_TEMPLATES: ReadonlySet<EmailTemplate> = new Set([
  EmailTemplate.ACCESS_INVITATION,
  EmailTemplate.STAFF_BOOKING_EVENT,
  EmailTemplate.STAFF_SMS_SERVICE_FAILED,
  EmailTemplate.STAFF_CLIENT_WAITING,
  EmailTemplate.STAFF_LOW_STOCK,
  EmailTemplate.STAFF_REQUESTS_UNANSWERED,
  EmailTemplate.STAFF_SCHEDULE_ENDING,
  EmailTemplate.STAFF_SMS_BALANCE_LOW,
  EmailTemplate.STAFF_CERTIFICATES_EXPIRING,
  EmailTemplate.STAFF_ABONEMENTS_EXPIRING,
]);
/** Staff notifications come from Klendo itself, not from the salon's booking page. */
const STAFF_NOTIFICATION_TEMPLATES: ReadonlySet<EmailTemplate> = new Set([
  EmailTemplate.STAFF_BOOKING_EVENT,
  EmailTemplate.STAFF_SMS_SERVICE_FAILED,
  EmailTemplate.STAFF_CLIENT_WAITING,
  EmailTemplate.STAFF_LOW_STOCK,
  EmailTemplate.STAFF_REQUESTS_UNANSWERED,
  EmailTemplate.STAFF_SCHEDULE_ENDING,
  EmailTemplate.STAFF_SMS_BALANCE_LOW,
  EmailTemplate.STAFF_CERTIFICATES_EXPIRING,
  EmailTemplate.STAFF_ABONEMENTS_EXPIRING,
]);
/** Klendo site pages linked from the footer of emails the platform sends itself. */
const PLATFORM_FOOTER_PATHS = {
  faqs: '/faqs',
  contacts: '/contacts',
  privacyPolicy: '/privacy-policy',
  termsOfService: '/terms-of-service',
} as const;
const PARTIALS: Record<string, string> = {
  billingDetails: 'billing-details',
  billingRow: 'billing-row',
  bookingDetails: 'booking-details',
  button: 'button',
  abonementCard: 'abonement-card',
  bonusCard: 'bonus-card',
  certificateCard: 'certificate-card',
  greeting: 'greeting',
  reply: 'reply',
  linkFallback: 'link-fallback',
};

@Injectable()
export class EmailRenderer implements OnModuleInit {
  private readonly hbs: typeof Handlebars;
  private readonly contentTemplates = new Map<string, CompiledTemplate>();
  private readonly lang: string;
  private readonly siteUrl: string;
  private readonly platformFooterLinks: Record<
    keyof typeof PLATFORM_FOOTER_PATHS,
    string
  >;
  private locale!: I18nLocale;
  private readonly pluralRules: Intl.PluralRules;
  private layoutTemplate!: CompiledTemplate;
  private platformLogo!: Buffer;

  constructor(private readonly config: ConfigService) {
    this.hbs = Handlebars.create();
    this.lang = this.config.get<IAppConfig>('app')!.locale;
    this.pluralRules = new Intl.PluralRules(
      LANG_TO_INTL_LOCALE[this.lang] ?? 'ru-RU',
    );
    const domain = this.config.get<IFrontendConfig>('frontend')!.domain;
    this.siteUrl = new URL('/', domain).toString();
    this.platformFooterLinks = Object.fromEntries(
      Object.entries(PLATFORM_FOOTER_PATHS).map(([key, path]) => [
        key,
        new URL(path, domain).toString(),
      ]),
    ) as Record<keyof typeof PLATFORM_FOOTER_PATHS, string>;
    this.registerHelpers();
  }

  onModuleInit() {
    const i18nDir = join(
      fileURLToPath(import.meta.url),
      '..',
      '..',
      '..',
      '..',
      '..',
      'shared',
      'i18n',
    );
    const templatesDir = join(
      fileURLToPath(import.meta.url),
      '..',
      'templates',
    );

    this.locale = JSON.parse(
      readFileSync(join(i18nDir, `${this.lang}.json`), 'utf-8'),
    );
    this.layoutTemplate = this.hbs.compile(
      readFileSync(join(templatesDir, 'layout.hbs'), 'utf-8'),
    );
    this.platformLogo = readFileSync(
      join(templatesDir, '..', 'assets', 'klendo-logo.png'),
    );

    for (const [name, file] of Object.entries(PARTIALS))
      this.hbs.registerPartial(
        name,
        readFileSync(
          join(templatesDir, this.lang, 'partials', `${file}.hbs`),
          'utf-8',
        ),
      );
    for (const name of Object.values(EmailTemplate)) {
      const source = readFileSync(
        join(templatesDir, this.lang, `${name}.hbs`),
        'utf-8',
      );
      this.contentTemplates.set(name, this.hbs.compile(source));
    }
  }

  render(
    template: EmailTemplate,
    data: Record<string, unknown>,
  ): RenderedEmail {
    const contentTemplate = this.contentTemplates.get(template);
    if (!contentTemplate)
      throw new Error(`Email template not found: ${template}`);

    const isPlatform = PLATFORM_TEMPLATES.has(template);
    const senderName = isPlatform
      ? 'Klendo'
      : String(data.brandName ?? '').trim();
    if (!senderName)
      throw new Error(`Brand name required for email: ${template}`);
    const logoUrl = isPlatform
      ? 'cid:klendo-logo'
      : typeof data.brandLogoUrl === 'string' &&
          data.brandLogoUrl.startsWith('https://')
        ? data.brandLogoUrl
        : undefined;
    const ctx = {
      ...data,
      locale: this.locale,
      lang: this.lang,
      template,
      buttonColor: isPlatform ? PLATFORM_BUTTON_COLOR : BRAND_BUTTON_COLOR,
    };
    const texts = this.texts(template, data.variant);
    // Without the sender name: the inbox shows it as From.
    const subject = texts.subject ? this.text(texts.subject, ctx) : template;
    const heading = texts.heading ? this.text(texts.heading, ctx) : subject;
    const preheader = texts.preheader ? this.text(texts.preheader, ctx) : null;
    const tone =
      EMAIL_CHIP_TONES[`${template}.${String(data.variant)}`] ??
      EMAIL_CHIP_TONES[template];
    const chip =
      texts.chip && tone
        ? { label: this.text(texts.chip, ctx), ...EMAIL_CHIP_COLORS[tone] }
        : null;
    const contact =
      isPlatform || TEAM_TEMPLATES.has(template)
        ? []
        : [data.locationAddress, data.locationPhone].filter(
            (part): part is string => typeof part === 'string' && part !== '',
          );

    const content = contentTemplate(ctx);
    const html = this.layoutTemplate({
      subject,
      preheader,
      heading,
      chip,
      senderName,
      senderInitial: Array.from(senderName)[0].toUpperCase(),
      logoUrl,
      isPlatform,
      platformTagline: isPlatform || STAFF_NOTIFICATION_TEMPLATES.has(template),
      footerContact: contact.length
        ? [senderName, ...contact].join(' · ')
        : null,
      footerNote: texts.footerNote ?? this.footer(template),
      siteUrl: this.siteUrl,
      footerLinks: isPlatform ? this.platformFooterLinks : null,
      content,
      lang: this.lang,
      locale: this.locale,
    });

    return {
      subject,
      html,
      senderName,
      ...(isPlatform
        ? {
            attachments: [
              {
                filename: 'klendo-logo.png',
                content: this.platformLogo,
                contentType: 'image/png',
                contentDisposition: 'inline' as const,
                cid: 'klendo-logo',
              },
            ],
          }
        : {}),
    };
  }

  /** The footer line about replies, by the sender rule; null keeps the standard "no need to reply". */
  private footer(template: EmailTemplate): string | null {
    const footer = EMAIL_SENDER_RULES[template].footer;
    if (footer === EmailFooter.NO_REPLY) return null;
    const footers = this.locale.email.common.footers as
      Record<string, unknown> | undefined;
    const text = footers?.[footer];
    return typeof text === 'string' ? text : null;
  }

  /** Layout texts of the template, or of its `variant` section when the data names one. */
  private texts(
    template: EmailTemplate,
    variant: unknown,
  ): {
    subject?: string;
    preheader?: string;
    heading?: string;
    chip?: string;
    footerNote?: string;
  } {
    const section = this.locale.email[template] as
      Record<string, unknown> | undefined;
    const own =
      typeof variant === 'string'
        ? (section?.[variant] as Record<string, unknown> | undefined)
        : undefined;
    const pick = (key: string) => {
      const value = own?.[key] ?? section?.[key];
      return typeof value === 'string' ? value : undefined;
    };
    return {
      subject: pick('subject'),
      // The line the inbox shows next to the subject; the body unless it would repeat the subject.
      preheader: pick('preheader') ?? pick('body'),
      heading: pick('heading'),
      chip: pick('chip'),
      footerNote: pick('footerNote'),
    };
  }

  /** Subjects and headings may name booking data, e.g. the visit time. Plain text, escaped by the layout. */
  private text(source: string, ctx: Record<string, unknown>): string {
    return this.hbs.compile(source, { noEscape: true })(ctx);
  }

  private registerHelpers() {
    this.hbs.registerHelper('t', (...rawArgs: unknown[]) => {
      const opts = rawArgs[rawArgs.length - 1] as Handlebars.HelperOptions;
      const keys = rawArgs.slice(0, -1) as string[];
      const locale: I18nLocale = opts.data?.root?.locale;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const value = keys.reduce<any>((node, key) => node?.[key], locale);
      return typeof value === 'string'
        ? new Handlebars.SafeString(value)
        : keys[keys.length - 1];
    });

    // Text of the current template's variant section, else of the template itself; empty when neither has it.
    this.hbs.registerHelper(
      'tv',
      (key: string, opts: Handlebars.HelperOptions) => {
        const root = opts.data?.root ?? {};
        const section = (root.locale as I18nLocale | undefined)?.email[
          root.template
        ] as Record<string, unknown> | undefined;
        const own =
          typeof root.variant === 'string'
            ? (section?.[root.variant] as Record<string, unknown> | undefined)
            : undefined;
        const value = own?.[key] ?? section?.[key];
        return typeof value === 'string' ? value : '';
      },
    );

    this.hbs.registerHelper('eq', (a: unknown, b: unknown) => a === b);

    // For numbers: a zero is a value, unlike in {{#if}}.
    this.hbs.registerHelper('hasValue', (value: unknown) => value != null);

    // A link from parts, e.g. (concat "tel:" phone); the result is escaped where it is printed.
    this.hbs.registerHelper('concat', (...rawArgs: unknown[]) =>
      rawArgs
        .slice(0, -1)
        .map((part) => String(part ?? ''))
        .join(''),
    );

    // "2 файла": the count and its form from "one|few|many".
    this.hbs.registerHelper('plural', (count: unknown, forms: unknown) => {
      const value = Number(count);
      const [one, few, many] = String(forms).split('|');
      const byRule: Partial<Record<Intl.LDMLPluralRule, string>> = {
        one,
        few,
        many,
      };
      const form = byRule[this.pluralRules.select(value)] ?? many;
      return `${value} ${form}`;
    });

    this.hbs.registerHelper('capitalize', (value: unknown) => {
      const text = String(value ?? '');
      return text.charAt(0).toUpperCase() + text.slice(1);
    });

    // "суббота, 14 ноября"; the year only when it is not this year.
    this.hbs.registerHelper('formatVisitDay', (...rawArgs: unknown[]) => {
      const opts = rawArgs[rawArgs.length - 1] as Handlebars.HelperOptions;
      const timezone: string = opts.data?.root?.timezone ?? 'UTC';
      return this.formatDay(rawArgs[0] as string | Date, timezone, true);
    });

    // "21 ноября"
    this.hbs.registerHelper('formatDayMonth', (...rawArgs: unknown[]) => {
      const opts = rawArgs[rawArgs.length - 1] as Handlebars.HelperOptions;
      const timezone: string = opts.data?.root?.timezone ?? 'UTC';
      return this.formatDay(rawArgs[0] as string | Date, timezone, false);
    });

    this.hbs.registerHelper('formatDateTime', (...rawArgs: unknown[]) => {
      const opts = rawArgs[rawArgs.length - 1] as Handlebars.HelperOptions;
      const value = rawArgs[0] as string | Date;
      const timezone: string = opts.data?.root?.timezone ?? 'UTC';
      return this.formatDate(value, timezone, true);
    });

    // "суббота, 14 ноября в 15:00"; `short` gives "сб, …". The year only when it is not this year.
    this.hbs.registerHelper('formatVisit', (...rawArgs: unknown[]) => {
      const opts = rawArgs[rawArgs.length - 1] as Handlebars.HelperOptions;
      const value = rawArgs[0] as string | Date;
      const short = rawArgs.length > 2 && rawArgs[1] === 'short';
      const timezone: string = opts.data?.root?.timezone ?? 'UTC';
      return this.formatVisit(value, timezone, short);
    });

    this.hbs.registerHelper('formatTime', (...rawArgs: unknown[]) => {
      const opts = rawArgs[rawArgs.length - 1] as Handlebars.HelperOptions;
      const value = rawArgs[0] as string | Date;
      const timezone: string = opts.data?.root?.timezone ?? 'UTC';
      return this.formatDate(value, timezone, false, true);
    });
  }

  private formatDay(
    value: string | Date,
    timezone: string,
    weekday: boolean,
  ): string {
    const d = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    const intlLocale = LANG_TO_INTL_LOCALE[this.lang] ?? 'ru-RU';
    const year = (date: Date) =>
      new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        year: 'numeric',
      }).format(date);
    return new Intl.DateTimeFormat(intlLocale, {
      timeZone: timezone,
      ...(weekday && { weekday: 'long' }),
      day: 'numeric',
      month: 'long',
      ...(year(d) !== year(new Date()) && { year: 'numeric' }),
    }).format(d);
  }

  private formatVisit(
    value: string | Date,
    timezone: string,
    short: boolean,
  ): string {
    const d = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    const intlLocale = LANG_TO_INTL_LOCALE[this.lang] ?? 'ru-RU';
    const year = (date: Date) =>
      new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        year: 'numeric',
      }).format(date);
    return new Intl.DateTimeFormat(intlLocale, {
      timeZone: timezone,
      weekday: short ? 'short' : 'long',
      day: 'numeric',
      month: 'long',
      ...(year(d) !== year(new Date()) && { year: 'numeric' }),
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d);
  }

  private formatDate(
    value: string | Date,
    timezone: string,
    withDate = true,
    timeOnly = false,
  ): string {
    const d = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    const intlLocale = LANG_TO_INTL_LOCALE[this.lang] ?? 'ru-RU';
    const options: Intl.DateTimeFormatOptions = {
      timeZone: timezone,
      hour12: false,
    };
    if (timeOnly) {
      options.hour = '2-digit';
      options.minute = '2-digit';
    } else {
      options.day = 'numeric';
      options.month = 'short';
      options.year = 'numeric';
      if (withDate) {
        options.hour = '2-digit';
        options.minute = '2-digit';
      }
    }
    return new Intl.DateTimeFormat(intlLocale, options).format(d);
  }
}
