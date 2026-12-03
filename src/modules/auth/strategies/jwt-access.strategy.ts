import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { IJwtConfig } from '../../../config/interfaces/jwt-config.interface.js';
import { TokenPayloadDto } from '../dto/token-payload.dto.js';

/**
 * Checks the signature and expiry only. The token carries the user id, platform role and name; access comes from
 * the access cache in `SessionGuard`.
 */
@Injectable()
export class JwtAccessStrategy extends PassportStrategy(
  Strategy,
  'access-jwt',
) {
  constructor(config: ConfigService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.get<IJwtConfig>('jwt')!.accessTokenSecret,
    });
  }

  validate(payload: TokenPayloadDto): TokenPayloadDto {
    return payload;
  }
}
