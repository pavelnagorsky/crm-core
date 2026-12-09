import { CLIENT_IMPORT_MAX_FAILED_ROWS } from '../constants/clients-import.constants.js';
import { ClientImportRowReason } from '../enums/client-import-row-reason.enum.js';
import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { AuditActorRole } from '../../../audit/enums/audit-actor-role.enum.js';
import { AuditActor } from '../../../audit/interfaces/audit-actor.interface.js';
import { ClientsService } from '../../services/clients.service.js';
import { ClientImportFileReason } from '../enums/client-import-file-reason.enum.js';
import { ClientSheetColumn } from '../enums/client-sheet-column.enum.js';
import { ClientImportRow } from '../interfaces/client-import-row.interface.js';
import { ClientsImportService } from './clients-import.service.js';
import { ClientsSheetService } from './clients-sheet.service.js';

const actor: AuditActor = {
  id: 'user-1',
  name: 'Ольга',
  role: AuditActorRole.OWNER,
};

function row(phone: string): ClientImportRow {
  return {
    firstName: 'Анна',
    lastName: 'Иванова',
    phone,
    email: null,
    birthDate: null,
    gender: null,
    notes: null,
    servicesDiscountPercent: null,
    productsDiscountPercent: null,
  };
}

describe('ClientsImportService', () => {
  const clients = {
    findExistingPhones:
      vi.fn<(brandId: string, phones: string[]) => Promise<Set<string>>>(),
    insertImported:
      vi.fn<
        (
          brandId: string,
          rows: ClientImportRow[],
          actor: AuditActor,
        ) => Promise<number>
      >(),
  };
  const sheet = {
    read: vi.fn<ClientsSheetService['read']>(),
  };
  const service = new ClientsImportService(
    clients as unknown as ClientsService,
    sheet as unknown as ClientsSheetService,
  );

  beforeEach(() => {
    clients.findExistingPhones.mockReset();
    clients.insertImported.mockReset();
    sheet.read.mockReset();
  });

  it('rejects an unreadable file with an english error code and does not touch the database', async () => {
    sheet.read.mockResolvedValue({
      ok: false,
      reason: ClientImportFileReason.MISSING_COLUMNS,
      missingColumns: [ClientSheetColumn.PHONE],
    });

    const error = await service.import('business-1', undefined, actor).then(
      () => null,
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(AppException);
    const exception = error as AppException;
    expect(exception.errorCode).toBe(
      ErrorCode.CLIENT_IMPORT_MISSING_COLUMNS.code,
    );
    expect(exception.message).toBe('Import file is missing required columns');
    expect(exception.getStatus()).toBe(HttpStatus.BAD_REQUEST);
    expect(exception.payload).toEqual([ClientSheetColumn.PHONE]);
    expect(clients.findExistingPhones).not.toHaveBeenCalled();
    expect(clients.insertImported).not.toHaveBeenCalled();
  });

  it('inserts only a phone the business does not have yet and counts that client as imported', async () => {
    const fresh = row('+375291112233');
    const existing = row('+375292223344');
    sheet.read.mockResolvedValue({
      ok: true,
      rows: [fresh, existing],
      failedRows: [
        { row: 2, reason: ClientImportRowReason.NAME_MISSING },
        { row: 5, reason: ClientImportRowReason.PHONE_INVALID },
      ],
      mergedCount: 1,
    });
    clients.findExistingPhones.mockResolvedValue(new Set([existing.phone]));
    clients.insertImported.mockResolvedValue(1);

    const result = await service.import('business-1', undefined, actor);

    expect(clients.findExistingPhones).toHaveBeenCalledWith('business-1', [
      fresh.phone,
      existing.phone,
    ]);
    expect(clients.insertImported).toHaveBeenCalledWith(
      'business-1',
      [fresh],
      actor,
    );
    expect(result).toEqual({
      successCount: 1,
      existingCount: 1,
      mergedCount: 1,
      errorCount: 2,
      failedRows: [
        { row: 2, reason: ClientImportRowReason.NAME_MISSING },
        { row: 5, reason: ClientImportRowReason.PHONE_INVALID },
      ],
      failedRowsTruncated: false,
    });
  });

  it('does not query the database when every row is invalid', async () => {
    sheet.read.mockResolvedValue({
      ok: true,
      rows: [],
      failedRows: Array.from(
        { length: CLIENT_IMPORT_MAX_FAILED_ROWS + 1 },
        (_, index) => ({
          row: index + 2,
          reason: ClientImportRowReason.PHONE_MISSING,
        }),
      ),
      mergedCount: 0,
    });

    const result = await service.import('business-1', undefined, actor);
    expect(result).toMatchObject({
      successCount: 0,
      existingCount: 0,
      mergedCount: 0,
      errorCount: CLIENT_IMPORT_MAX_FAILED_ROWS + 1,
      failedRowsTruncated: true,
    });
    expect(result.failedRows).toHaveLength(CLIENT_IMPORT_MAX_FAILED_ROWS);
    expect(clients.findExistingPhones).not.toHaveBeenCalled();
    expect(clients.insertImported).not.toHaveBeenCalled();
  });
});
