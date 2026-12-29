import { phoneText, shortTail } from '../../../../shared/phone/phone-text.js';
import { ShownPhone } from '../interfaces/shown-phone.interface.js';

export function shownPhone(phone: string, whole: boolean): ShownPhone {
  return { text: whole ? phoneText(phone) : shortTail(phone), whole };
}
