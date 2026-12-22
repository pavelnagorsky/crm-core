import { LocaleService } from '../../../shared/i18n/locale.service.js';

/** The real Russian texts of the locale files. */
export function testLocale(): LocaleService {
  const locale = new LocaleService();
  locale.onModuleInit();
  return locale;
}
