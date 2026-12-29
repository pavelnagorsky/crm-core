import { KeyObject } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isProductionDomain } from '../../../../../../config/production-domain.js';
import { BepaidSettings } from '../interfaces/bepaid-settings.interface.js';
import { parseBepaidPublicKey } from '../mapping/bepaid-public-key.js';

/** The shop that sells and the one before it: money taken there is still checked and returned there. */
const SELLING = 'BEPAID';
const SHOPS = [SELLING, 'BEPAID_PREVIOUS'];

/**
 * Keys of our shops, read here and not in `configuration.ts`: the name of a provider stays in its folder.
 * None of a shop: there is no such shop. Some: a mistake that must not look like «off».
 */
@Injectable()
export class BepaidConfig {
  readonly shops: BepaidSettings[];

  constructor(private readonly config: ConfigService) {
    this.shops = SHOPS.flatMap((shop) => this.shop(shop) ?? []);
  }

  private shop(prefix: string): BepaidSettings | null {
    const names = ['SHOP_ID', 'SECRET_KEY', 'PUBLIC_KEY', 'TEST_MODE'].map(
      (name) => `${prefix}_${name}`,
    );
    const missing = names.filter((name) => !this.read(name));
    if (missing.length === names.length) return null;
    if (missing.length)
      throw new Error(`bePaid is not set up: no ${missing.join(', ')}`);
    const [shopId, secretKey, key, testMode] = names.map(this.read);
    if (!['true', 'false'].includes(testMode))
      throw new Error(`${names[3]} must be true or false`);
    const isTest = testMode === 'true';
    if (isTest && isProductionDomain(this.read('DOMAIN')))
      throw new Error(`${names[3]} is on in production`);
    return {
      shopId,
      secretKey,
      publicKey: publicKey(names[2], key),
      isTest,
      sells: prefix === SELLING,
    };
  }

  private readonly read = (name: string): string =>
    this.config.get<string>(name)?.trim() ?? '';
}

function publicKey(name: string, value: string): KeyObject {
  try {
    return parseBepaidPublicKey(value);
  } catch {
    // The reason is dropped: it may quote the key.
    throw new Error(`${name} is not a public key`);
  }
}
