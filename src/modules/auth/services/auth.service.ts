import {
  HttpStatus,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService, JwtSignOptions } from '@nestjs/jwt';
import { Prisma, SignInMethod, SignUpMethod, User } from '@prisma/client';
import { compare, hash } from 'bcrypt';
import { isEmail } from 'class-validator';
import { randomUUID } from 'crypto';
import { IFrontendConfig } from '../../../config/interfaces/frontend-config.interface.js';
import { IJwtConfig } from '../../../config/interfaces/jwt-config.interface.js';
import {
  EMAIL_CONFIRMATION_RESEND_COOLDOWN_SECONDS,
  jwtExpirationConfig,
  REFRESH_TOKEN_TTL_MS,
} from '../../../config/token-expiration.config.js';
import { DatabaseService } from '../../../database/database.service.js';
import { PrismaErrorCode } from '../../../shared/database/errors/prisma-error-codes.js';
import { normalizeEmail } from '../../../shared/decorators/normalize-email.decorator.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AccessService } from '../../access/services/access.service.js';
import { ConfirmEmailNotification } from '../../notifications/messages/confirm-email.notification.js';
import { NotificationsService } from '../../notifications/services/notifications.service.js';
import { UserService } from '../../user/services/user.service.js';
import { PASSWORD_HASH_ROUNDS } from '../constants/auth.constants.js';
import { OAUTH_METHODS } from '../constants/oauth-methods.constants.js';
import { LoginDto } from '../dto/login.dto.js';
import { OAuthResponseDto } from '../dto/oauth-response.dto.js';
import { RegisterDto } from '../dto/register.dto.js';
import { ResendConfirmationEmailDto } from '../dto/resend-confirmation-email.dto.js';
import { ResetPasswordRequestDto } from '../dto/reset-password-request.dto.js';
import { ResetPasswordDto } from '../dto/reset-password.dto.js';
import { TokenPayloadDto } from '../dto/token-payload.dto.js';
import { LoginErrorEnum } from '../enums/login-error.enum.js';
import { ITokens } from '../interfaces/tokens.interface.js';
import { hashRefreshToken } from '../utils/hash-refresh-token.js';
import { loginErrorCode } from '../utils/login-error-code.js';
import { PasswordResetService } from './password-reset.service.js';
import { UserSignInsService } from './user-sign-ins.service.js';

