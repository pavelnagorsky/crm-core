import { KeyObject } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isProductionDomain } from '../../../../../../config/production-domain.js';
import { BepaidSettings } from '../interfaces/bepaid-settings.interface.js';
import { parseBepaidPublicKey } from '../mapping/bepaid-public-key.js';

/**
 * Keys of our shop, read here and not in `configuration.ts`: the name of a provider stays in its folder.
 * None of them: bePaid is off. Some: a mistake that must not look like «off».
 */
@Injectable()
export class BepaidConfig {
  readonly values: BepaidSettings | null;

  constructor(config: ConfigService) {
    const read = (name: string) => config.get<string>(name)?.trim() || null;
    const own = {
      BEPAID_SHOP_ID: read('BEPAID_SHOP_ID'),
      BEPAID_SECRET_KEY: read('BEPAID_SECRET_KEY'),
      BEPAID_PUBLIC_KEY: read('BEPAID_PUBLIC_KEY'),
      BEPAID_TEST_MODE: read('BEPAID_TEST_MODE'),
    };
    const missing = Object.entries(own).flatMap(([name, value]) =>
      value ? [] : [name],
    );
    if (missing.length === Object.keys(own).length) {
      this.values = null;
      return;
    }
    if (missing.length)
      throw new Error(`bePaid is not set up: no ${missing.join(', ')}`);
    if (!['true', 'false'].includes(own.BEPAID_TEST_MODE!))
      throw new Error('BEPAID_TEST_MODE must be true or false');
    const isTest = own.BEPAID_TEST_MODE === 'true';
    if (isTest && isProductionDomain(read('DOMAIN') ?? ''))
      throw new Error('BEPAID_TEST_MODE is on in production');
    this.values = {
      shopId: own.BEPAID_SHOP_ID!,
      secretKey: own.BEPAID_SECRET_KEY!,
      publicKey: publicKey(own.BEPAID_PUBLIC_KEY!),
      isTest,
    };
  }
}

function publicKey(value: string): KeyObject {
  try {
    return parseBepaidPublicKey(value);
  } catch {
    // The reason is dropped: it may quote the key.
    throw new Error('BEPAID_PUBLIC_KEY is not a public key');
  }
}
