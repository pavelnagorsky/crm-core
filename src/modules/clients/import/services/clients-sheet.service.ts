import { Injectable } from '@nestjs/common';
import { isEmail } from 'class-validator';
import { format, isValid, parse } from 'date-fns';
import { canonicalPhone } from '../../../../shared/phone/canonical-phone.js';
import regularExpressions from '../../../../shared/regular-expressions.js';
import { XlsxCells } from '../../../../shared/xlsx/interfaces/xlsx-cells.interface.js';
import { XlsxUtils } from '../../../../shared/xlsx/xlsx.utils.js';
import {
  CLIENT_IMPORT_MAX_BYTES,
  CLIENT_IMPORT_MAX_ROWS,
} from '../constants/clients-import.constants.js';
import { ClientImportFileReason } from '../enums/client-import-file-reason.enum.js';
import { ClientImportRowReason } from '../enums/client-import-row-reason.enum.js';
import {
  CLIENT_SHEET_COLUMNS,
  ClientSheetColumn,
} from '../enums/client-sheet-column.enum.js';
import { ClientImportFailedRow } from '../interfaces/client-import-failed-row.interface.js';
import { ClientImportRow } from '../interfaces/client-import-row.interface.js';
import { ClientImportUpload } from '../interfaces/client-import-upload.interface.js';
import { ClientSheetReadResult } from '../interfaces/client-sheet-read-result.interface.js';

const NAME_MAX = 100;
const EMAIL_MAX = 254;
const GENDER_MAX = 20;
const NOTES_MAX = 1000;
const BIRTH_YEAR_MIN = 1900;

const REQUIRED_COLUMNS: readonly ClientSheetColumn[] = [
  ClientSheetColumn.FIRST_NAME,
  ClientSheetColumn.LAST_NAME,
  ClientSheetColumn.PHONE,
];

const HEADER_ALIASES: Record<ClientSheetColumn, readonly string[]> = {
  [ClientSheetColumn.FIRST_NAME]: ['имя', 'firstname', 'first name'],
  [ClientSheetColumn.LAST_NAME]: ['фамилия', 'lastname', 'last name'],
  [ClientSheetColumn.PHONE]: ['телефон', 'phone', 'тел'],
  [ClientSheetColumn.EMAIL]: ['email', 'e-mail', 'почта'],
  [ClientSheetColumn.BIRTH_DATE]: [
    'дата рождения',
    'birthdate',
    'birth date',
    'др',
  ],
  [ClientSheetColumn.GENDER]: ['пол', 'gender'],
  [ClientSheetColumn.NOTES]: ['заметки', 'notes', 'примечание', 'комментарий'],
  [ClientSheetColumn.SERVICES_DISCOUNT_PERCENT]: [
    'скидка на услуги, %',
    'скидка на услуги',
    'скидка, %',
    'скидка',
    'discountpercent',
    'discount percent',
    'discount',
    'services discount',
  ],
  [ClientSheetColumn.PRODUCTS_DISCOUNT_PERCENT]: [
    'скидка на товары, %',
    'скидка на товары',
    'products discount',
  ],
};

const GENDER_TO_CODE: Record<string, string> = {
  мужской: 'MALE',
  муж: 'MALE',
  м: 'MALE',
  male: 'MALE',
  m: 'MALE',
  женский: 'FEMALE',
  жен: 'FEMALE',
  ж: 'FEMALE',
  female: 'FEMALE',
  f: 'FEMALE',
};

type SheetCells = Record<ClientSheetColumn, string>;

/** Cells of one sheet row with its number on the sheet. */
type SheetRow = { row: number; cells: SheetCells };

/** A row read as a client, or the first problem that skips it. */
type RowOutcome = { row: ClientImportRow } | { reason: ClientImportRowReason };

/** A field read from its cell, or the reason it cannot be. */
type FieldOutcome<T> = { value: T } | { reason: ClientImportRowReason };

