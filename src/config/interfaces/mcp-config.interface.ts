export interface IMcpConfig {
  /** Public address of the MCP server without a trailing slash: issuer, resource and token audience. */
  publicUrl: string;
  accessTokenSecret: string;
}
