import { Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import type { FieldDescriptor } from '../../audit/interfaces/field-descriptor.interface.js';

export type ServiceBundleAuditShape = {
  title: string;
  description: string | null;
  categoryName: string | null;
  imageName: string | null;
  executionMode: string;
  pricingMode: string;
  fixedPrice: Prisma.Decimal | null;
  status: string;
  sortOrder: number;
  people: number | null;
  items: string;
};

export type ServiceBundleAuditSource = {
  title: string;
  description: string | null;
  executionMode: string;
  pricingMode: string;
  fixedPrice: Prisma.Decimal | null;
  status: string;
  sortOrder: number;
  people: number | null;
  category: { name: string } | null;
  imageFile: { fileName: string } | null;
  items: { service: { title: string } }[];
};

export function toServiceBundleAuditShape(
  bundle: ServiceBundleAuditSource,
): ServiceBundleAuditShape {
  return {
    title: bundle.title,
    description: bundle.description,
    categoryName: bundle.category?.name ?? null,
    imageName: bundle.imageFile?.fileName ?? null,
    executionMode: bundle.executionMode,
    pricingMode: bundle.pricingMode,
    fixedPrice: bundle.fixedPrice,
    status: bundle.status,
    sortOrder: bundle.sortOrder,
    people: bundle.people,
    items: bundle.items.map((item) => item.service.title).join(', '),
  };
}

export const SERVICE_BUNDLE_AUDIT_FIELDS: FieldDescriptor<ServiceBundleAuditShape>[] =
  [
    { key: 'title' },
    { key: 'description' },
    { key: 'categoryName' },
    { key: 'imageName' },
    { key: 'executionMode', i18n: 'executionMode' },
    { key: 'pricingMode', i18n: 'bundlePricingMode' },
    {
      key: 'fixedPrice',
      format: (v) => (v == null ? '—' : MoneyUtils.format(v as Prisma.Decimal)),
    },
    { key: 'status' },
    { key: 'sortOrder' },
    { key: 'people' },
    { key: 'items' },
  ];
