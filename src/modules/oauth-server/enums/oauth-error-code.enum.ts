/** Error codes of OAuth 2.1 (RFC 6749, 7591, 8707) answers. */
export enum OAuthErrorCode {
  INVALID_REQUEST = 'invalid_request',
  INVALID_CLIENT = 'invalid_client',
  INVALID_GRANT = 'invalid_grant',
  UNSUPPORTED_GRANT_TYPE = 'unsupported_grant_type',
  UNSUPPORTED_RESPONSE_TYPE = 'unsupported_response_type',
  INVALID_TARGET = 'invalid_target',
  ACCESS_DENIED = 'access_denied',
  SERVER_ERROR = 'server_error',
  INVALID_REDIRECT_URI = 'invalid_redirect_uri',
  INVALID_CLIENT_METADATA = 'invalid_client_metadata',
}
