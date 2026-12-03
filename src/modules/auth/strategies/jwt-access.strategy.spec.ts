import { ConfigService } from '@nestjs/config';
import { tokenPayload } from '../testing/factories/token-payload.factory.js';
import { JwtAccessStrategy } from './jwt-access.strategy.js';

describe('JwtAccessStrategy', () => {
  const strategy = new JwtAccessStrategy({
    get: () => ({ accessTokenSecret: 'test-secret' }),
  } as unknown as ConfigService);

  it('passes the verified payload on; access is resolved later by SessionGuard', () => {
    const token = tokenPayload();
    expect(strategy.validate(token)).toBe(token);
  });
});
