import { ForbiddenException, HttpStatus } from '@nestjs/common';
import { AiAccessLevel, BusinessRole, UserRole } from '@prisma/client';
import { z } from 'zod';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read, Write } from '../../access/utils/permission.js';
import { tokenPayload } from '../../auth/testing/factories/token-payload.factory.js';
import { narrowClaims } from '../../oauth-server/utils/narrow-claims.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { MemorySlidingWindowStore } from '../../../shared/rate-limit/stores/memory-sliding-window.store.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { ToolAudience } from '../enums/tool-audience.enum.js';
import { ToolKind } from '../enums/tool-kind.enum.js';
import { ToolLocations } from '../enums/tool-locations.enum.js';
import { locationIdInput } from '../inputs/common.inputs.js';
import { AssistantTool } from '../interfaces/assistant-tool.interface.js';
import { ToolContext } from '../interfaces/tool-context.interface.js';
import { ToolPreview } from '../interfaces/tool-preview.interface.js';
import { toolText } from '../utils/tool-result.js';
import { ToolExecutor } from './tool-executor.service.js';
import { ToolRateLimiter } from './tool-rate-limiter.service.js';

const LOC_1 = '00000000-0000-4000-8000-000000000001';
const LOC_2 = '00000000-0000-4000-8000-000000000002';
const LOC_X = '00000000-0000-4000-8000-000000000009';

function tool(overrides: Partial<AssistantTool> = {}): AssistantTool {
  return {
    name: 'read_bookings',
    description: 'test',
    input: z.object({ location_id: locationIdInput }),
    audience: ToolAudience.SALON,
    kind: ToolKind.READ,
    permissions: [[Read(Claim.BOOKING), Read(Claim.BOOKING_OWN)]],
    run: vi.fn(async (_input, ctx) => toolText(`ok ${ctx.location?.id}`)),
    ...overrides,
  };
}

function context(
  locationIds = [LOC_1],
  level: AiAccessLevel = AiAccessLevel.READ,
): ToolContext {
  const owner = tokenPayload(BusinessRole.OWNER, LOC_1);
  owner.locationMemberships.push({
    locationId: LOC_2,
    brandId: 'brand-1',
    role: BusinessRole.OWNER,
  });
  const full = {
    ...owner,
    permissions: {
      ...owner.permissions,
      [`L:${LOC_2}`]: owner.permissions?.[`L:${LOC_1}`],
    },
  } as typeof owner;
  return {
    user: narrowClaims(full, { brandId: 'brand-1', locationIds, level }),
    callerId: 'conn-1',
    connectionId: 'conn-1',
    audiences: [ToolAudience.SALON],
    level,
    clientName: 'Claude',
    brandId: 'brand-1',
    locationIds,
    now: new Date('2026-12-22T10:00:00Z'),
  };
}

function setup(tools: AssistantTool[]) {
  const locations = {
    findById: vi.fn(async (id: string) => ({ id, timezone: 'Europe/Minsk' })),
  };
  const log = { record: vi.fn() };
  const store = new MemorySlidingWindowStore();
  const executor = new ToolExecutor(
    tools,
    locations as never,
    new ToolRateLimiter(store),
    log as never,
  );
  return { executor, log, store };
}

