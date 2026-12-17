import { Injectable, OnModuleInit } from '@nestjs/common';
import type { AuditLog, BusinessType } from '@prisma/client';
import { format, isValid } from 'date-fns';
import { ru as dateFnsRu, type Locale as DateFnsLocale } from 'date-fns/locale';
import { readFileSync } from 'fs';
import Handlebars from 'handlebars';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { productUnitLabelOf } from '../../../shared/i18n/product-unit-label.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { I18nLocale } from '../../../shared/interfaces/i18n-locale.interface.js';
import { AuditEntity } from '../enums/audit-entity.enum.js';
import { AuditEvent } from '../enums/audit-event.enum.js';
import { AUDIT_FIELD_I18N, AUDIT_FIELD_TYPES } from '../fields/index.js';
import { businessTypeEntry } from '../../location/rules/business-type.rules.js';
import type { AuditRenderRoot as RenderRoot } from '../interfaces/audit-render-root.interface.js';

type CompiledTemplate = Handlebars.TemplateDelegate;

const DATE_FNS_LOCALES: Record<string, object> = {
  ru: dateFnsRu,
};

const SUPPORTED_LANGS = ['ru'] as const;

const MONEY_FIELDS = new Set([
  'price',
  'customPrice',
  'fixedPrice',
  'retailPrice',
  'fixedSalaryAmount',
  'hourlyRate',
]);

/** Empty value in a stored change (the "from" of a new field). */
const EMPTY_MARK = '—';
const EMPTY = '-';
const DATE_TIME = 'd MMM yyyy, HH:mm';

@Injectable()
export class AuditRenderer implements OnModuleInit {
  private readonly hbs: typeof Handlebars;
  private readonly templates = new Map<string, CompiledTemplate>();
  private readonly locales = new Map<string, I18nLocale>();

  constructor() {
    // Create an isolated Handlebars environment so helpers don't pollute the
    // global singleton and don't re-register on hot-reload restarts.
    this.hbs = Handlebars.create();
    this.registerHelpers();
  }

  onModuleInit() {
    const i18nDir = join(
      fileURLToPath(import.meta.url),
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
      '..',
      'templates',
    );

    for (const lang of SUPPORTED_LANGS) {
      const locale = JSON.parse(
        readFileSync(join(i18nDir, `${lang}.json`), 'utf-8'),
      ) as I18nLocale;
      this.assertEventTitles(locale, lang);
      this.locales.set(lang, locale);

      for (const entity of Object.values(AuditEntity)) {
        const source = readFileSync(
          join(templatesDir, lang, `${entity.toLowerCase()}.hbs`),
          'utf-8',
        );
        this.templates.set(`${lang}:${entity}`, this.hbs.compile(source));
      }
    }
  }

  /** A promotion rule event has its own title under `<EVENT>_PROMOTION` (payload.kind). */
  eventTitle(eventType: string, lang = 'ru', payload?: unknown): string {
    const resolvedLang = this.locales.has(lang) ? lang : 'ru';
    const titles = this.locales.get(resolvedLang)?.auditEvent;
    const kind =
      payload && typeof payload === 'object'
        ? (payload as { kind?: unknown }).kind
        : undefined;
    const title =
      (kind === 'PROMOTION' ? titles?.[`${eventType}_PROMOTION`] : undefined) ??
      titles?.[eventType];
    return typeof title === 'string' && title ? title : eventType;
  }

  /** `timezone` is the clock of the log's location: instants in the text are its wall time. */
  render(log: AuditLog, lang = 'ru', timezone: string | null = null): string {
    const resolvedLang = this.locales.has(lang) ? lang : 'ru';
    const template = this.templates.get(`${resolvedLang}:${log.entityType}`);
    const locale = this.locales.get(resolvedLang)!;
    if (!template) return '';
    return template({
      entityType: log.entityType,
      eventType: log.eventType,
      actorName: log.actorName,
      actorRole: log.actorRole,
      payload: this.normalizePayload(log.payload),
      locale,
      lang: resolvedLang,
      timezone: timezone ?? 'UTC',
    }).trim();
  }

