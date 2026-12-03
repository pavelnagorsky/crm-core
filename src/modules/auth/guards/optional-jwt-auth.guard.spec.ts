import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import { OptionalJwtAuthGuard } from './optional-jwt-auth.guard.js';
import { SessionGuard } from './session.guard.js';

function context(authorization?: string): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ headers: { authorization } }),
    }),
  } as ExecutionContext;
}

describe('OptionalJwtAuthGuard', () => {
  afterEach(() => vi.restoreAllMocks());

  function setup() {
    const sessionGuard = {
      canActivate: vi.fn().mockResolvedValue(true),
    };
    return {
      sessionGuard,
      guard: new OptionalJwtAuthGuard(sessionGuard as unknown as SessionGuard),
    };
  }

  it('lets guests through without validating anything', async () => {
    const jwt = vi.spyOn(JwtAuthGuard.prototype, 'canActivate');
    const { guard, sessionGuard } = setup();
    await expect(guard.canActivate(context())).resolves.toBe(true);
    expect(jwt).not.toHaveBeenCalled();
    expect(sessionGuard.canActivate).not.toHaveBeenCalled();
  });

  it('rejects a present but invalid token instead of downgrading to guest', async () => {
    vi.spyOn(JwtAuthGuard.prototype, 'canActivate').mockRejectedValue(
      new UnauthorizedException(),
    );
    const { guard, sessionGuard } = setup();
    await expect(guard.canActivate(context('Bearer bad'))).rejects.toThrow(
      UnauthorizedException,
    );
    expect(sessionGuard.canActivate).not.toHaveBeenCalled();
  });

  it('checks the session after a valid token', async () => {
    vi.spyOn(JwtAuthGuard.prototype, 'canActivate').mockResolvedValue(true);
    const { guard, sessionGuard } = setup();
    await expect(guard.canActivate(context('Bearer ok'))).resolves.toBe(true);
    expect(sessionGuard.canActivate).toHaveBeenCalled();
  });
});
