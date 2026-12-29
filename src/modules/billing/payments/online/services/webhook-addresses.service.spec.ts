import { ConfigService } from '@nestjs/config';
import { FakeOnlineProvider } from '../testing/fake-online-provider.js';
import { WebhookAddresses } from './webhook-addresses.service.js';

describe('WebhookAddresses', () => {
  const provider = new FakeOnlineProvider();
  const at = (publicUrl: string | undefined, providers = [provider]) =>
    new WebhookAddresses(
      { get: () => publicUrl } as unknown as ConfigService,
      providers,
    );

  it('are built from the public address of the API', () => {
    const addresses = at('https://api.example.test/');
    expect(addresses.notify(provider)).toBe(
      'https://api.example.test/public/billing/webhooks/fake',
    );
    expect(addresses.preAuthorize(provider)).toBe(
      'https://api.example.test/public/billing/webhooks/fake/verify',
    );
  });

  it.each([undefined, '', 'api.example.test', 'http://api.example.test'])(
    'no start with online payments and %s',
    (url) => {
      expect(() => at(url)).toThrow('API_PUBLIC_URL');
      expect(() => at(url, [])).not.toThrow();
    },
  );

  it('the computer of a developer may do without https', () => {
    expect(() => at('http://localhost:3000')).not.toThrow();
  });
});
