import { Injectable } from '@nestjs/common';
import {
  InventoryDocumentType,
  InventoryMovementType,
  Location,
} from '@prisma/client';
import ExcelJS from 'exceljs';
import { ExportService } from '../../../../shared/export/export.service.js';
import { labelOf } from '../../../../shared/i18n/label-of.js';
import {
  DEFAULT_LANG,
  LocaleService,
} from '../../../../shared/i18n/locale.service.js';
import { productUnitLabelOf } from '../../../../shared/i18n/product-unit-label.js';
import { I18nLocale } from '../../../../shared/interfaces/i18n-locale.interface.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { QuantityUtils } from '../../../../shared/quantity/quantity.utils.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { XlsxColumn } from '../../../../shared/xlsx/interfaces/xlsx-column.interface.js';
import { XlsxFile } from '../../../../shared/xlsx/interfaces/xlsx-file.interface.js';
import { LocationService } from '../../../location/services/location.service.js';
import { ProductPurpose } from '../../../products/enums/product-purpose.enum.js';
import { ProductPurposeFlags } from '../../../products/interfaces/product-purpose-flags.interface.js';
import { InventoryExportRequestDto } from '../dto/inventory-export-request.dto.js';
import { InventoryMovementExportRequestDto } from '../dto/inventory-movement-export-request.dto.js';
import { InventoryStatementExportRequestDto } from '../dto/inventory-statement-export-request.dto.js';
import { InventoryBalanceView } from '../../interfaces/inventory-balance-view.interface.js';
import { InventoryMovementView } from '../../interfaces/inventory-movement-view.interface.js';
import { InventoryFacade } from '../../inventory.facade.js';

type InventoryBalanceRow = {
  name: string;
  sku: string;
  barcode: string;
  unit: string;
  quantityOnHand: string;
  averageUnitCost: string;
  stockValue: string;
  currency: string;
  soldLast30Days: string;
  writtenOffLast30Days: string;
  daysLeft: string;
  reorderLevel: string;
  lowStock: string;
  outOfStock: string;
  updatedAt: string;
  purpose: string;
};

type InventoryMovementRow = {
  occurredAt: string;
  type: string;
  productName: string;
  productSku: string;
  quantityDelta: string;
  unitCost: string;
  totalCost: string;
  currency: string;
  quantityBefore: string;
  quantityAfter: string;
  document: string;
  caption: string;
  id: string;
  createdAt: string;
};

@Injectable()
export class InventoryExportService {
  constructor(
    private readonly inventory: InventoryFacade,
    private readonly locations: LocationService,
    private readonly locale: LocaleService,
    private readonly exports: ExportService,
  ) {}

  async stream(
    locationId: string,
    dto: InventoryExportRequestDto,
    lang = DEFAULT_LANG,
  ): Promise<XlsxFile> {
    const messages = this.locale.get(lang);
    const inventory = messages.documents.inventory;
    const columns: XlsxColumn<InventoryBalanceRow>[] = [
      { header: inventory.product, key: 'name' },
      { header: inventory.sku, key: 'sku' },
      { header: inventory.barcode, key: 'barcode' },
      { header: inventory.unit, key: 'unit' },
      { header: inventory.quantityOnHand, key: 'quantityOnHand' },
      { header: inventory.averageUnitCost, key: 'averageUnitCost' },
      { header: inventory.stockValue, key: 'stockValue' },
      { header: messages.documents.common.currency, key: 'currency' },
      { header: inventory.soldLast30Days, key: 'soldLast30Days' },
      { header: inventory.writtenOffLast30Days, key: 'writtenOffLast30Days' },
      { header: inventory.daysLeft, key: 'daysLeft' },
      { header: inventory.reorderLevel, key: 'reorderLevel' },
      { header: inventory.lowStock, key: 'lowStock' },
      { header: inventory.outOfStock, key: 'outOfStock' },
      { header: inventory.updatedAt, key: 'updatedAt' },
      { header: inventory.purpose, key: 'purpose' },
    ];
    const location = await this.locations.findById(locationId);
    return this.exports.table<InventoryBalanceView, InventoryBalanceRow>({
      basename: 'inventory-balances',
      sheet: inventory.balancesSheet,
      timezone: location.timezone,
      columns,
      page: (after, take) =>
        this.inventory.exportInventoryPage(locationId, dto, after, take),
      mapRows: (items) =>
        items.map((item) => this.toRow(item, messages, location)),
    });
  }

