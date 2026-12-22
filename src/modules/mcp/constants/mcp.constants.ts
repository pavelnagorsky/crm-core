/** Every tool answers this while the brand's subscription is not paid (enforcement on). */
export const BRAND_BLOCKED_TEXT =
  'Работа салона в Klendo остановлена: подписка не оплачена. Продлить можно в кабинете, раздел «Подписка».';

/** Tools whose call cannot be undone: the client asks the person first. */
export const DESTRUCTIVE_TOOLS: ReadonlySet<string> = new Set([
  'cancel_booking',
  'unblock_time',
  'api_call',
]);

export const MCP_SERVER_INFO = {
  name: 'klendo',
  title: 'Klendo',
  version: '1.0.0',
};
