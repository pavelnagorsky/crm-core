/** Russian answers for domain error codes that the insights tools meet, each with the next step. */
export const INSIGHTS_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  DASHBOARD_CUSTOM_RANGE_INVALID:
    'Неверный период: первый день позже последнего. Укажите from не позже to.',
  DASHBOARD_CUSTOM_RANGE_REQUIRED:
    'Для period=custom нужны from и to в формате ГГГГ-ММ-ДД.',
  FINANCE_SUMMARY_RANGE_TOO_LONG:
    'Деньги по способам оплаты считаются за период до 62 дней. Возьмите период короче, например last_30_days.',
  PAYROLL_PERIOD_DATES_INVALID:
    'Неверный период: первый день позже последнего. Укажите from не позже to.',
};
