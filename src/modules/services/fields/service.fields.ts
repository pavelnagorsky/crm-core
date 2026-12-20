import { Prisma, type Service } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import type { FieldDescriptor } from '../../audit/interfaces/field-descriptor.interface.js';

export type ServiceAuditShape = {
  title: Service['title'];
  price: Service['price'];
  durationMinutes: Service['durationMinutes'];
  durationMinMinutes: Service['durationMinMinutes'];
  durationMaxMinutes: Service['durationMaxMinutes'];
  durationStepMinutes: Service['durationStepMinutes'];
  bufferMinutes: Service['bufferMinutes'];
  description: Service['description'];
  status: Service['status'];
  sortOrder: Service['sortOrder'];
  repeatIntervalDays: Service['repeatIntervalDays'];
  maxPartySize: Service['maxPartySize'];
  groupSeats: Service['groupSeats'];
  seatsPerBooking: Service['seatsPerBooking'];
  peopleMax: Service['peopleMax'];
  peopleIncluded: Service['peopleIncluded'];
  extraPersonPrice: Service['extraPersonPrice'];
  categoryName: string | null;
  imageName: string | null;
};

export type ServiceAuditSource = {
  title: string;
  price: Prisma.Decimal;
  durationMinutes: number;
  durationMinMinutes: number | null;
  durationMaxMinutes: number | null;
  durationStepMinutes: number | null;
  bufferMinutes: number;
  description: string | null;
  status: Service['status'];
  sortOrder: number;
  repeatIntervalDays: number | null;
  maxPartySize: number | null;
  groupSeats: number | null;
  seatsPerBooking: number | null;
  peopleMax: number | null;
  peopleIncluded: number | null;
  extraPersonPrice: Prisma.Decimal | null;
  category: { name: string } | null;
  imageFile: { fileName: string } | null;
};

export function toServiceAuditShape(
  service: ServiceAuditSource,
): ServiceAuditShape {
  return {
    title: service.title,
    price: service.price,
    durationMinutes: service.durationMinutes,
    durationMinMinutes: service.durationMinMinutes,
    durationMaxMinutes: service.durationMaxMinutes,
    durationStepMinutes: service.durationStepMinutes,
    bufferMinutes: service.bufferMinutes,
    description: service.description,
    status: service.status,
    sortOrder: service.sortOrder,
    repeatIntervalDays: service.repeatIntervalDays,
    maxPartySize: service.maxPartySize,
    groupSeats: service.groupSeats,
    seatsPerBooking: service.seatsPerBooking,
    peopleMax: service.peopleMax,
    peopleIncluded: service.peopleIncluded,
    extraPersonPrice: service.extraPersonPrice,
    categoryName: service.category?.name ?? null,
    imageName: service.imageFile?.fileName ?? null,
  };
}

export const SERVICE_AUDIT_FIELDS: FieldDescriptor<ServiceAuditShape>[] = [
  { key: 'title' },
  {
    key: 'price',
    format: (v) => (v == null ? '—' : MoneyUtils.format(v as Prisma.Decimal)),
  },
  { key: 'durationMinutes' },
  { key: 'durationMinMinutes' },
  { key: 'durationMaxMinutes' },
  { key: 'durationStepMinutes' },
  { key: 'bufferMinutes' },
  { key: 'description' },
  { key: 'status' },
  { key: 'sortOrder' },
  { key: 'repeatIntervalDays' },
  { key: 'maxPartySize' },
  { key: 'groupSeats' },
  { key: 'seatsPerBooking' },
  { key: 'peopleMax' },
  { key: 'peopleIncluded' },
  {
    key: 'extraPersonPrice',
    format: (v) => (v == null ? '—' : MoneyUtils.format(v as Prisma.Decimal)),
  },
  { key: 'categoryName' },
  { key: 'imageName' },
];
