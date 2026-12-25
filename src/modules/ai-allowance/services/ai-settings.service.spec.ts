import { ConfigService } from '@nestjs/config';
import { AiSettings } from './ai-settings.service.js';

const settings = (ai?: object) =>
  new AiSettings({ get: () => ai } as unknown as ConfigService);

const full = { baseUrl: 'https://ai.test', apiKey: 'key', model: 'model' };

describe('AiSettings', () => {
  it('is on with an address, a key and a model', () => {
    expect(settings(full)).toMatchObject({ enabled: true, config: full });
  });

  it.each(['baseUrl', 'apiKey', 'model'])('is off without %s', (name) => {
    expect(settings({ ...full, [name]: '' })).toMatchObject({
      enabled: false,
      config: null,
    });
  });

  it('is off without the settings at all', () => {
    expect(settings().enabled).toBe(false);
  });
});
