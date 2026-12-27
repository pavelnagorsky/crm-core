import { ApiProperty } from '@nestjs/swagger';
import { UserContact } from '../../user/directory/interfaces/user-contact.interface.js';

/** An owner of the business, to get in touch with. */
export class SubscriptionOwnerDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ type: String, nullable: true })
  name: string | null;

  @ApiProperty({ type: String, nullable: true })
  email: string | null;

  @ApiProperty({ type: String, nullable: true })
  phone: string | null;

  static fromContact(contact: UserContact): SubscriptionOwnerDto {
    return Object.assign(new SubscriptionOwnerDto(), {
      id: contact.id,
      name: contact.name,
      email: contact.email,
      phone: contact.phone,
    });
  }
}