  private assertEventTitles(locale: I18nLocale, lang: string) {
    for (const eventType of Object.values(AuditEvent)) {
      const title = locale.auditEvent?.[eventType];
      if (typeof title !== 'string' || !title) {
        throw new Error(`Missing audit event title for ${eventType} (${lang})`);
      }
    }
  }

  private registerHelpers() {
    this.hbs.registerHelper('isArray', Array.isArray);
    this.hbs.registerHelper('eq', (a: unknown, b: unknown) => a === b);
    this.hbs.registerHelper('or', (...rawArgs: unknown[]) =>
      rawArgs.slice(0, -1).some((value) => value === true),
    );

    // All helpers read locale/lang from @root so they work correctly inside {{#each}} blocks
    this.hbs.registerHelper('t', (...rawArgs: unknown[]) => {
      const opts = rawArgs[rawArgs.length - 1] as Handlebars.HelperOptions;
      const keys = rawArgs.slice(0, -1) as string[];
      const locale: I18nLocale = opts.data?.root?.locale;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const value = keys.reduce<any>((node, key) => node?.[key], locale);
      return typeof value === 'string'
        ? value
        : keys[0] === 'fields'
          ? (locale.fields.AUDIT?.[keys[keys.length - 1]] ??
            keys[keys.length - 1])
          : keys[keys.length - 1];
    });

    this.hbs.registerHelper('formatValue', (...rawArgs: unknown[]) => {
      const opts = rawArgs[rawArgs.length - 1] as Handlebars.HelperOptions;
      const field = String(rawArgs[0] ?? '');
      const value = rawArgs[1] == null ? '' : String(rawArgs[1]);
      if (!value || value === EMPTY_MARK) return EMPTY;
      // Business type labels live in the registry of the location module, not in the locale.
      if (field === 'businessType')
        return (
          businessTypeEntry(value as BusinessType)?.label ?? value
        );
      const locale = opts.data?.root?.locale as
        Record<string, unknown> | undefined;
      const entityType = opts.data?.root?.entityType;
      const dictionaryName =
        field === 'status' &&
        (entityType === 'BOOKING_PAGE' || entityType === 'BOOKING_WIDGET')
          ? 'bookingChannelStatus'
          : field === 'status' && entityType === 'REVIEW'
            ? 'reviewStatus'
            : AUDIT_FIELD_I18N[field];
      const dictionary = dictionaryName ? locale?.[dictionaryName] : undefined;
      if (dictionaryName === 'productUnit') {
        return productUnitLabelOf(
          dictionary as I18nLocale['productUnit'] | undefined,
          value,
        );
      }
      if (dictionary && typeof dictionary === 'object') {
        const translated = (dictionary as Record<string, unknown>)[value];
        if (typeof translated === 'string') return translated;
      }
      const root = opts.data?.root as RenderRoot;
      const type = AUDIT_FIELD_TYPES[field];
      if (type === 'date')
        return this.formatStored(value, 'd MMM yyyy', root.lang);
      if (type === 'walltime')
        return this.formatStored(value, DATE_TIME, root.lang);
      if (type === 'datetime')
        return this.formatInstant(value, DATE_TIME, root.lang, root.timezone);
      if (MONEY_FIELDS.has(field)) return this.formatMoney(value, root);
      return value;
    });

    // "8 дек. 2026, 11:00-11:55"; the end gets its own date when it falls on another day.
    this.hbs.registerHelper('formatPeriod', (...rawArgs: unknown[]) => {
      const opts = rawArgs[rawArgs.length - 1] as Handlebars.HelperOptions;
      const [from, to] = rawArgs as [string, string];
      const { lang, timezone } = opts.data?.root as RenderRoot;
      const at = (value: string, pattern: string) =>
        this.formatInstant(value, pattern, lang, timezone);
      if (!to) return at(from, DATE_TIME);
      return at(from, 'yyyy-MM-dd') === at(to, 'yyyy-MM-dd')
        ? `${at(from, DATE_TIME)}-${at(to, 'HH:mm')}`
        : `${at(from, DATE_TIME)} - ${at(to, DATE_TIME)}`;
    });

    // Calendar days "YYYY-MM-DD": "10 ноября", "с 1 по 31 декабря", "с 28 ноября по 3 декабря";
    // the year only when the range crosses one.
    this.hbs.registerHelper('formatDays', (...rawArgs: unknown[]) => {
      const opts = rawArgs[rawArgs.length - 1] as Handlebars.HelperOptions;
      const [from, to] = rawArgs.slice(0, -1).map((value) =>
        value == null ? '' : String(value),
      );
      const { lang } = opts.data?.root as RenderRoot;
      const day = (value: string, pattern: string) =>
        this.formatStored(value, pattern, lang);
      if (!to || to === from) return day(from, 'd MMMM');
      if (from.slice(0, 7) === to.slice(0, 7))
        return `с ${day(from, 'd')} по ${day(to, 'd MMMM')}`;
      const pattern =
        from.slice(0, 4) === to.slice(0, 4) ? 'd MMMM' : 'd MMMM yyyy';
      return `с ${day(from, pattern)} по ${day(to, pattern)}`;
    });

    // "28,00 BYN" in the currency of the log.
    this.hbs.registerHelper('money', (...rawArgs: unknown[]) => {
      const opts = rawArgs[rawArgs.length - 1] as Handlebars.HelperOptions;
      const value = rawArgs[0];
      if (value == null || value === '') return EMPTY;
      return this.formatMoney(String(value), opts.data?.root as RenderRoot);
    });
  }

