import { Injectable } from '@nestjs/common';
import { UserService } from '../../user/services/user.service.js';

const UNNAMED = 'Другой сотрудник';

/** People of the salon as their colleagues call them. */
@Injectable()
export class StaffNames {
  constructor(private readonly users: UserService) {}

  async of(userId: string): Promise<string> {
    return (await this.byId([userId])).get(userId) ?? UNNAMED;
  }

  /** «Мария»; without a first name - whatever is known. */
  async byId(userIds: string[]): Promise<Map<string, string>> {
    const people = await this.users.findAccessParticipants(userIds);
    return new Map(
      people.map(({ id, firstName, lastName }) => [
        id,
        firstName || lastName || UNNAMED,
      ]),
    );
  }
}
