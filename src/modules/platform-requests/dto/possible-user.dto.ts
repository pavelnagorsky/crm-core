import { ApiProperty } from '@nestjs/swagger';
import { ContactMatch } from '../enums/contact-match.enum.js';
import { PossibleUser } from '../interfaces/possible-user.interface.js';

export class PossibleUserDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ type: String, nullable: true })
  name: string | null;

  @ApiProperty({ type: String, nullable: true })
  email: string | null;

  @ApiProperty({ type: String, nullable: true })
  phone: string | null;

  @ApiProperty({ enum: ContactMatch, enumName: 'ContactMatch' })
  matchedBy: ContactMatch;

  static fromMatch({ user, matchedBy }: PossibleUser): PossibleUserDto {
    return Object.assign(new PossibleUserDto(), {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      matchedBy,
    });
  }
}