  async streamMovements(
    locationId: string,
    productId: string,
    dto: InventoryMovementExportRequestDto,
    lang = DEFAULT_LANG,
  ): Promise<XlsxFile> {
    const messages = this.locale.get(lang);
    const inventory = messages.documents.inventory;
    const common = messages.documents.common;
    const columns: XlsxColumn<InventoryMovementRow>[] = [
      { header: common.date, key: 'occurredAt' },
      { header: common.type, key: 'type' },
      { header: inventory.product, key: 'productName' },
      { header: inventory.sku, key: 'productSku' },
      { header: common.quantity, key: 'quantityDelta' },
      { header: inventory.accountingUnitCost, key: 'unitCost' },
      { header: inventory.accountingCost, key: 'totalCost' },
      { header: common.currency, key: 'currency' },
      { header: inventory.balanceBefore, key: 'quantityBefore' },
      { header: inventory.balanceAfter, key: 'quantityAfter' },
      { header: inventory.document, key: 'document' },
      { header: inventory.caption, key: 'caption' },
      { header: common.id, key: 'id' },
      { header: common.createdAt, key: 'createdAt' },
    ];
    const location = await this.locations.findById(locationId);
    return this.exports.table<InventoryMovementView, InventoryMovementRow>({
      basename: 'inventory-movements',
      sheet: inventory.movementsSheet,
      timezone: location.timezone,
      columns,
      page: (after, take) =>
        this.inventory.exportMovementsPage(
          locationId,
          productId,
          dto,
          after,
          take,
        ),
      mapRows: (items) =>
        items.map((item) => this.toMovementRow(item, messages, location)),
    });
  }

  /** Rows are numbered across pages; the signatures follow the last one. */
  async streamInventoryStatement(
    locationId: string,
    dto: InventoryStatementExportRequestDto = {},
    lang = DEFAULT_LANG,
  ): Promise<XlsxFile> {
    const messages = this.locale.get(lang);
    const inventory = messages.documents.inventory;
    const location = await this.locations.findById(locationId);
    const day = TimeUtils.zonedDateStr(new Date(), location.timezone);
    let number = 0;
    return this.exports.sheet<InventoryBalanceView>({
      filename: `inventory-statement-${day}.xlsx`,
      sheet: inventory.inventoryStatementSheet,
      styles: true,
      page: (after, take) =>
        this.inventory.exportInventoryPage(
          locationId,
          { purpose: dto.purpose },
          after,
          take,
        ),
      write: (sheet, items, first) => {
        if (first)
          this.writeInventoryStatementHead(sheet, messages, location, day, dto);
        for (const item of items) {
          number += 1;
          const row = sheet.addRow([
            number,
            item.name,
            item.sku ?? '',
            productUnitLabelOf(messages.productUnit, item.unit),
            QuantityUtils.format(item.quantityOnHand),
            '',
          ]);
          this.applyInventoryStatementTableStyle(row);
          row.commit();
        }
      },
      end: (sheet) => {
        sheet.addRow([]).commit();
        for (const responsible of [
          inventory.responsibleAutomation,
          inventory.responsibleWarehouse,
        ]) {
          const row = sheet.addRow([
            responsible,
            '',
            '',
            inventory.signature,
            '',
            '',
          ]);
          this.addSignatureRow(row);
          row.commit();
        }
      },
    });
  }

