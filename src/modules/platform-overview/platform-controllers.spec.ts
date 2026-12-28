import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Type } from '@nestjs/common';
import { GUARDS_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { PlatformAdminGuard } from '../auth/guards/platform-admin.guard.js';
import { SessionGuard } from '../auth/guards/session.guard.js';

const MODULES = 'src/modules';
const FILE_SUFFIX = '.controller.ts';
const PANEL_PATH = 'admin/platform';

/** Every controller file that may serve the panel: a new one needs no line here. */
const files = readdirSync(MODULES, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith(FILE_SUFFIX))
  .map((file) => join(MODULES, file))
  .filter((file) => readFileSync(file, 'utf8').includes('platform'));

const routes = (type: Type): string[] => {
  const base = String(Reflect.getMetadata(PATH_METADATA, type));
  const prototype = type.prototype as Record<string, unknown>;
  return [
    base,
    ...Object.getOwnPropertyNames(prototype)
      .map((name) =>
        Reflect.getMetadata(PATH_METADATA, prototype[name] as object),
      )
      .filter((path) => path !== undefined)
      .map((path) => `${base}/${String(path)}`),
  ];
};

describe('controllers of the platform admin panel', () => {
  it('are open to the platform admin only', async () => {
    const panel: Type[] = [];
    for (const file of files) {
      const exported = (await import(
        pathToFileURL(resolve(file)).href
      )) as Record<string, unknown>;
      for (const type of Object.values(exported)) {
        if (typeof type !== 'function') continue;
        if (Reflect.getMetadata(PATH_METADATA, type) === undefined) continue;
        if (routes(type as Type).some((path) => path.startsWith(PANEL_PATH)))
          panel.push(type as Type);
      }
    }

    expect(panel.length).toBeGreaterThanOrEqual(6);
    const unguarded = panel.filter((type) => {
      const guards: unknown[] =
        Reflect.getMetadata(GUARDS_METADATA, type) ?? [];
      return ![JwtAuthGuard, SessionGuard, PlatformAdminGuard].every(
        (guard, index) => guards[index] === guard,
      );
    });
    expect(unguarded.map((type) => type.name)).toEqual([]);
  }, 60_000);
});
