import { ManagedTokenStatus } from '../enums/managed-token-status.enum.js';

export type ManagedTokenAnswer =
  | { status: ManagedTokenStatus.OK; token: string }
  | { status: ManagedTokenStatus.GONE | ManagedTokenStatus.RETRY };
