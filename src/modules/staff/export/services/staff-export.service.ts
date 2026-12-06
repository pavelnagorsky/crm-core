import { Injectable } from '@nestjs/common';
import { ExportService } from '../../../../shared/export/export.service.js';
import { labelOf } from '../../../../shared/i18n/label-of.js';
import {
  DEFAULT_LANG,
  LocaleService,
} from '../../../../shared/i18n/locale.service.js';
import { I18nLocale } from '../../../../shared/interfaces/i18n-locale.interface.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { XlsxColumn } from '../../../../shared/xlsx/interfaces/xlsx-column.interface.js';
import { XlsxFile } from '../../../../shared/xlsx/interfaces/xlsx-file.interface.js';
import { LocationService } from '../../../location/services/location.service.js';
import { StaffExportRequestDto } from '../dto/staff-export-request.dto.js';
import { StaffWithAvatar } from '../../interfaces/staff-with-avatar.interface.js';
import { StaffWithServiceCount } from '../../interfaces/staff-with-service-count.interface.js';
import { StaffService } from '../../services/staff.service.js';

type StaffRow = {
  id: string;
  name: string;
  roleTitle: string;
  email: string;
  phone: string;
  status: string;
  employmentType: string;
  taxId: string;
  employeeNumber: string;
  payoutMethod: string;
  createdAt: string;
};

@Injectable()
export class StaffExportService {
  constructor(
    private readonly staffService: StaffService,
    private readonly locations: LocationService,
    private readonly locale: LocaleService,
    private readonly exports: ExportService,
  ) {}

  async stream(
    locationId: string,
    dto: StaffExportRequestDto,
    lang = DEFAULT_LANG,
  ): Promise<XlsxFile> {
    const messages = this.locale.get(lang);
    const text = messages.documents;
    const columns: XlsxColumn<StaffRow>[] = [
      { header: text.common.id, key: 'id' },
      { header: text.common.name, key: 'name' },
      { header: text.common.roleTitle, key: 'roleTitle' },
      { header: text.common.email, key: 'email' },
      { header: text.common.phone, key: 'phone' },
      { header: text.common.status, key: 'status' },
      { header: text.common.employmentType, key: 'employmentType' },
      { header: text.common.taxId, key: 'taxId' },
      { header: text.common.employeeNumber, key: 'employeeNumber' },
      { header: text.common.payoutMethod, key: 'payoutMethod' },
      { header: text.common.createdAt, key: 'createdAt' },
    ];
    const { timezone } = await this.locations.getLocale(locationId);
    return this.exports.table<StaffWithServiceCount, StaffRow>({
      basename: 'staff',
      sheet: text.staff.sheet,
      timezone,
      columns,
      page: (after, take) =>
        this.staffService.exportPage(locationId, dto, after, take),
      mapRows: (items) =>
        items.map((staff) => this.toRow(staff, messages, timezone)),
    });
  }

  private toRow(
    staff: StaffWithAvatar,
    messages: I18nLocale,
    timezone: string,
  ): StaffRow {
    return {
      id: staff.id,
      name: staff.name,
      roleTitle: staff.roleTitle ?? '',
      email: staff.email ?? '',
      phone: staff.phone ?? '',
      status: labelOf(messages.staffStatus, staff.status),
      employmentType: labelOf(messages.employmentType, staff.employmentType),
      taxId: staff.taxId ?? '',
      employeeNumber: staff.employeeNumber ?? '',
      payoutMethod: labelOf(messages.payoutMethod, staff.payoutMethod),
      createdAt: TimeUtils.zonedDateTimeStr(staff.createdAt, timezone),
    };
  }
}
