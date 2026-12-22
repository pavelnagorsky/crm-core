import { HttpStatus, Injectable } from '@nestjs/common';
import { InventoryDocumentType, Prisma, ProductUnit } from '@prisma/client';
import { fitsDecimal } from '../../../shared/database/columns/fits-decimal.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { UnitCostUtils } from '../../../shared/money/unit-cost.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { InventoryDocumentItemDto } from '../dto/inventory-document-item.dto.js';
import { InventoryDocumentItemValues } from '../interfaces/inventory-document-item-values.interface.js';
import { InventoryPackaging } from '../interfaces/inventory-packaging.interface.js';

@Injectable()
export class InventoryDocumentItemCalculator {
  normalize(
    type: InventoryDocumentType,
    item: InventoryDocumentItemDto,
    baseUnit: ProductUnit,
    packaging?: InventoryPackaging,
  ): InventoryDocumentItemValues {
    if (item.packagingId != null) {
      return this.normalizePackaging(type, item, baseUnit, packaging);
    }
    if (
      item.quantity == null ||
      item.packageQuantity != null ||
      item.packageUnitCost != null
    )
      this.invalid();
    return this.normalizeValues(
      type,
      new Prisma.Decimal(item.quantity),
      item.unitCost == null ? null : new Prisma.Decimal(item.unitCost),
      baseUnit,
      new Prisma.Decimal(1),
    );
  }

  private normalizePackaging(
    type: InventoryDocumentType,
    item: InventoryDocumentItemDto,
    baseUnit: ProductUnit,
    packaging?: InventoryPackaging,
  ): InventoryDocumentItemValues {
    if (
      type !== InventoryDocumentType.RECEIPT ||
      !packaging ||
      packaging.id !== item.packagingId ||
      packaging.productId !== item.productId ||
      item.quantity != null ||
      item.unitCost != null ||
      item.packageQuantity == null ||
      item.packageUnitCost == null
    ) {
      throw new AppException(
        ErrorCode.INVENTORY_PACKAGING_INVALID,
        HttpStatus.BAD_REQUEST,
      );
    }
    const packageQuantity = new Prisma.Decimal(item.packageQuantity);
    const packageUnitCost = new Prisma.Decimal(item.packageUnitCost);
    if (!packageQuantity.isInteger()) this.invalid();
    const values = this.normalizeValues(
      type,
      packageQuantity,
      packageUnitCost,
      baseUnit,
      packaging.quantityInBaseUnit,
    );
    return {
      ...values,
      packagingId: packaging.id,
      packagingName: packaging.name,
      packagingFactor: packaging.quantityInBaseUnit,
      packageQuantity,
      packageUnitCost,
    };
  }

  private normalizeValues(
    type: InventoryDocumentType,
    enteredQuantity: Prisma.Decimal,
    enteredCost: Prisma.Decimal | null,
    baseUnit: ProductUnit,
    factor: Prisma.Decimal,
  ): InventoryDocumentItemValues {
    const quantity = enteredQuantity.mul(factor);
    if (
      !fitsDecimal(enteredQuantity, 14, 3) ||
      !fitsDecimal(quantity, 14, 3) ||
      (baseUnit === ProductUnit.PIECE && !quantity.isInteger())
    ) {
      throw new AppException(
        ErrorCode.INVENTORY_QUANTITY_INVALID,
        HttpStatus.BAD_REQUEST,
      );
    }
    if (
      type === InventoryDocumentType.ADJUSTMENT
        ? quantity.isZero()
        : quantity.lte(0)
    )
      this.invalid();
    if (
      enteredCost != null &&
      (enteredCost.lt(0) || !fitsDecimal(enteredCost, 12, 2))
    )
      this.invalid();
    const needsCost =
      type === InventoryDocumentType.RECEIPT ||
      (type === InventoryDocumentType.ADJUSTMENT && quantity.gt(0));
    if (needsCost && enteredCost == null) {
      throw new AppException(
        ErrorCode.INVENTORY_UNIT_COST_REQUIRED,
        HttpStatus.BAD_REQUEST,
      );
    }
    if (
      type !== InventoryDocumentType.RECEIPT &&
      type !== InventoryDocumentType.ADJUSTMENT &&
      enteredCost != null
    )
      this.invalid();
    const totalCost =
      enteredCost == null
        ? null
        : MoneyUtils.quantize(enteredQuantity.mul(enteredCost));
    const unitCost =
      enteredCost == null
        ? null
        : UnitCostUtils.quantize(enteredCost.div(factor));
    if (
      (totalCost != null && !fitsDecimal(totalCost, 14, 2)) ||
      (unitCost != null && !fitsDecimal(unitCost, 18, 8))
    )
      this.invalid();
    return {
      quantity,
      unitCost,
      totalCost,
      packagingId: null,
      packagingName: null,
      packagingFactor: null,
      packageQuantity: null,
      packageUnitCost: null,
      countedQuantity: null,
    };
  }

