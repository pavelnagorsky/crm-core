import { IsPhone } from '../../../shared/decorators/is-phone.decorator.js';

export class SendTestSmsDto {
  @IsPhone()
  phone: string;
}
