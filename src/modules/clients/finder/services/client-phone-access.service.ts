import { Injectable } from '@nestjs/common';
import { TokenPayloadDto } from '../../../auth/dto/token-payload.dto.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { ClientPhoneReach } from '../interfaces/client-phone-reach.interface.js';
import { clientPhoneReach } from '../rules/client-phone-reach.rules.js';

/** Whose phone numbers a person sees where messages stay for long: in the chat of the team bot. */
@Injectable()
export class ClientPhoneAccessService {
  constructor(private readonly staff: StaffService) {}

  async reach(
    token: TokenPayloadDto,
    brandId: string,
  ): Promise<ClientPhoneReach> {
    return clientPhoneReach(
      token,
      brandId,
      await this.staff.accessProfilesForUser(token.sub),
    );
  }
}
