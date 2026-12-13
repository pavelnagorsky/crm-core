import { ApiProperty } from '@nestjs/swagger';
import { Client } from '@prisma/client';

/** «Кто порекомендовал»: the referring client. */
export class ClientReferrerDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String })
  firstName: string;

  @ApiProperty({ type: String })
  lastName: string;

  @ApiProperty({ type: String })
  phone: string;

  static fromEntity(client: Pick<Client, 'id' | 'firstName' | 'lastName' | 'phone'>): ClientReferrerDto {
    const dto = new ClientReferrerDto();
    dto.id = client.id;
    dto.firstName = client.firstName;
    dto.lastName = client.lastName;
    dto.phone = client.phone;
    return dto;
  }
}
