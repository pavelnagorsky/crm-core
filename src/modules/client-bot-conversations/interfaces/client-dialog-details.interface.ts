import { DialogUnreachable } from '../enums/dialog-unreachable.enum.js';
import { ClientDialog } from './client-dialog.interface.js';

export interface ClientDialogDetails extends ClientDialog {
  bookedAt: Date | null;
  unreachable: DialogUnreachable | null;
}