  private writeInventoryStatementHead(
    sheet: ExcelJS.Worksheet,
    messages: I18nLocale,
    location: Pick<Location, 'name'>,
    day: string,
    dto: InventoryStatementExportRequestDto,
  ): void {
    const inventory = messages.documents.inventory;
    const common = messages.documents.common;
    sheet.columns = [
      { width: 6 },
      { width: 34 },
      { width: 18 },
      { width: 12 },
      { width: 18 },
      { width: 18 },
    ];

    sheet.mergeCells('A1:F1');
    const title = sheet.getCell('A1');
    title.value = inventory.inventoryStatementTitle;
    title.font = { bold: true, size: 14 };
    title.alignment = { horizontal: 'center', vertical: 'middle' };
    sheet.getRow(1).height = 24;

    sheet.getCell('A2').value = common.location;
    sheet.getCell('B2').value = location.name;
    sheet.getCell('A3').value = common.date;
    sheet.getCell('B3').value = day;
    sheet.getCell('A2').font = { bold: true };
    sheet.getCell('A3').font = { bold: true };
    if (dto.purpose) {
      sheet.getCell('A4').value = inventory.purpose;
      sheet.getCell('B4').value = labelOf(inventory.purposes, dto.purpose);
      sheet.getCell('A4').font = { bold: true };
    }

    sheet.addRow([]);
    const header = sheet.addRow([
      '№',
      inventory.product,
      inventory.sku,
      inventory.baseUnit,
      inventory.accountingQuantity,
      inventory.actualQuantity,
    ]);
    header.eachCell((cell) => {
      cell.font = { bold: true };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFEDEFF3' },
      };
    });
    this.applyInventoryStatementTableStyle(header);
    header.commit();
  }

  private toRow(
    item: InventoryBalanceView,
    messages: I18nLocale,
    { currency, timezone }: Pick<Location, 'currency' | 'timezone'>,
  ): InventoryBalanceRow {
    const inventory = messages.documents.inventory;
    return {
      name: item.name,
      sku: item.sku ?? '',
      barcode: item.barcode ?? '',
      purpose: this.purposeLabel(item, messages),
      unit: productUnitLabelOf(
        messages.productUnit,
        item.unit,
        item.quantityOnHand,
      ),
      quantityOnHand: QuantityUtils.format(item.quantityOnHand),
      averageUnitCost: MoneyUtils.format(item.averageUnitCost),
      stockValue: MoneyUtils.format(item.stockValue),
      currency,
      soldLast30Days: QuantityUtils.format(item.soldLast30Days),
      writtenOffLast30Days: QuantityUtils.format(item.writtenOffLast30Days),
      daysLeft: item.daysLeft === null ? '' : String(item.daysLeft),
      reorderLevel: QuantityUtils.format(item.reorderLevel),
      lowStock: item.lowStock ? inventory.yes : inventory.no,
      outOfStock: item.outOfStock ? inventory.yes : inventory.no,
      updatedAt: item.updatedAt
        ? TimeUtils.zonedDateTimeStr(item.updatedAt, timezone)
        : '',
    };
  }

  private purposeLabel(
    item: ProductPurposeFlags,
    messages: I18nLocale,
  ): string {
    const inventory = messages.documents.inventory;
    if (item.isForSale && item.isForInternalUse) return inventory.purposeBoth;
    return labelOf(
      inventory.purposes,
      item.isForSale ? ProductPurpose.SALE : ProductPurpose.INTERNAL,
    );
  }

  private toMovementRow(
    item: InventoryMovementView,
    messages: I18nLocale,
    { currency, timezone }: Pick<Location, 'currency' | 'timezone'>,
  ): InventoryMovementRow {
    return {
      occurredAt: TimeUtils.zonedDateTimeStr(item.occurredAt, timezone),
      type: labelOf(messages.inventoryMovementType, item.type),
      productName: item.productName,
      productSku: item.productSku ?? '',
      quantityDelta: QuantityUtils.format(item.quantityDelta),
      unitCost: MoneyUtils.format(item.unitCost),
      totalCost: MoneyUtils.format(item.totalCost),
      currency,
      quantityBefore: QuantityUtils.format(item.quantityBefore),
      quantityAfter: QuantityUtils.format(item.quantityAfter),
      document: this.movementTitle(item, messages),
      caption: this.movementCaption(item, messages, currency),
      id: item.id,
      createdAt: TimeUtils.zonedDateTimeStr(item.createdAt, timezone),
    };
  }

  /** «Приход №17», «Продажа №412»: what caused the movement. */
  private movementTitle(
    item: InventoryMovementView,
    messages: I18nLocale,
  ): string {
    if (item.document)
      return `${labelOf(messages.inventoryDocumentType, item.document.type)} №${item.document.number}`;
    if (item.order)
      return `${labelOf(messages.inventoryMovementType, InventoryMovementType.SALE)} №${item.order.number}`;
    return '';
  }

  /** What follows the title: supplier and price, reason, the other location, client. */
  private movementCaption(
    item: InventoryMovementView,
    messages: I18nLocale,
    currency: string,
  ): string {
    const inventory = messages.documents.inventory;
    const { document, order } = item;
    const parts: (string | null)[] = [];
    if (document?.type === InventoryDocumentType.RECEIPT)
      parts.push(
        document.supplierName,
        `${MoneyUtils.format(item.unitCost)} ${currency}`,
      );
    else if (document?.type === InventoryDocumentType.TRANSFER)
      parts.push(
        item.counterpartLocationName &&
          `${
            item.locationId === item.sourceLocationId
              ? inventory.captionTo
              : inventory.captionFrom
          } ${item.counterpartLocationName}`,
      );
    else if (document) parts.push(document.reason);
    else if (order)
      parts.push(order.clientName, order.bookingId && inventory.captionInVisit);
    return parts.filter(Boolean).join(' · ');
  }

  private applyInventoryStatementTableStyle(row: ExcelJS.Row): void {
    for (let column = 1; column <= 6; column += 1) {
      const cell = row.getCell(column);
      cell.border = {
        top: { style: 'thin' },
        left: { style: 'thin' },
        bottom: { style: 'thin' },
        right: { style: 'thin' },
      };
      cell.alignment = {
        vertical: 'middle',
        horizontal: column === 2 || column === 3 ? 'left' : 'center',
        wrapText: true,
      };
    }
  }

  private addSignatureRow(row: ExcelJS.Row): void {
    row.height = 26;
    row.getCell(1).font = { bold: true };
    row.getCell(4).alignment = { horizontal: 'right', vertical: 'bottom' };
    for (const column of [2, 3, 5, 6]) {
      row.getCell(column).border = { bottom: { style: 'medium' } };
    }
  }
}
