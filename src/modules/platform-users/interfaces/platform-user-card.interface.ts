import { PlatformUserListItem } from './platform-user-list-item.interface.js';

export interface PlatformUserCard extends PlatformUserListItem {
  telegram: { connected: boolean; lastUsedAt: Date | null };
  ai: { connected: boolean; lastUsedAt: Date | null };
}
