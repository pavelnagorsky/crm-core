/**
 * `MCP_ACCESS_TOKEN_SECRET`, the secret of MCP access tokens. It must be set and differ from the cabinet's
 * `ACCESS_TOKEN_SECRET`: with one secret a leak of either kind of token key signs both. Checked at startup.
 */
export function mcpAccessTokenSecret(
  value: string | undefined,
  cabinetSecret: string | undefined,
): string {
  const secret = value?.trim() ?? '';
  if (!secret)
    throw new Error(
      'MCP_ACCESS_TOKEN_SECRET is required: a random secret of its own (openssl rand -base64 32)',
    );
  if (secret === cabinetSecret?.trim())
    throw new Error(
      'MCP_ACCESS_TOKEN_SECRET must differ from ACCESS_TOKEN_SECRET',
    );
  return secret;
}