  /**
   * A line of an adjustment by count. `quantity` is the difference from the stock now (a
   * preview in a draft: it is taken again under the lock at posting). The cost is the price
   * entered for a surplus, if any.
   */
  normalizeCounted(
    type: InventoryDocumentType,
    item: InventoryDocumentItemDto,
    baseUnit: ProductUnit,
    quantityOnHand: Prisma.Decimal,
  ): InventoryDocumentItemValues {
    if (
      type !== InventoryDocumentType.ADJUSTMENT ||
      item.countedQuantity == null ||
      item.quantity != null ||
      item.packagingId != null ||
      item.packageQuantity != null ||
      item.packageUnitCost != null
    )
      this.invalid();
    const counted = new Prisma.Decimal(item.countedQuantity);
    if (
      !fitsDecimal(counted, 14, 3) ||
      (baseUnit === ProductUnit.PIECE && !counted.isInteger())
    ) {
      throw new AppException(
        ErrorCode.INVENTORY_QUANTITY_INVALID,
        HttpStatus.BAD_REQUEST,
      );
    }
    const enteredCost =
      item.unitCost == null ? null : new Prisma.Decimal(item.unitCost);
    if (
      enteredCost != null &&
      (enteredCost.lt(0) || !fitsDecimal(enteredCost, 12, 2))
    )
      this.invalid();
    const quantity = counted.minus(quantityOnHand);
    const surplusCost = quantity.gt(0) ? enteredCost : null;
    return {
      quantity,
      unitCost: surplusCost == null ? null : UnitCostUtils.quantize(surplusCost),
      totalCost:
        surplusCost == null
          ? null
          : MoneyUtils.quantize(quantity.mul(surplusCost)),
      packagingId: null,
      packagingName: null,
      packagingFactor: null,
      packageQuantity: null,
      packageUnitCost: null,
      countedQuantity: counted,
    };
  }

  /**
   * The line of an adjustment by count at posting, under the lock of the balance: the
   * difference from the stock now and, for a surplus, its price. The price is the one of the
   * line, otherwise the average cost. A line with no difference has no price and no movement.
   */
  settleCounted(
    counted: Prisma.Decimal,
    quantityOnHand: Prisma.Decimal,
    lineUnitCost: Prisma.Decimal | null,
    averageUnitCost: Prisma.Decimal,
  ): { quantity: Prisma.Decimal; unitCost: Prisma.Decimal | null; totalCost: Prisma.Decimal | null } {
    const quantity = counted.minus(quantityOnHand);
    if (!quantity.gt(0)) return { quantity, unitCost: null, totalCost: null };
    const unitCost = lineUnitCost ?? averageUnitCost;
    const totalCost = MoneyUtils.quantize(quantity.mul(unitCost));
    if (!fitsDecimal(totalCost, 14, 2)) this.invalid();
    return { quantity, unitCost, totalCost };
  }

  private invalid(): never {
    throw new AppException(
      ErrorCode.INVENTORY_DOCUMENT_INVALID,
      HttpStatus.BAD_REQUEST,
    );
  }
}