@Injectable()
export class ClientsSheetService {
  async read(
    file: ClientImportUpload | undefined,
  ): Promise<ClientSheetReadResult> {
    const fileReason = this.fileReason(file);
    if (fileReason) return { ok: false, reason: fileReason };
    if (!file) return { ok: false, reason: ClientImportFileReason.MISSING };

    const parsed = await this.parse(file.buffer);
    if (!parsed.ok) return parsed;

    return { ok: true, ...this.validate(parsed.rows) };
  }

  private fileReason(
    file: ClientImportUpload | undefined,
  ): ClientImportFileReason | null {
    if (!file || file.size === 0) return ClientImportFileReason.MISSING;
    if (file.size > CLIENT_IMPORT_MAX_BYTES)
      return ClientImportFileReason.TOO_LARGE;
    if (!XlsxUtils.isXlsx(file)) return ClientImportFileReason.UNSUPPORTED_TYPE;
    return null;
  }

  private async parse(
    buffer: Buffer,
  ): Promise<
    | { ok: true; rows: SheetRow[] }
    | Extract<ClientSheetReadResult, { ok: false }>
  > {
    const grid = await XlsxUtils.read(buffer);
    if (!grid) return { ok: false, reason: ClientImportFileReason.CORRUPT };

    const columns = this.mapHeaderColumns(grid.row(1));
    const missingColumns = REQUIRED_COLUMNS.filter(
      (key) => columns[key] == null,
    );
    if (missingColumns.length > 0) {
      return {
        ok: false,
        reason: ClientImportFileReason.MISSING_COLUMNS,
        missingColumns,
      };
    }

    const rows: SheetRow[] = [];
    for (let rowNumber = 2; rowNumber <= grid.rowCount; rowNumber += 1) {
      const cells = this.readRow(grid.row(rowNumber), columns);
      if (CLIENT_SHEET_COLUMNS.every((key) => cells[key] === '')) continue;
      rows.push({ row: rowNumber, cells });
      if (rows.length > CLIENT_IMPORT_MAX_ROWS) {
        return { ok: false, reason: ClientImportFileReason.TOO_MANY_ROWS };
      }
    }

    if (rows.length === 0)
      return { ok: false, reason: ClientImportFileReason.EMPTY };
    return { ok: true, rows };
  }

  private validate(sheetRows: SheetRow[]): {
    rows: ClientImportRow[];
    failedRows: ClientImportFailedRow[];
    mergedCount: number;
  } {
    const byPhone = new Map<string, ClientImportRow>();
    const failedRows: ClientImportFailedRow[] = [];
    let mergedCount = 0;

    for (const sheetRow of sheetRows) {
      const outcome = this.toImportRow(sheetRow.cells);
      if ('reason' in outcome) {
        failedRows.push({ row: sheetRow.row, reason: outcome.reason });
        continue;
      }
      const { row } = outcome;
      const current = byPhone.get(row.phone);
      if (!current) {
        byPhone.set(row.phone, row);
        continue;
      }
      mergedCount += 1;
      byPhone.set(row.phone, this.mergeSameClient(current, row));
    }

    return { rows: [...byPhone.values()], failedRows, mergedCount };
  }

  private mergeSameClient(
    current: ClientImportRow,
    next: ClientImportRow,
  ): ClientImportRow {
    return {
      firstName: current.firstName,
      lastName: current.lastName,
      phone: current.phone,
      email: current.email ?? next.email,
      birthDate: current.birthDate ?? next.birthDate,
      gender: current.gender ?? next.gender,
      notes: current.notes ?? next.notes,
      servicesDiscountPercent:
        current.servicesDiscountPercent ?? next.servicesDiscountPercent,
      productsDiscountPercent:
        current.productsDiscountPercent ?? next.productsDiscountPercent,
    };
  }

