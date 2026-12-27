import { ApiProperty } from '@nestjs/swagger';
import { SignInMethod, UserSignIn } from '@prisma/client';

export class PlatformUserSignInDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ enum: SignInMethod, enumName: 'SignInMethod' })
  method: SignInMethod;

  @ApiProperty({ type: String, nullable: true })
  userAgent: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;

  static fromEntity(signIn: UserSignIn): PlatformUserSignInDto {
    return Object.assign(new PlatformUserSignInDto(), {
      id: signIn.id,
      method: signIn.method,
      userAgent: signIn.userAgent,
      createdAt: signIn.createdAt,
    });
  }
}