const MAX_TOKENS_PER_USER = 10;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly userService: UserService,
    private readonly jwtService: JwtService,
    private readonly notifications: NotificationsService,
    private readonly config: ConfigService,
    private readonly access: AccessService,
    private readonly passwordReset: PasswordResetService,
    private readonly signIns: UserSignInsService,
  ) {}

  async register(dto: RegisterDto): Promise<void> {
    const existing = await this.userService.findByEmail(dto.email);
    if (existing) {
      // An account from social sign-in has no password: the owner sets one through password reset.
      this.logger.warn(
        `register rejected: userId=${existing.id} reason=${existing.passwordHash ? 'EMAIL_ALREADY_IN_USE' : 'PASSWORD_NOT_SET'}`,
      );
      throw new AppException(
        existing.passwordHash
          ? ErrorCode.EMAIL_ALREADY_IN_USE
          : ErrorCode.PASSWORD_NOT_SET,
        HttpStatus.CONFLICT,
      );
    }

    if (dto.phone) {
      const existingPhone = await this.userService.findByPhone(dto.phone);
      if (existingPhone)
        throw new AppException(
          ErrorCode.PHONE_ALREADY_IN_USE,
          HttpStatus.CONFLICT,
        );
    }

    const passwordHash = await hash(dto.password, PASSWORD_HASH_ROUNDS);
    const user = await this.userService.create({
      email: dto.email,
      passwordHash,
      firstName: dto.firstName,
      lastName: dto.lastName,
      phone: dto.phone ?? null,
      emailConfirmationSentAt: new Date(),
      signUpMethod: SignUpMethod.EMAIL,
    });

    await this.sendConfirmationEmail(user);
    this.logger.log(`register: user=${user.id} email=${user.email}`);
  }

  async resendConfirmationEmail(
    dto: ResendConfirmationEmailDto,
  ): Promise<void> {
    const user = await this.userService.findByEmail(dto.email);
    if (!user || user.emailVerifiedAt) {
      this.logger.log(
        `confirmation resend skipped: reason=${user ? 'ALREADY_CONFIRMED' : 'USER_NOT_FOUND'}`,
      );
      return;
    }
    const cutoff = new Date(
      Date.now() - EMAIL_CONFIRMATION_RESEND_COOLDOWN_SECONDS * 1000,
    );
    if (!(await this.userService.claimEmailConfirmationSend(user.id, cutoff))) {
      this.logger.warn(
        `confirmation resend rejected: userId=${user.id} reason=RESEND_TOO_SOON`,
      );
      throw new AppException(
        ErrorCode.EMAIL_CONFIRMATION_RESEND_TOO_SOON,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    await this.sendConfirmationEmail(user);
    this.logger.log(`confirmation resend queued: userId=${user.id}`);
  }

  async login(dto: LoginDto, userAgent: string | null): Promise<ITokens> {
    const user = await this.userService.findByEmail(dto.email);

    if (!user) {
      this.logger.warn(
        `login failed: email=${dto.email} reason=USER_NOT_FOUND`,
      );
      throw new AppException(
        loginErrorCode(LoginErrorEnum.INVALID_DATA),
        HttpStatus.UNAUTHORIZED,
      );
    }
    if (!user.passwordHash) {
      this.logger.warn(
        `login failed: userId=${user.id} reason=PASSWORD_NOT_SET`,
      );
      throw new AppException(
        loginErrorCode(LoginErrorEnum.PASSWORD_NOT_SET),
        HttpStatus.UNAUTHORIZED,
      );
    }
    if (!user.emailVerifiedAt) {
      this.logger.warn(
        `login failed: userId=${user.id} reason=EMAIL_NOT_CONFIRMED`,
      );
      throw new AppException(
        loginErrorCode(LoginErrorEnum.EMAIL_NOT_CONFIRMED),
        HttpStatus.UNAUTHORIZED,
      );
    }

    if (!(await compare(dto.password, user.passwordHash)))
      this.wrongPassword(user.id);
    const tokens = await this.db.$transaction(async () => {
      // The password may have been changed while this one was being checked.
      const current = await this.userService.findLocked(user.id);
      if (current?.passwordHash !== user.passwordHash)
        this.wrongPassword(user.id);
      const issued = await this.issueTokens(current, userAgent);
      await this.signIns.record(user.id, SignInMethod.PASSWORD, userAgent);
      return issued;
    });
    this.logger.log(`login success: userId=${user.id}`);
    return tokens;
  }

  async logout(userId: string, refreshToken: string): Promise<void> {
    await this.db.refreshToken.deleteMany({
      where: { tokenHash: hashRefreshToken(refreshToken), userId },
    });
    this.logger.log(`logout: userId=${userId}`);
  }

  async refresh(
    userId: string,
    refreshToken: string,
    userAgent: string | null,
  ): Promise<ITokens> {
    const tokens = await this.db.$transaction(async () => {
      const user = await this.userService.findLocked(userId);
      const { count } = await this.db.refreshToken.deleteMany({
        where: {
          tokenHash: hashRefreshToken(refreshToken),
          userId,
          expiryDate: { gt: new Date() },
        },
      });
      if (!user || count !== 1) {
        this.logger.warn(
          `refresh failed: userId=${userId} reason=TOKEN_INVALID_OR_CONSUMED`,
        );
        throw new AppException(ErrorCode.UNAUTHORIZED, HttpStatus.UNAUTHORIZED);
      }
      const issued = await this.issueTokens(user, userAgent);
      await this.userService.markSeen(userId);
      return issued;
    });
    this.logger.log(`refresh success: userId=${userId}`);
    return tokens;
  }

  async confirmEmail(
    userId: string,
    userAgent: string | null,
  ): Promise<ITokens> {
    const tokens = await this.db.$transaction(async () => {
      const user = await this.userService.confirmEmail(userId);
      const issued = await this.issueTokens(user, userAgent);
      await this.signIns.record(
        userId,
        SignInMethod.EMAIL_CONFIRMATION,
        userAgent,
      );
      return issued;
    });
    this.logger.log(`confirm email success: userId=${userId}`);
    return tokens;
  }

  resetPasswordRequest(dto: ResetPasswordRequestDto): Promise<void> {
    return this.passwordReset.request(dto);
  }

  resetPassword(dto: ResetPasswordDto): Promise<void> {
    return this.passwordReset.reset(dto);
  }

  async handleOAuth(
    dto: OAuthResponseDto,
    userAgent: string | null,
  ): Promise<ITokens & { isNewUser: boolean }> {
    if (typeof dto.email !== 'string' || !isEmail(dto.email)) {
      this.logger.warn(
        `oauth failed: provider=${dto.providerType} reason=EMAIL_MISSING_OR_INVALID`,
      );
      throw new UnauthorizedException('OAuth provider email required');
    }

    const email = normalizeEmail(dto.email);
    const found = await this.findOrCreateOAuthUser(email, dto);
    let { user } = found;
    if (!found.isNewUser) {
      if (
        !user.emailVerifiedAt &&
        (await this.userService.confirmEmailByProvider(user.id))
      ) {
        user = await this.userService.findById(user.id);
        this.logger.log(
          `oauth confirmed email and dropped password: userId=${user.id} provider=${dto.providerType}`,
        );
      }
      this.logger.log(
        `oauth login: userId=${user.id} provider=${dto.providerType}`,
      );
    }
    const tokens = await this.issueTokens(user, userAgent);
    await this.signIns.record(
      user.id,
      OAUTH_METHODS[dto.providerType],
      userAgent,
    );
    return { ...tokens, isNewUser: found.isNewUser };
  }

  private async findOrCreateOAuthUser(
    email: string,
    {
      providerType: provider,
      firstName,
      lastName,
      signUpMethod = OAUTH_METHODS[provider],
    }: OAuthResponseDto,
  ): Promise<{ user: User; isNewUser: boolean }> {
    const existing = await this.userService.findByEmail(email);
    if (existing) return { user: existing, isNewUser: false };
    try {
      const user = await this.userService.create({
        email,
        firstName,
        lastName,
        emailVerifiedAt: new Date(),
        signUpMethod,
      });
      this.logger.log(
        `oauth register: userId=${user.id} email=${user.email} provider=${provider}`,
      );
      return { user, isNewUser: true };
    } catch (error) {
      // A parallel first sign-in (double click, two tabs) created the account first.
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== PrismaErrorCode.UNIQUE_CONSTRAINT_VIOLATION
      )
        throw error;
      const user = await this.userService.findByEmail(email);
      if (!user) throw error;
      this.logger.log(
        `oauth register race: userId=${user.id} provider=${provider}`,
      );
      return { user, isNewUser: false };
    }
  }

  private wrongPassword(userId: string): never {
    this.logger.warn(`login failed: userId=${userId} reason=INVALID_PASSWORD`);
    throw new AppException(
      loginErrorCode(LoginErrorEnum.INVALID_DATA),
      HttpStatus.UNAUTHORIZED,
    );
  }

  /** Opens one more session: an access token and a stored refresh token. */
  async issueTokens(user: User, userAgent: string | null): Promise<ITokens> {
    const [accessToken, refreshToken] = await Promise.all([
      this.generateAccessToken(user),
      this.generateRefreshToken(user),
    ]);
    await this.saveRefreshToken(user.id, refreshToken, userAgent);
    return { accessToken, refreshToken };
  }

  private async saveRefreshToken(
    userId: string,
    token: string,
    userAgent: string | null,
  ): Promise<void> {
    const expiryDate = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);

    await this.db.refreshToken.create({
      data: {
        userId,
        tokenHash: hashRefreshToken(token),
        userAgent,
        expiryDate,
      },
    });

    // keep only the newest MAX_TOKENS_PER_USER, drop expired ones
    const all = await this.db.refreshToken.findMany({
      where: { userId },
      orderBy: { expiryDate: 'desc' },
      select: { id: true },
    });
    const toDelete = all.slice(MAX_TOKENS_PER_USER).map((t) => t.id);
    await this.db.refreshToken.deleteMany({
      where: {
        OR: [
          { id: { in: toDelete } },
          { userId, expiryDate: { lt: new Date() } },
        ],
      },
    });
  }

  private sign(
    payload: Record<string, unknown>,
    secret: string,
    expiresIn: NonNullable<JwtSignOptions['expiresIn']>,
  ): Promise<string> {
    return this.jwtService.signAsync(payload, {
      secret,
      expiresIn,
    });
  }

  async resolveTokenPayload(userId: string): Promise<TokenPayloadDto> {
    const user = await this.userService.findById(userId);
    const permissions = await this.access.resolvePermissions(userId, user.role);
    return {
      sub: user.id,
      role: user.role,
      firstName: user.firstName ?? undefined,
      lastName: user.lastName ?? undefined,
      ...permissions,
    };
  }

  /**
   * The token carries only who the user is. Permissions and memberships are not in it: they grow with every location
   * and every permission, and `SessionGuard` reads them from the access cache on each request.
   */
  private generateAccessToken(user: User): Promise<string> {
    const cfg = this.config.get<IJwtConfig>('jwt')!;
    return this.sign(
      {
        sub: user.id,
        role: user.role,
        firstName: user.firstName ?? undefined,
        lastName: user.lastName ?? undefined,
      },
      cfg.accessTokenSecret,
      jwtExpirationConfig.accessToken,
    );
  }

  /**
   * A cabinet access token with the same payload and secret as a login, living `seconds`: the platform admin's AI agent
   * calls the API with it (`api_call`), through every guard of the route.
   */
  async issueShortAccessToken(
    userId: string,
    seconds: number,
  ): Promise<string> {
    const user = await this.userService.findById(userId);
    const cfg = this.config.get<IJwtConfig>('jwt')!;
    return this.sign(
      {
        sub: user.id,
        role: user.role,
        firstName: user.firstName ?? undefined,
        lastName: user.lastName ?? undefined,
      },
      cfg.accessTokenSecret,
      seconds,
    );
  }

  private generateRefreshToken(user: User): Promise<string> {
    const cfg = this.config.get<IJwtConfig>('jwt')!;
    return this.sign(
      { sub: user.id, jti: randomUUID() },
      cfg.refreshTokenSecret,
      jwtExpirationConfig.refreshToken,
    );
  }

  private async sendConfirmationEmail(user: User): Promise<void> {
    const token = await this.generateEmailToken(user);
    const cfg = this.config.get<IFrontendConfig>('frontend')!;
    this.notifications.sendSecret(
      new ConfirmEmailNotification(
        user.email!,
        `${cfg.domain}/auth/confirm-email?token=${token}`,
      ),
    );
  }

  private generateEmailToken(user: User): Promise<string> {
    const cfg = this.config.get<IJwtConfig>('jwt')!;
    return this.sign(
      { sub: user.id },
      cfg.emailTokenSecret,
      jwtExpirationConfig.emailToken,
    );
  }
}
