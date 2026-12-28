import { ApiProperty } from '@nestjs/swagger';
import { SignUpMethod, TrafficSource, UserRole } from '@prisma/client';
import { PlatformUserSegment } from '../enums/platform-user-segment.enum.js';
import { PlatformUserListItem } from '../interfaces/platform-user-list-item.interface.js';
import { PlatformUserBusinessDto } from './platform-user-business.dto.js';

export class PlatformUserDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ type: String, nullable: true })
  name: string | null;

  @ApiProperty({ type: String, nullable: true })
  email: string | null;

  @ApiProperty({ type: String, nullable: true })
  phone: string | null;

  @ApiProperty({ enum: PlatformUserSegment, enumName: 'PlatformUserSegment' })
  segment: PlatformUserSegment;

  @ApiProperty()
  isAdmin: boolean;

  @ApiProperty()
  emailConfirmed: boolean;

  @ApiProperty({ description: 'Registered by invitation' })
  invited: boolean;

  @ApiProperty({
    enum: SignUpMethod,
    enumName: 'SignUpMethod',
    nullable: true,
  })
  signUpMethod: SignUpMethod | null;

  @ApiProperty({
    enum: TrafficSource,
    enumName: 'TrafficSource',
    nullable: true,
  })
  signUpSource: TrafficSource | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'Last visit to the cabinet',
  })
  lastSeenAt: Date | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;

  @ApiProperty({
    type: () => PlatformUserBusinessDto,
    isArray: true,
    description: 'Living businesses',
  })
  businesses: PlatformUserBusinessDto[];

  static fromItem(item: PlatformUserListItem): PlatformUserDto {
    return Object.assign(new PlatformUserDto(), {
      ...PlatformUserDto.fields(item),
      businesses: item.businesses.map(({ brandId, name, role }) => ({
        brandId,
        name,
        role,
      })),
    });
  }

  protected static fields(item: PlatformUserListItem) {
    return {
      id: item.id,
      name: [item.firstName, item.lastName].filter(Boolean).join(' ') || null,
      email: item.email,
      phone: item.phone,
      segment: item.segment,
      isAdmin: item.role === UserRole.ADMIN,
      emailConfirmed: !!item.emailVerifiedAt,
      invited: item.invited,
      signUpMethod: item.signUpMethod,
      signUpSource: item.signUpSource,
      lastSeenAt: item.lastSeenAt,
      createdAt: item.createdAt,
    };
  }
}
