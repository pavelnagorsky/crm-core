/** Claims of an MCP access token besides `aud`, `iss`, `iat` and `exp`. */
export interface McpAccessTokenPayload {
  sub: string;
  /** Connection id. */
  cid: string;
}