describe('ToolExecutor', () => {
  it('runs a tool in the only location and logs the call', async () => {
    const { executor, log } = setup([tool()]);
    const result = await executor.execute('read_bookings', {}, context());
    expect(result).toEqual({ text: `ok ${LOC_1}` });
    expect(log.record).toHaveBeenCalledWith(
      expect.objectContaining({
        tool: 'read_bookings',
        ok: true,
        brandId: 'brand-1',
        clientName: 'Claude',
      }),
    );
  });

  it('hides write tools from a READ connection and refuses them', async () => {
    const write = tool({ name: 'cancel', kind: ToolKind.WRITE });
    const { executor } = setup([write]);
    expect(executor.visible(context())).toEqual([]);
    const result = await executor.execute('cancel', {}, context());
    expect(result.isError).toBe(true);
    expect(write.run).not.toHaveBeenCalled();
  });

  it('shows platform tools only to a live admin on a PLATFORM connection', () => {
    const platform = tool({
      name: 'api_search',
      audience: ToolAudience.PLATFORM,
      permissions: [],
    });
    const { executor } = setup([platform]);
    expect(executor.visible(context())).toEqual([]);
    const ctx: ToolContext = {
      ...context([]),
      audiences: [ToolAudience.PLATFORM],
      level: AiAccessLevel.WRITE,
      brandId: undefined,
      user: { ...tokenPayload(), role: UserRole.ADMIN },
    };
    expect(executor.visible(ctx)).toEqual([platform]);
    expect(
      executor.visible({ ...ctx, user: { ...ctx.user, role: UserRole.USER } }),
    ).toEqual([]);
  });

  it('answers invalid input field by field in Russian', async () => {
    const { executor } = setup([tool()]);
    const result = await executor.execute(
      'read_bookings',
      { location_id: 'nope' },
      context(),
    );
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/^Неверные параметры\. location_id: /);
    expect(result.text).not.toMatch(/Invalid/);
  });

  it('refuses a location outside the connection', async () => {
    const { executor } = setup([tool()]);
    const result = await executor.execute(
      'read_bookings',
      { location_id: LOC_X },
      context(),
    );
    expect(result).toMatchObject({
      isError: true,
      forPerson: 'Нет доступа к этому филиалу.',
      errorCode: 'LOCATION_NOT_CONNECTED',
    });
  });

  it('asks for a location when the connection has several', async () => {
    const { executor } = setup([tool()]);
    const result = await executor.execute(
      'read_bookings',
      {},
      context([LOC_1, LOC_2]),
    );
    expect(result.errorCode).toBe('LOCATION_REQUIRED');
  });

  it('lets a MANY tool run without a location', async () => {
    const many = tool({
      locations: ToolLocations.MANY,
      permissions: [Read(Claim.LOCATION)],
    });
    const { executor } = setup([many]);
    const result = await executor.execute(
      'read_bookings',
      {},
      context([LOC_1, LOC_2]),
    );
    expect(result.text).toBe('ok undefined');
  });

  it('passes the connected locations where the permissions hold', async () => {
    const many = tool({
      locations: ToolLocations.MANY,
      permissions: [Read(Claim.LOCATION)],
    });
    const { executor } = setup([many]);
    const ctx = context([LOC_1, LOC_2]);
    const user = {
      ...ctx.user,
      permissions: { ...ctx.user.permissions, [`L:${LOC_2}`]: {} },
    };
    await executor.execute('read_bookings', {}, { ...ctx, user });
    expect(many.run).toHaveBeenCalledWith(
      {},
      expect.objectContaining({ readableLocationIds: [LOC_1] }),
    );
  });

  it('refuses without permissions', async () => {
    const strict = tool({ permissions: [Write(Claim.BOOKING)] });
    const { executor } = setup([strict]);
    const result = await executor.execute('read_bookings', {}, context());
    expect(result.errorCode).toBe('FORBIDDEN');
    expect(strict.run).not.toHaveBeenCalled();
  });

  it('stops at 60 calls a minute per connection', async () => {
    const { executor } = setup([tool()]);
    const ctx = context();
    for (let i = 0; i < 60; i++)
      expect(
        (await executor.execute('read_bookings', {}, ctx)).isError,
      ).toBeUndefined();
    const result = await executor.execute('read_bookings', {}, ctx);
    expect(result.errorCode).toBe('RATE_LIMITED');
  });

  it('stops at the daily limit of a tool', async () => {
    const { executor } = setup([tool({ dailyLimit: 2 })]);
    const ctx = context();
    await executor.execute('read_bookings', {}, ctx);
    await executor.execute('read_bookings', {}, ctx);
    const result = await executor.execute('read_bookings', {}, ctx);
    expect(result.text).toMatch(/лимит этого инструмента/);
  });

  it.each([
    [
      new AppException(
        ErrorCode.LOCATION_FEATURE_DISABLED,
        HttpStatus.CONFLICT,
      ),
      'LOCATION_FEATURE_DISABLED',
      /раздел выключен/,
    ],
    [new ForbiddenException(), 'FORBIDDEN', /Нет прав/],
    [new Error('boom'), 'INTERNAL', /Не получилось/],
  ])('translates %s', async (error, code, text) => {
    const failing = tool({
      run: vi.fn(async () => {
        throw error;
      }),
    });
    const { executor, log } = setup([failing]);
    const result = await executor.execute('read_bookings', {}, context());
    expect(result).toMatchObject({ isError: true, errorCode: code });
    expect(result.text).toMatch(text);
    expect(result.text).not.toMatch(/boom/);
    expect(log.record).toHaveBeenCalledWith(
      expect.objectContaining({ ok: false, errorCode: code }),
    );
  });

  describe('preview', () => {
    const shown = { titles: { ask: 'Записать?' } } as ToolPreview;
    const action = (preview: AssistantTool['preview']) =>
      tool({ kind: ToolKind.WRITE, preview, run: vi.fn() });
    const write = (locationIds = [LOC_1]) =>
      context(locationIds, AiAccessLevel.WRITE);

    it('does nothing, does not log and gives the full input', async () => {
      const asked = action(vi.fn(async () => ({ preview: shown })));
      const { executor, log } = setup([asked]);
      expect(await executor.preview('read_bookings', {}, write())).toEqual({
        preview: shown,
        input: { location_id: LOC_1 },
      });
      expect(asked.run).not.toHaveBeenCalled();
      expect(log.record).not.toHaveBeenCalled();
    });

    it('checks the same things as the call', async () => {
      const preview = vi.fn(async () => ({ preview: shown }));
      const { executor } = setup([action(preview)]);
      const codes = await Promise.all(
        [
          [{}, context()] as const,
          [{ location_id: 'x' }, write()] as const,
          [{ location_id: LOC_X }, write()] as const,
          [{}, write([LOC_1, LOC_2])] as const,
        ].map(async ([input, ctx]) => {
          const result = await executor.preview('read_bookings', input, ctx);
          return 'refusal' in result ? result.refusal.errorCode : 'passed';
        }),
      );
      expect(codes).toEqual([
        'UNKNOWN_TOOL',
        'INVALID_INPUT',
        'LOCATION_NOT_CONNECTED',
        'LOCATION_REQUIRED',
      ]);
      expect(preview).not.toHaveBeenCalled();
    });

    it('knows no action without a preview', async () => {
      const { executor } = setup([tool({ kind: ToolKind.WRITE })]);
      expect(
        await executor.preview('read_bookings', {}, write()),
      ).toMatchObject({ refusal: { errorCode: 'UNKNOWN_TOOL' } });
    });

    it('translates an error of the check', async () => {
      const { executor } = setup([
        action(async () => {
          throw new ForbiddenException();
        }),
      ]);
      expect(
        await executor.preview('read_bookings', {}, write()),
      ).toMatchObject({ refusal: { errorCode: 'FORBIDDEN' } });
    });
  });
});