  private normalizePayload(payload: unknown): unknown {
    if (!payload || typeof payload !== 'object') return payload;
    const body = payload as { changes?: Array<Record<string, unknown>> };
    if (!Array.isArray(body.changes)) return payload;
    return {
      ...body,
      changes: body.changes.map((change) => ({
        ...change,
        field: String(change.field ?? change.key ?? ''),
      })),
    };
  }

  /** An instant on the wall clock of `timezone`, whatever the server zone is. */
  private formatInstant(
    iso: string,
    pattern: string,
    lang: string,
    timezone: string,
  ): string {
    const d = new Date(iso);
    if (!isValid(d)) return iso;
    const p = TimeUtils.toZonedParts(d, timezone);
    const wall = new Date(p.year, p.month - 1, p.day, p.hour, p.minute);
    return format(wall, pattern, { locale: this.dateLocale(lang) });
  }

  /** A calendar day or a wall time stored without a zone: shown as stored, whatever the server zone. */
  private formatStored(value: string, pattern: string, lang: string): string {
    const d = new Date(value);
    if (!isValid(d)) return value;
    const wall = new Date(
      d.getUTCFullYear(),
      d.getUTCMonth(),
      d.getUTCDate(),
      d.getUTCHours(),
      d.getUTCMinutes(),
    );
    return format(wall, pattern, { locale: this.dateLocale(lang) });
  }

  /**
   * Staff text: always two digits ("28,00 BYN"). A per-item price keeps its label
   * ("Окрашивание: 60,00 BYN"); a value without a currency stays as is.
   */
  private formatMoney(value: string, root: RenderRoot): string {
    const currency = (root.payload as { currency?: string } | undefined)
      ?.currency;
    const match = /^(.*?)(-?\d+(?:\.\d+)?)$/.exec(value);
    return currency && match
      ? `${match[1]}${MoneyUtils.formatCurrency(match[2], currency)}`
      : value;
  }

  private dateLocale(lang: string): DateFnsLocale {
    return (DATE_FNS_LOCALES[lang] ?? dateFnsRu) as DateFnsLocale;
  }
}