  /** The client of a row, or the first problem in column order. */
  private toImportRow(raw: SheetCells): RowOutcome {
    const firstName = raw[ClientSheetColumn.FIRST_NAME];
    const lastName = raw[ClientSheetColumn.LAST_NAME];
    if (!firstName || !lastName)
      return { reason: ClientImportRowReason.NAME_MISSING };
    if (firstName.length > NAME_MAX || lastName.length > NAME_MAX)
      return { reason: ClientImportRowReason.NAME_TOO_LONG };

    const typedPhone = raw[ClientSheetColumn.PHONE];
    if (!typedPhone) return { reason: ClientImportRowReason.PHONE_MISSING };
    const phone = canonicalPhone(typedPhone);
    if (!phone || !regularExpressions.phone.test(phone))
      return { reason: ClientImportRowReason.PHONE_INVALID };

    const email = raw[ClientSheetColumn.EMAIL] || null;
    if (email && (email.length > EMAIL_MAX || !isEmail(email)))
      return { reason: ClientImportRowReason.EMAIL_INVALID };

    const birthDate = this.parseBirthDate(raw[ClientSheetColumn.BIRTH_DATE]);
    if ('reason' in birthDate) return birthDate;

    const gender = this.normalizeGender(raw[ClientSheetColumn.GENDER]);
    if (gender === undefined)
      return { reason: ClientImportRowReason.GENDER_INVALID };

    const notes = raw[ClientSheetColumn.NOTES] || null;
    if (notes && notes.length > NOTES_MAX)
      return { reason: ClientImportRowReason.NOTES_TOO_LONG };

    const servicesDiscountPercent = this.parseDiscountPercent(
      raw[ClientSheetColumn.SERVICES_DISCOUNT_PERCENT],
    );
    const productsDiscountPercent = this.parseDiscountPercent(
      raw[ClientSheetColumn.PRODUCTS_DISCOUNT_PERCENT],
    );
    if (servicesDiscountPercent === undefined || productsDiscountPercent === undefined)
      return { reason: ClientImportRowReason.DISCOUNT_INVALID };

    return {
      row: {
        firstName,
        lastName,
        phone,
        email,
        birthDate: birthDate.value,
        gender,
        notes,
        servicesDiscountPercent,
        productsDiscountPercent,
      },
    };
  }

  private mapHeaderColumns(
    headerRow: XlsxCells,
  ): Partial<Record<ClientSheetColumn, number>> {
    const aliases = new Map<string, ClientSheetColumn>();
    for (const key of CLIENT_SHEET_COLUMNS) {
      for (const alias of HEADER_ALIASES[key])
        aliases.set(this.normalizeHeader(alias), key);
    }

    const columns: Partial<Record<ClientSheetColumn, number>> = {};
    headerRow.each((text, column) => {
      const key = aliases.get(this.normalizeHeader(text));
      if (key && columns[key] == null) columns[key] = column;
    });
    return columns;
  }

  private readRow(
    row: XlsxCells,
    columns: Partial<Record<ClientSheetColumn, number>>,
  ): SheetCells {
    const cells = {} as SheetCells;
    for (const key of CLIENT_SHEET_COLUMNS) {
      const col = columns[key];
      cells[key] = col == null ? '' : row.text(col);
    }
    return cells;
  }

  private normalizeHeader(value: string): string {
    return value.trim().toLowerCase().replace(/\s+/g, ' ');
  }

  private parseBirthDate(value: string): FieldOutcome<string | null> {
    if (!value) return { value: null };
    const parsed = value.includes('.')
      ? parse(value, 'dd.MM.yyyy', new Date())
      : parse(value, 'yyyy-MM-dd', new Date());
    if (!isValid(parsed) || parsed.getFullYear() < BIRTH_YEAR_MIN)
      return { reason: ClientImportRowReason.BIRTH_DATE_INVALID };
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (parsed > today)
      return { reason: ClientImportRowReason.BIRTH_DATE_IN_FUTURE };
    return { value: format(parsed, 'yyyy-MM-dd') };
  }

  /** Empty is no discount; "7,5" and "7.5%" are read as 7.50, out-of-range gives undefined. */
  private parseDiscountPercent(value: string): string | null | undefined {
    const text = value.replace('%', '').replace(',', '.').trim();
    if (!text) return null;
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(text)) return undefined;
    const canonical = Number(text).toFixed(2);
    return regularExpressions.positivePercent.test(canonical)
      ? canonical
      : undefined;
  }

  private normalizeGender(value: string): string | null | undefined {
    if (!value) return null;
    const mapped = GENDER_TO_CODE[value.toLowerCase()];
    if (mapped) return mapped;
    if (value.length > GENDER_MAX) return undefined;
    return value;
  }
}
