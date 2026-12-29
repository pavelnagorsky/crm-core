import { KeyObject } from 'node:crypto';

export interface BepaidSettings {
  shopId: string;
  secretKey: string;
  /** Checks notifications; every shop has its own. */
  publicKey: KeyObject;
  isTest: boolean;
  /** False: only finishes what it has begun. */
  sells: boolean;
}
