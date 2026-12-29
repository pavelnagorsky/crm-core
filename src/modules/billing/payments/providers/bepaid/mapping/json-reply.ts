import { ProviderReply } from '../../../online/interfaces/provider-reply.interface.js';

export function jsonReply(status: number, body: object): ProviderReply {
  return {
    status,
    body: JSON.stringify(body),
    contentType: 'application/json',
  };
}
