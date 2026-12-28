import { Injectable } from '@nestjs/common';
import { KeyCount } from '../interfaces/key-count.interface.js';
import { PlatformUserFilter } from '../interfaces/platform-user-filter.interface.js';
import { PlatformUserQueries } from '../queries/platform-user.queries.js';

/** Numbers of registrations for the analytics; `PlatformUsersService.search` lists the people behind each of them. */
@Injectable()
export class PlatformRegistrationsService {
  constructor(private readonly queries: PlatformUserQueries) {}

  count(filter: PlatformUserFilter): Promise<number> {
    return this.queries.count(filter);
  }

  /** By `TrafficSource`, `INVITED` or `NO_DATA`; a key without people is absent. */
  countByOrigin(filter: PlatformUserFilter): Promise<KeyCount[]> {
    return this.queries.countByOrigin(filter);
  }

  /** By `SignUpMethod` or `NO_DATA`. */
  countByMethod(filter: PlatformUserFilter): Promise<KeyCount[]> {
    return this.queries.countByMethod(filter);
  }

  firstCreatedAt(filter: PlatformUserFilter): Promise<Date | null> {
    return this.queries.firstCreatedAt(filter);
  }

  /** Which of these people pass the filter. */
  among(filter: PlatformUserFilter, ids: string[]): Promise<string[]> {
    return this.queries.among(filter, ids);
  }
}
