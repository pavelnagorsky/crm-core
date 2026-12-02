export const SMS_TIMEOUT_MS = 8_000;

/** The request never reached the provider, so nothing was sent. */
export const SMS_NOT_CONNECTED = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'UND_ERR_CONNECT_TIMEOUT',
]);

/** The network error code of a failed fetch, or its name (TimeoutError). */
export function smsNetworkCode(error: unknown): string {
  const { name, cause } = error as {
    name?: string;
    cause?: { code?: string };
  };
  return cause?.code ?? name ?? 'unknown';
}
