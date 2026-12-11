import { EmailChipTone } from '../../enums/email-chip-tone.enum.js';
import { EmailChipColors } from '../../interfaces/email-chip-colors.interface.js';

/** Chip tone per template, or per `template.variant` when the variants differ. */
export const EMAIL_CHIP_TONES: Record<string, EmailChipTone> = {
  'access-invitation': EmailChipTone.SUCCESS,
  'booking-pending': EmailChipTone.WARNING,
  'booking-confirmed': EmailChipTone.SUCCESS,
  'booking-status-changed.CONFIRMED': EmailChipTone.SUCCESS,
  'booking-status-changed.RESCHEDULED': EmailChipTone.INFO,
  'booking-status-changed.CANCELLED': EmailChipTone.ERROR,
  'review-request': EmailChipTone.SUCCESS,
  'certificate-link': EmailChipTone.SUCCESS,
  'certificate-redeemed': EmailChipTone.INFO,
  'certificate-expiring': EmailChipTone.WARNING,
  'abonement-expiring': EmailChipTone.WARNING,
  'staff-booking-event.CREATED_ONLINE': EmailChipTone.SUCCESS,
  'staff-booking-event.REQUESTED': EmailChipTone.WARNING,
  'staff-booking-event.RESCHEDULED_BY_CLIENT': EmailChipTone.INFO,
  'staff-booking-event.CANCELLED_BY_CLIENT': EmailChipTone.ERROR,
  'staff-booking-event.CREATED': EmailChipTone.SUCCESS,
  'staff-booking-event.CHANGED': EmailChipTone.INFO,
  'staff-booking-event.CANCELLED': EmailChipTone.ERROR,
  'staff-booking-event.UNASSIGNED': EmailChipTone.ERROR,
  'staff-booking-event.REVIEW': EmailChipTone.SECONDARY,
  'staff-booking-event.SMS_FAILED': EmailChipTone.WARNING,
  'staff-sms-service-failed': EmailChipTone.ERROR,
  'staff-low-stock': EmailChipTone.WARNING,
  'staff-requests-unanswered': EmailChipTone.WARNING,
  'staff-schedule-ending': EmailChipTone.WARNING,
  'staff-sms-balance-low': EmailChipTone.WARNING,
  'staff-certificates-expiring': EmailChipTone.WARNING,
  'staff-abonements-expiring': EmailChipTone.WARNING,
  'subscription-trial-ending': EmailChipTone.WARNING,
  'subscription-period-ending': EmailChipTone.WARNING,
  'subscription-access-ended': EmailChipTone.ERROR,
  'subscription-access-limited': EmailChipTone.ERROR,
  'subscription-payment-requested': EmailChipTone.INFO,
  'subscription-payment-received': EmailChipTone.SUCCESS,
  'admin-subscription-payment-requested': EmailChipTone.INFO,
  'smtp-test': EmailChipTone.SUCCESS,
  'phone-sms-alert': EmailChipTone.WARNING,
  'support-request-forwarded': EmailChipTone.INFO,
  'feedback-forwarded': EmailChipTone.SUCCESS,
};

/** Klendo product palette: "lighter" background with "dark" text. */
export const EMAIL_CHIP_COLORS: Record<EmailChipTone, EmailChipColors> = {
  [EmailChipTone.SUCCESS]: { background: '#DBF6E5', color: '#007867' },
  [EmailChipTone.WARNING]: { background: '#FFF5CC', color: '#B76E00' },
  [EmailChipTone.INFO]: { background: '#D6F4F9', color: '#006C9C' },
  [EmailChipTone.ERROR]: { background: '#FFE9D5', color: '#B71D18' },
  [EmailChipTone.SECONDARY]: { background: '#EFD6FF', color: '#5119B7' },
};
