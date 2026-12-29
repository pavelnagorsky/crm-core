import { ErrorCodeEntry } from '../interfaces/error-code-entry.interface.js';

export const ErrorCode = {
  BOOKING_IDEMPOTENCY_CONFLICT: {
    code: 'BOOKING_IDEMPOTENCY_CONFLICT',
    message:
      'This idempotency key has already been used for a different or removed booking request',
  },
  // system
  INTERNAL_ERROR: { code: 'INTERNAL_ERROR', message: 'Internal server error' },
  VALIDATION_ERROR: { code: 'VALIDATION_ERROR', message: 'Validation failed' },
  BAD_REQUEST: { code: 'BAD_REQUEST', message: 'Bad request' },
  UNAUTHORIZED: { code: 'UNAUTHORIZED', message: 'Unauthorized' },
  FORBIDDEN: { code: 'FORBIDDEN', message: 'Forbidden' },
  NOT_FOUND: { code: 'NOT_FOUND', message: 'Not found' },

  // auth
  EMAIL_ALREADY_IN_USE: {
    code: 'EMAIL_ALREADY_IN_USE',
    message: 'Email already in use',
  },
  PHONE_ALREADY_IN_USE: {
    code: 'PHONE_ALREADY_IN_USE',
    message: 'Phone number already in use',
  },
  INVALID_CREDENTIALS: {
    code: 'INVALID_CREDENTIALS',
    message: 'Invalid credentials',
  },
  EMAIL_NOT_CONFIRMED: {
    code: 'EMAIL_NOT_CONFIRMED',
    message: 'Email not confirmed',
  },
  EMAIL_ALREADY_CONFIRMED: {
    code: 'EMAIL_ALREADY_CONFIRMED',
    message: 'Email already confirmed',
  },
  PASSWORD_NOT_SET: { code: 'PASSWORD_NOT_SET', message: 'Password not set' },
  INVALID_RESET_CODE: {
    code: 'INVALID_RESET_CODE',
    message: 'Invalid or expired reset code',
  },
  RESET_CODE_RESEND_TOO_SOON: {
    code: 'RESET_CODE_RESEND_TOO_SOON',
    message: 'Please wait before requesting a new code',
  },
  EMAIL_CONFIRMATION_RESEND_TOO_SOON: {
    code: 'EMAIL_CONFIRMATION_RESEND_TOO_SOON',
    message: 'Please wait before requesting a new confirmation email',
  },

  // user
  USER_NOT_FOUND: { code: 'USER_NOT_FOUND', message: 'User not found' },
  USER_HAS_NO_EMAIL: {
    code: 'USER_HAS_NO_EMAIL',
    message: 'The user has no email',
  },
  CANNOT_END_OWN_SESSIONS: {
    code: 'CANNOT_END_OWN_SESSIONS',
    message: 'You cannot end your own sessions here',
  },

  // platform admin
  PLATFORM_REQUEST_NOT_FOUND: {
    code: 'PLATFORM_REQUEST_NOT_FOUND',
    message: 'Request not found',
  },
  PLATFORM_REQUEST_CONTACT_REQUIRED: {
    code: 'PLATFORM_REQUEST_CONTACT_REQUIRED',
    message: 'Phone or email is required',
  },
  PLATFORM_REQUEST_LINK_NOT_FOUND: {
    code: 'PLATFORM_REQUEST_LINK_NOT_FOUND',
    message: 'There is no such person or business',
  },
  PLATFORM_REQUEST_LED_BY_TELEGRAM: {
    code: 'PLATFORM_REQUEST_LED_BY_TELEGRAM',
    message: 'The talk goes in Telegram, its status follows the topic',
  },
  PLATFORM_REQUEST_HAS_NO_EMAIL: {
    code: 'PLATFORM_REQUEST_HAS_NO_EMAIL',
    message: 'The person left no email to answer to',
  },
  ATTENTION_CANNOT_BE_SNOOZED: {
    code: 'ATTENTION_CANNOT_BE_SNOOZED',
    message: 'This is to be done or closed, not put off',
  },

  // brand / locations
  BUSINESS_HAS_OPEN_BOOKINGS: {
    code: 'BUSINESS_HAS_OPEN_BOOKINGS',
    message:
      'Cancel or complete open current and upcoming bookings before deleting the business',
  },
  LOCATION_ANCHORS_IMMUTABLE: {
    code: 'LOCATION_ANCHORS_IMMUTABLE',
    message:
      'Country, currency, and timezone cannot be changed after location creation',
  },

  // services
  CATEGORY_NAME_EXISTS: {
    code: 'CATEGORY_NAME_EXISTS',
    message: 'Category name already exists in this business',
  },
  SERVICE_IN_USE: {
    code: 'SERVICE_IN_USE',
    message:
      'Service cannot be deleted because it is used in bookings or compensation plans',
  },
  SERVICE_STATUS_ALREADY_SET: {
    code: 'SERVICE_STATUS_ALREADY_SET',
    message: 'Service already has this status',
  },
  BUNDLE_FIXED_PRICE_REQUIRED: {
    code: 'BUNDLE_FIXED_PRICE_REQUIRED',
    message: 'Fixed-price bundle must have a fixed price',
  },
  BUNDLE_PRICE_MODE_INVALID: {
    code: 'BUNDLE_PRICE_MODE_INVALID',
    message: 'Bundle pricing mode does not match fixed price value',
  },
  BUNDLE_ITEMS_INVALID: {
    code: 'BUNDLE_ITEMS_INVALID',
    message: 'Bundle must contain between 2 and 10 services',
  },

  // clients
  CLIENT_PHONE_EXISTS: {
    code: 'CLIENT_PHONE_EXISTS',
    message: 'A client with this phone number already exists in this business',
  },
  CLIENT_BANNED: {
    code: 'CLIENT_BANNED',
    message: 'Online booking is not available for this phone number',
  },
  CLIENT_BAN_ALREADY_SET: {
    code: 'CLIENT_BAN_ALREADY_SET',
    message: 'Client ban is already in this state',
  },
  CLIENT_IMPORT_FILE_MISSING: {
    code: 'CLIENT_IMPORT_FILE_MISSING',
    message: 'Import file is missing',
  },
  CLIENT_IMPORT_FILE_TOO_LARGE: {
    code: 'CLIENT_IMPORT_FILE_TOO_LARGE',
    message: 'Import file exceeds the maximum allowed size',
  },
  CLIENT_IMPORT_FILE_UNSUPPORTED: {
    code: 'CLIENT_IMPORT_FILE_UNSUPPORTED',
    message: 'Import file must be an .xlsx spreadsheet',
  },
  CLIENT_IMPORT_FILE_CORRUPT: {
    code: 'CLIENT_IMPORT_FILE_CORRUPT',
    message: 'Import file could not be read',
  },
  CLIENT_IMPORT_MISSING_COLUMNS: {
    code: 'CLIENT_IMPORT_MISSING_COLUMNS',
    message: 'Import file is missing required columns',
  },
  CLIENT_IMPORT_FILE_EMPTY: {
    code: 'CLIENT_IMPORT_FILE_EMPTY',
    message: 'Import file has no client rows',
  },
  CLIENT_IMPORT_TOO_MANY_ROWS: {
    code: 'CLIENT_IMPORT_TOO_MANY_ROWS',
    message: 'Import file exceeds the row limit',
  },

  // staff
  STAFF_STATUS_ALREADY_SET: {
    code: 'STAFF_STATUS_ALREADY_SET',
    message: 'Staff member already has this status',
  },
  STAFF_RESOURCE_FIELDS: {
    code: 'STAFF_RESOURCE_FIELDS',
    message:
      'A resource has no contacts, job title, payroll fields or personal prices',
  },
  STAFF_PERSON_COUNT: {
    code: 'STAFF_PERSON_COUNT',
    message: 'People are created one at a time: count is for resources',
  },
  STAFF_RESOURCE_NO_ACCESS: {
    code: 'STAFF_RESOURCE_NO_ACCESS',
    message: 'A resource cannot get a login',
  },
  STAFF_RESOURCE_NO_PAYROLL: {
    code: 'STAFF_RESOURCE_NO_PAYROLL',
    message: 'A resource has no pay scheme or earnings',
  },
  STAFF_SHIFTS_RESOURCE: {
    code: 'STAFF_SHIFTS_RESOURCE',
    message: 'Shifts for several staff members are only for people',
  },
  SERVICE_PERFORMER_KIND_MISMATCH: {
    code: 'SERVICE_PERFORMER_KIND_MISMATCH',
    message:
      'A service of people is performed by people, a service of resources by resources',
  },
  SERVICE_PERFORMER_KIND_LOCKED: {
    code: 'SERVICE_PERFORMER_KIND_LOCKED',
    message: 'Who performs a service is set when it is created',
  },
  SERVICE_DURATION_MODE_LOCKED: {
    code: 'SERVICE_DURATION_MODE_LOCKED',
    message: 'Hourly or per visit is set when a service is created',
  },
  SERVICE_DURATION_RANGE_INVALID: {
    code: 'SERVICE_DURATION_RANGE_INVALID',
    message: 'Hourly duration: from, to, step and default do not fit together',
  },
  SERVICE_PEOPLE_INVALID: {
    code: 'SERVICE_PEOPLE_INVALID',
    message:
      'Guests: included more than the maximum, or guests on a service of people',
  },
  SERVICE_PARTY_MODE_CONFLICT: {
    code: 'SERVICE_PARTY_MODE_CONFLICT',
    message:
      'A service of resources has either several resources or guests, not both',
  },
  SERVICE_KIND_LOCKED: {
    code: 'SERVICE_KIND_LOCKED',
    message: 'Individual or group is set when a service is created',
  },
  SERVICE_GROUP_INVALID: {
    code: 'SERVICE_GROUP_INVALID',
    message:
      'A group service is led by people, has one length and 1-200 seats, and one booking takes no more seats than the class has',
  },
  SERVICE_BUNDLE_GROUP_SERVICE: {
    code: 'SERVICE_BUNDLE_GROUP_SERVICE',
    message: 'A group service cannot be part of a bundle',
  },
  SERVICE_BUNDLE_HOURLY: {
    code: 'SERVICE_BUNDLE_HOURLY',
    message: 'An hourly service cannot be part of a bundle',
  },
  SERVICE_BUNDLE_GUESTS: {
    code: 'SERVICE_BUNDLE_GUESTS',
    message: 'A service with guests cannot be part of a bundle',
  },
  ABONEMENT_HOURLY_SERVICE: {
    code: 'ABONEMENT_HOURLY_SERVICE',
    message: 'An hourly service cannot be part of an abonement',
  },
  BOOKING_DURATION_INVALID: {
    code: 'BOOKING_DURATION_INVALID',
    message: 'The duration does not fit the service',
  },
  BOOKING_PEOPLE_INVALID: {
    code: 'BOOKING_PEOPLE_INVALID',
    message: 'The number of guests does not fit the service',
  },
  BOOKING_STAFF_PARTY_CONFLICT: {
    code: 'BOOKING_STAFF_PARTY_CONFLICT',
    message: 'Several resources are picked by the system, not by the guest',
  },
  STAFF_HAS_BOOKINGS: {
    code: 'STAFF_HAS_BOOKINGS',
    message:
      'Staff member cannot be deleted because they have associated bookings',
  },

  // files
  FILE_TOO_LARGE: {
    code: 'FILE_TOO_LARGE',
    message: 'File exceeds the maximum allowed size',
  },
  FILE_INVALID_TYPE: {
    code: 'FILE_INVALID_TYPE',
    message: 'File type is not allowed',
  },
  FILE_UPLOAD_FAILED: {
    code: 'FILE_UPLOAD_FAILED',
    message: 'Failed to upload file to storage',
  },
  FILE_NOT_FOUND: { code: 'FILE_NOT_FOUND', message: 'File not found' },
  FILE_DELETE_FAILED: {
    code: 'FILE_DELETE_FAILED',
    message: 'Failed to delete file from storage',
  },

  // bookings
  BOOKING_NOT_AVAILABLE: {
    code: 'BOOKING_NOT_AVAILABLE',
    message: 'Online booking is not available for this business',
  },
  BOOKING_ALREADY_CANCELLED: {
    code: 'BOOKING_ALREADY_CANCELLED',
    message: 'Booking is already cancelled',
  },
  BOOKING_BUSINESS_NOT_FOUND: {
    code: 'BOOKING_BUSINESS_NOT_FOUND',
    message: 'Business not found',
  },
  BOOKING_SERVICE_NOT_FOUND: {
    code: 'BOOKING_SERVICE_NOT_FOUND',
    message: 'Service not found',
  },
  BOOKING_BUNDLE_NOT_FOUND: {
    code: 'BOOKING_BUNDLE_NOT_FOUND',
    message: 'Bundle not found',
  },
  BOOKING_BUNDLE_CHANGED: {
    code: 'BOOKING_BUNDLE_CHANGED',
    message: 'Bundle services changed while booking, select the bundle again',
  },
  PRICE_CHANGED: {
    code: 'PRICE_CHANGED',
    message: 'The price changed, confirm the new total',
  },
  BOOKING_STAFF_CHANGED: {
    code: 'BOOKING_STAFF_CHANGED',
    message: 'The staff member shown is no longer free, confirm the new one',
  },
  BOOKING_PARTY_NOT_ALLOWED: {
    code: 'BOOKING_PARTY_NOT_ALLOWED',
    message: 'The service does not take that many people in one booking',
  },
  BOOKING_TOO_MANY_LINES: {
    code: 'BOOKING_TOO_MANY_LINES',
    message: 'Too many services and people in one booking',
  },
  BOOKING_CLIENT_SHARE_REQUIRED: {
    code: 'BOOKING_CLIENT_SHARE_REQUIRED',
    message:
      'The client keeps a service while guests have it: remove a guest line instead',
  },
  BOOKING_STAGES_INVALID: {
    code: 'BOOKING_STAGES_INVALID',
    message: 'Stages of the lines must go 0, 1, 2 without gaps',
  },
  BOOKING_STAFF_ASSIGNMENT_CONFLICT: {
    code: 'BOOKING_STAFF_ASSIGNMENT_CONFLICT',
    message: 'Conflicting staff assignment sources',
  },
  BOOKING_STAFF_ASSIGNMENT_INVALID: {
    code: 'BOOKING_STAFF_ASSIGNMENT_INVALID',
    message:
      'Staff assignments must reference unique services or items in the booking selection, and one staff member cannot take every line of a stage',
  },
  BOOKING_STAFF_ASSIGNMENT_OVERLAP: {
    code: 'BOOKING_STAFF_ASSIGNMENT_OVERLAP',
    message:
      'A staff member cannot perform overlapping services or two lines of one stage',
  },
  BOOKING_SELECTION_CONFLICT: {
    code: 'BOOKING_SELECTION_CONFLICT',
    message: 'Set either services or a bundle, not both',
  },
  BOOKING_ITEM_NOT_FOUND: {
    code: 'BOOKING_ITEM_NOT_FOUND',
    message: 'Booking item not found',
  },
  BOOKING_COMPOSITION_LOCKED: {
    code: 'BOOKING_COMPOSITION_LOCKED',
    message: 'Services of a cancelled booking or a no-show cannot be changed',
  },
  BOOKING_ITEMS_REQUIRED: {
    code: 'BOOKING_ITEMS_REQUIRED',
    message: 'A booking keeps at least one service',
  },
  BOOKING_ITEM_ON_ABONEMENT: {
    code: 'BOOKING_ITEM_ON_ABONEMENT',
    message:
      'The service of a completed visit is written off an abonement: take the visit back into work first',
  },
  BOOKING_STAFF_NOT_FOUND: {
    code: 'BOOKING_STAFF_NOT_FOUND',
    message: 'Staff member not found or does not perform this service',
  },
  BOOKING_SLOT_UNAVAILABLE: {
    code: 'BOOKING_SLOT_UNAVAILABLE',
    message: 'The requested slot is not available',
  },
  BOOKING_CLIENT_ACTION_UNAVAILABLE: {
    code: 'BOOKING_CLIENT_ACTION_UNAVAILABLE',
    message:
      'Only upcoming pending or confirmed bookings can be managed by the client',
  },
  BOOKING_CLIENT_CHANGE_DEADLINE_PASSED: {
    code: 'BOOKING_CLIENT_CHANGE_DEADLINE_PASSED',
    message:
      'The location does not let the client move or cancel this booking online any more',
  },
  BOOKING_CANNOT_CONFIRM: {
    code: 'BOOKING_CANNOT_CONFIRM',
    message: 'Only an upcoming pending booking can be confirmed',
  },
  BOOKING_CANNOT_COMPLETE: {
    code: 'BOOKING_CANNOT_COMPLETE',
    message:
      'A cancelled or missed visit cannot be completed together with others',
  },
  BOOKING_LINK_NOT_FOUND: {
    code: 'BOOKING_LINK_NOT_FOUND',
    message: 'Booking link not found',
  },
  BOOKING_INVALID_INTERVAL: {
    code: 'BOOKING_INVALID_INTERVAL',
    message: 'Booking end time must be after start time',
  },
  BOOKING_CUSTOM_TIME_MANUAL_ONLY: {
    code: 'BOOKING_CUSTOM_TIME_MANUAL_ONLY',
    message: 'Only manual bookings can use custom time',
  },
  BOOKING_TRAFFIC_SOURCE_READ_ONLY: {
    code: 'BOOKING_TRAFFIC_SOURCE_READ_ONLY',
    message: 'The source of an online booking cannot be changed',
  },
  TRAFFIC_SOURCE_DETAIL_WITHOUT_SOURCE: {
    code: 'TRAFFIC_SOURCE_DETAIL_WITHOUT_SOURCE',
    message: 'A source detail needs a source',
  },
  BOOKING_STATUS_BEFORE_START: {
    code: 'BOOKING_STATUS_BEFORE_START',
    message:
      'A visit that has not started yet cannot be completed or marked as a no-show',
  },
  BOOKING_CLIENT_CONTACTS_REQUIRED: {
    code: 'BOOKING_CLIENT_CONTACTS_REQUIRED',
    message: 'Client first name and phone are required',
  },
  BOOKING_CLIENT_NOT_FOUND: {
    code: 'BOOKING_CLIENT_NOT_FOUND',
    message: 'Client not found in this brand',
  },
  BOOKING_CLIENT_CONFLICT: {
    code: 'BOOKING_CLIENT_CONFLICT',
    message: 'Set either a client or an anonymous booking, not both',
  },
  BOOKING_OWN_STAFF_REQUIRED: {
    code: 'BOOKING_OWN_STAFF_REQUIRED',
    message: 'You can only create bookings in which you perform a service',
  },
  BOOKING_NO_STAFF_AVAILABLE: {
    code: 'BOOKING_NO_STAFF_AVAILABLE',
    message: 'No staff available for this service at the requested time',
  },
  BOOKING_SLOT_RANGE_TOO_LONG: {
    code: 'BOOKING_SLOT_RANGE_TOO_LONG',
    message: 'Date range cannot exceed 62 days',
  },
  BOOKING_RATE_LIMITED: {
    code: 'BOOKING_RATE_LIMITED',
    message: 'Too many booking attempts. Try again later',
  },
  BOOKING_CHANNEL_CONFLICT: {
    code: 'BOOKING_CHANNEL_CONFLICT',
    message: 'Set either a booking page or a booking widget, not both',
  },

  // booking channels
  BOOKING_PAGE_ALREADY_EXISTS: {
    code: 'BOOKING_PAGE_ALREADY_EXISTS',
    message: 'A booking page already exists for this location',
  },
  BOOKING_PAGE_NOT_FOUND: {
    code: 'BOOKING_PAGE_NOT_FOUND',
    message: 'Booking page not found',
  },
  BOOKING_PAGE_MOVED: {
    code: 'BOOKING_PAGE_MOVED',
    message: 'The booking page moved to another address',
  },
  BOOKING_PAGE_SLUG_TAKEN: {
    code: 'BOOKING_PAGE_SLUG_TAKEN',
    message: 'This slug is already used',
  },
  BOOKING_PAGE_SLUG_RESERVED: {
    code: 'BOOKING_PAGE_SLUG_RESERVED',
    message: 'This slug is reserved',
  },
  BOOKING_PAGE_COVER_INVALID: {
    code: 'BOOKING_PAGE_COVER_INVALID',
    message: 'Cover must be an image uploaded for this business',
  },
  BOOKING_WIDGET_NOT_FOUND: {
    code: 'BOOKING_WIDGET_NOT_FOUND',
    message: 'Booking widget not found',
  },
  BOOKING_WIDGET_TITLE_EXISTS: {
    code: 'BOOKING_WIDGET_TITLE_EXISTS',
    message: 'A widget with this title already exists in this business',
  },
  BOOKING_CHANNEL_STATUS_ALREADY_SET: {
    code: 'BOOKING_CHANNEL_STATUS_ALREADY_SET',
    message: 'Booking channel already has this status',
  },
  BOOKING_CHANNEL_CLOSED: {
    code: 'BOOKING_CHANNEL_CLOSED',
    message: 'Online booking is closed for this business',
  },
  BOOKING_CHANNEL_NOT_BOOKABLE: {
    code: 'BOOKING_CHANNEL_NOT_BOOKABLE',
    message:
      'Publish requires an active service assigned to an active staff member',
  },
  BOOKING_CHANNEL_NO_SCHEDULE: {
    code: 'BOOKING_CHANNEL_NO_SCHEDULE',
    message: 'Publish requires staff shifts from today on',
  },
  BOOKING_CHANNEL_LOCATIONS_INVALID: {
    code: 'BOOKING_CHANNEL_LOCATIONS_INVALID',
    message:
      'Locations must be unique active locations of this brand; a network page needs two or more, a widget keeps its own location',
  },
  BOOKING_NETWORK_PAGE_EXISTS: {
    code: 'BOOKING_NETWORK_PAGE_EXISTS',
    message: 'The brand already has a network booking page',
  },
  LOCATION_FEATURES_INVALID: {
    code: 'LOCATION_FEATURES_INVALID',
    message:
      'Turn on booking to people or renting places; group classes need booking to people',
  },
  LOCATION_HOURS_INVALID: {
    code: 'LOCATION_HOURS_INVALID',
    message:
      'Hours are invalid: a weekday twice, close not after open or past 24:00, dates out of order or in the past, or too many special hours',
  },
  LOCATION_HOURS_OVERRIDE_NOT_FOUND: {
    code: 'LOCATION_HOURS_OVERRIDE_NOT_FOUND',
    message: 'Special hours not found',
  },
  GROUP_SESSION_SERVICE_NOT_GROUP: {
    code: 'GROUP_SESSION_SERVICE_NOT_GROUP',
    message: 'Only a group service has sessions',
  },
  GROUP_SESSION_STAFF_NO_SERVICE: {
    code: 'GROUP_SESSION_STAFF_NO_SERVICE',
    message: 'This staff member does not perform the service',
  },
  GROUP_SESSION_STAFF_BUSY: {
    code: 'GROUP_SESSION_STAFF_BUSY',
    message:
      'The staff member is busy at this time; change the time or the staff member',
  },
  GROUP_SESSION_NOT_FOUND: {
    code: 'GROUP_SESSION_NOT_FOUND',
    message: 'Group session not found',
  },
  GROUP_SESSION_CLOSED: {
    code: 'GROUP_SESSION_CLOSED',
    message: 'The session was cancelled or has already started',
  },
  GROUP_SESSION_SEATS_BELOW_TAKEN: {
    code: 'GROUP_SESSION_SEATS_BELOW_TAKEN',
    message: 'More people are booked than the new number of seats',
  },
  GROUP_SESSION_CONCURRENT_UPDATE: {
    code: 'GROUP_SESSION_CONCURRENT_UPDATE',
    message: 'The session has changed; refresh and try again',
  },
  GROUP_SERIES_ENDED: {
    code: 'GROUP_SERIES_ENDED',
    message: 'The series has ended',
  },
  GROUP_SERIES_MEMBER_EXISTS: {
    code: 'GROUP_SERIES_MEMBER_EXISTS',
    message:
      'The client is already in the group with another number of people; take the client off the group first',
  },
  GROUP_SERIES_MEMBER_LEFT: {
    code: 'GROUP_SERIES_MEMBER_LEFT',
    message: 'The client is not in the group',
  },
  GROUP_SESSION_LOCATION_CLOSED: {
    code: 'GROUP_SESSION_LOCATION_CLOSED',
    message: 'The location is closed on this day',
  },
  GROUP_SESSION_FULL: {
    code: 'GROUP_SESSION_FULL',
    message: 'Not enough free seats in the session',
  },
  GROUP_SESSION_HAS_SEATS: {
    code: 'GROUP_SESSION_HAS_SEATS',
    message: 'The session has free seats: book them instead of waiting',
  },
  WAITLIST_ALREADY_JOINED: {
    code: 'WAITLIST_ALREADY_JOINED',
    message: 'This phone is already in the waitlist or booked for the session',
  },
  WAITLIST_CLOSED: {
    code: 'WAITLIST_CLOSED',
    message: 'The waitlist of the session is closed',
  },
  WAITLIST_SEATS_TOO_MANY: {
    code: 'WAITLIST_SEATS_TOO_MANY',
    message: 'More seats than one booking of the service may have',
  },
  WAITLIST_ENTRY_NOT_FOUND: {
    code: 'WAITLIST_ENTRY_NOT_FOUND',
    message: 'Waitlist entry not found',
  },
  WAITLIST_ENTRY_CLOSED: {
    code: 'WAITLIST_ENTRY_CLOSED',
    message: 'The guest is not waiting any more; refresh the session',
  },
  GROUP_SESSION_OTHER_SERVICE: {
    code: 'GROUP_SESSION_OTHER_SERVICE',
    message: 'A booking moves only to a session of the same service',
  },
  GROUP_SERVICE_NEEDS_SESSION: {
    code: 'GROUP_SERVICE_NEEDS_SESSION',
    message: 'A group service is booked for a session, without other services',
  },
  BOOKING_NOT_IN_GROUP_SESSION: {
    code: 'BOOKING_NOT_IN_GROUP_SESSION',
    message: 'The booking is not for a group session',
  },
  BOOKING_GROUP_CLIENT_EXISTS: {
    code: 'BOOKING_GROUP_CLIENT_EXISTS',
    message: 'The client is already booked for this session',
  },
  BOOKING_GROUP_PARTICIPANT_LOCKED: {
    code: 'BOOKING_GROUP_PARTICIPANT_LOCKED',
    message:
      'The time, the staff member and the service come from the session; move the booking to another session or change its seats',
  },
  GROUP_SERIES_RULE_INVALID: {
    code: 'GROUP_SERIES_RULE_INVALID',
    message: 'The repeat has no days: check the weekdays and the last day',
  },
  LOCATION_FEATURE_DISABLED: {
    code: 'LOCATION_FEATURE_DISABLED',
    message: 'This feature is turned off in the location',
  },
  LOCATION_FEATURE_IN_USE: {
    code: 'LOCATION_FEATURE_IN_USE',
    message:
      'Move or cancel the upcoming bookings of this feature before turning it off',
  },
  LOCATION_BOOKING_SLUG_TAKEN: {
    code: 'LOCATION_BOOKING_SLUG_TAKEN',
    message: 'Another location of this brand uses this booking address',
  },
  LOCATION_BOOKING_SLUG_RESERVED: {
    code: 'LOCATION_BOOKING_SLUG_RESERVED',
    message: 'This booking address is reserved',
  },
  STAFF_HAS_EARNINGS: {
    code: 'STAFF_HAS_EARNINGS',
    message:
      'Staff member cannot be deleted because they have associated earnings',
  },

  // compensation / payroll
  COMPENSATION_PLAN_EFFECTIVE_FROM_INVALID: {
    code: 'COMPENSATION_PLAN_EFFECTIVE_FROM_INVALID',
    message:
      'New compensation plan must start after the latest existing version',
  },
  COMPENSATION_SERVICE_NOT_FOUND: {
    code: 'COMPENSATION_SERVICE_NOT_FOUND',
    message:
      'One or more services for commission overrides were not found in this business',
  },
  PAYROLL_PERIOD_DATES_INVALID: {
    code: 'PAYROLL_PERIOD_DATES_INVALID',
    message: 'Payroll period end date must be on or after the start date',
  },
  PAYROLL_PERIOD_OVERLAP: {
    code: 'PAYROLL_PERIOD_OVERLAP',
    message: 'Payroll period overlaps an existing period for this business',
  },
  PAYROLL_PERIOD_CONCURRENT_UPDATE: {
    code: 'PAYROLL_PERIOD_CONCURRENT_UPDATE',
    message: 'Payroll period has changed; reload and retry',
  },
  PAYROLL_PERIOD_NOT_FOUND: {
    code: 'PAYROLL_PERIOD_NOT_FOUND',
    message: 'Payroll period not found',
  },
  PAYROLL_PERIOD_INVALID_STATUS: {
    code: 'PAYROLL_PERIOD_INVALID_STATUS',
    message: 'Payroll period is not in a valid status for this action',
  },
  PAYROLL_SYNC_PENDING: {
    code: 'PAYROLL_SYNC_PENDING',
    message:
      'Commissions of this location are still being synced; retry in a few seconds',
  },
  PAYROLL_RESULT_NOT_FOUND: {
    code: 'PAYROLL_RESULT_NOT_FOUND',
    message: 'Payroll result not found',
  },
  PAYROLL_CORRECTION_NOT_ALLOWED: {
    code: 'PAYROLL_CORRECTION_NOT_ALLOWED',
    message:
      'Corrections are only allowed after the payroll period is approved',
  },
  STAFF_EARNING_DATE_LOCKED: {
    code: 'STAFF_EARNING_DATE_LOCKED',
    message:
      'Cannot add a manual earning on a date inside an approved or paid payroll period',
  },
  STAFF_EARNING_AMOUNT_INVALID: {
    code: 'STAFF_EARNING_AMOUNT_INVALID',
    message: 'Earning amount is invalid for this type',
  },
  STAFF_EARNING_IDEMPOTENCY_CONFLICT: {
    code: 'STAFF_EARNING_IDEMPOTENCY_CONFLICT',
    message: 'This idempotency key was already used for another earning',
  },

  // products
  PRODUCT_CATEGORY_NAME_EXISTS: {
    code: 'PRODUCT_CATEGORY_NAME_EXISTS',
    message: 'Product category name already exists in this brand',
  },
  PRODUCT_SKU_EXISTS: {
    code: 'PRODUCT_SKU_EXISTS',
    message: 'Product SKU already exists in this brand',
  },
  PRODUCT_BARCODE_EXISTS: {
    code: 'PRODUCT_BARCODE_EXISTS',
    message: 'Product barcode already exists in this brand',
  },
  PRODUCT_STATUS_ALREADY_SET: {
    code: 'PRODUCT_STATUS_ALREADY_SET',
    message: 'Product already has this status',
  },
  PRODUCT_IN_USE: {
    code: 'PRODUCT_IN_USE',
    message:
      'Product cannot be deleted because it is used by stock or sales records',
  },
  PRODUCT_INVENTORY_TRACKING_IMMUTABLE: {
    code: 'PRODUCT_INVENTORY_TRACKING_IMMUTABLE',
    message:
      'Inventory tracking cannot be disabled after it has been enabled for a location',
  },
  PRODUCT_PURPOSE_REQUIRED: {
    code: 'PRODUCT_PURPOSE_REQUIRED',
    message: 'Product must be for sale, for internal use, or both',
  },
  PRODUCT_RETAIL_PRICE_REQUIRED: {
    code: 'PRODUCT_RETAIL_PRICE_REQUIRED',
    message: 'Retail price is required for products that are for sale',
  },
  PRODUCT_INTERNAL_USE_REQUIRES_INVENTORY: {
    code: 'PRODUCT_INTERNAL_USE_REQUIRES_INVENTORY',
    message:
      'Inventory tracking must be enabled at every location of a product for internal use',
  },

  PRODUCT_UNIT_IMMUTABLE: {
    code: 'PRODUCT_UNIT_IMMUTABLE',
    message:
      'Base unit cannot be changed after a product has locations or packagings',
  },
  PRODUCT_PACKAGING_FACTOR_INVALID: {
    code: 'PRODUCT_PACKAGING_FACTOR_INVALID',
    message: 'Packaging factor must be positive and whole for piece products',
  },
  PRODUCT_PACKAGING_NAME_EXISTS: {
    code: 'PRODUCT_PACKAGING_NAME_EXISTS',
    message: 'Packaging name already exists for this product',
  },

  // suppliers
  SUPPLIER_NAME_EXISTS: {
    code: 'SUPPLIER_NAME_EXISTS',
    message: 'Supplier name already exists in this brand',
  },
  SUPPLIER_NAME_REQUIRED: {
    code: 'SUPPLIER_NAME_REQUIRED',
    message: 'Supplier name is required',
  },
  SUPPLIER_INACTIVE: {
    code: 'SUPPLIER_INACTIVE',
    message: 'Supplier is inactive',
  },

  // inventory
  INVENTORY_PACKAGING_INVALID: {
    code: 'INVENTORY_PACKAGING_INVALID',
    message:
      'Packaging must belong to the product, be used only for a receipt, and be active when first selected',
  },
  INVENTORY_QUANTITY_INVALID: {
    code: 'INVENTORY_QUANTITY_INVALID',
    message:
      'Quantity exceeds storage precision or is fractional for a piece product',
  },
  INVENTORY_VALUE_OUT_OF_RANGE: {
    code: 'INVENTORY_VALUE_OUT_OF_RANGE',
    message:
      'Inventory value or calculated unit cost exceeds the supported range',
  },

  INVENTORY_PRODUCT_NOT_CONFIGURED: {
    code: 'INVENTORY_PRODUCT_NOT_CONFIGURED',
    message:
      'One or more products are not configured for inventory in this location',
  },
  INVENTORY_DOCUMENT_NOT_OPEN: {
    code: 'INVENTORY_DOCUMENT_NOT_OPEN',
    message: 'Only an open inventory document can be changed or posted',
  },
  INVENTORY_DOCUMENT_INVALID: {
    code: 'INVENTORY_DOCUMENT_INVALID',
    message: 'Inventory document items are invalid for this operation type',
  },
  INVENTORY_INSUFFICIENT_STOCK: {
    code: 'INVENTORY_INSUFFICIENT_STOCK',
    message: 'Inventory operation would make stock negative',
  },
  INVENTORY_VOID_STOCK_BELOW_ZERO: {
    code: 'INVENTORY_VOID_STOCK_BELOW_ZERO',
    message: 'Voiding this inventory document would make stock negative',
  },
  INVENTORY_REVERSAL_NOT_ALLOWED: {
    code: 'INVENTORY_REVERSAL_NOT_ALLOWED',
    message:
      'Inventory document cannot be reversed after later stock movements',
  },
  INVENTORY_DESTINATION_INVALID: {
    code: 'INVENTORY_DESTINATION_INVALID',
    message:
      'Inventory transfer destination must be another location in the same brand',
  },
  INVENTORY_UNIT_COST_REQUIRED: {
    code: 'INVENTORY_UNIT_COST_REQUIRED',
    message: 'Unit cost is required when inventory value increases',
  },
  INVENTORY_REASON_REQUIRED: {
    code: 'INVENTORY_REASON_REQUIRED',
    message: 'A reason is required for this inventory operation',
  },
  INVENTORY_ADJUSTMENT_NO_CHANGES: {
    code: 'INVENTORY_ADJUSTMENT_NO_CHANGES',
    message: 'Every counted quantity matches the stock: nothing to adjust',
  },
  INVENTORY_COUNT_SHEET_TOO_LARGE: {
    code: 'INVENTORY_COUNT_SHEET_TOO_LARGE',
    message: 'Too many products for one count sheet: narrow the filter',
  },
  INVENTORY_FUTURE_DATE: {
    code: 'INVENTORY_FUTURE_DATE',
    message: 'Inventory operation date cannot be in the future',
  },
  INVENTORY_REPORT_PERIOD_INVALID: {
    code: 'INVENTORY_REPORT_PERIOD_INVALID',
    message: 'Inventory report period is invalid',
  },

  // orders
  ORDER_NOT_ACTIVE: {
    code: 'ORDER_NOT_ACTIVE',
    message: 'Only an active order can be changed',
  },
  ORDER_CHANGED: {
    code: 'ORDER_CHANGED',
    message: 'Order was changed by another user; refresh and try again',
  },
  ORDER_ITEM_NOT_FOUND: {
    code: 'ORDER_ITEM_NOT_FOUND',
    message: 'Order item not found',
  },
  ORDER_ITEM_NOT_DRAFT: {
    code: 'ORDER_ITEM_NOT_DRAFT',
    message: 'Only a draft order item can be confirmed or changed',
  },
  ORDER_ITEM_IMMUTABLE: {
    code: 'ORDER_ITEM_IMMUTABLE',
    message: 'This order item cannot be changed through the order editor',
  },
  ORDER_STATUS_INVALID: {
    code: 'ORDER_STATUS_INVALID',
    message: 'Order is not in a valid status for this action',
  },
  ORDER_PRODUCT_NOT_SELLABLE: {
    code: 'ORDER_PRODUCT_NOT_SELLABLE',
    message:
      'One or more products are no longer available for sale in this location',
  },
  ORDER_SELLER_INVALID: {
    code: 'ORDER_SELLER_INVALID',
    message:
      'One or more sellers are not active staff members in this location',
  },
  ORDER_DUPLICATE_PRODUCT: {
    code: 'ORDER_DUPLICATE_PRODUCT',
    message: 'A product can appear only once in this order',
  },
  ORDER_DUPLICATE_ITEM: {
    code: 'ORDER_DUPLICATE_ITEM',
    message: 'An order item can appear only once in this operation',
  },
  ORDER_IDEMPOTENCY_CONFLICT: {
    code: 'ORDER_IDEMPOTENCY_CONFLICT',
    message:
      'This idempotency key was already used for another order operation',
  },
  ORDER_QUANTITY_INVALID: {
    code: 'ORDER_QUANTITY_INVALID',
    message: 'Order item quantity must be greater than zero',
  },
  ORDER_QUANTITY_MUST_BE_WHOLE: {
    code: 'ORDER_QUANTITY_MUST_BE_WHOLE',
    message: 'Piece products must use a whole-number quantity',
  },
  ORDER_RETURN_QUANTITY_EXCEEDS_REMAINING: {
    code: 'ORDER_RETURN_QUANTITY_EXCEEDS_REMAINING',
    message: 'Return quantity cannot exceed the remaining order item quantity',
  },
  ORDER_VOID_REASON_REQUIRED: {
    code: 'ORDER_VOID_REASON_REQUIRED',
    message: 'A reason is required to void a posted order',
  },
  ORDER_LINKED_BOOKING_VOID_NOT_ALLOWED: {
    code: 'ORDER_LINKED_BOOKING_VOID_NOT_ALLOWED',
    message:
      'An order linked to a booking cannot be voided; reverse booking services and product items separately',
  },
  ORDER_FUTURE_DATE: {
    code: 'ORDER_FUTURE_DATE',
    message: 'Order date cannot be in the future',
  },
  ORDER_PAYMENT_VIA_BOOKING: {
    code: 'ORDER_PAYMENT_VIA_BOOKING',
    message: 'A visit order is paid through its booking',
  },
  ORDER_PROMO_CODE_VIA_BOOKING: {
    code: 'ORDER_PROMO_CODE_VIA_BOOKING',
    message: 'The promo code of a visit order is set on its booking',
  },
  ORDER_HAS_PAYMENTS: {
    code: 'ORDER_HAS_PAYMENTS',
    message:
      'The order has payments; void the payment or refund the money first',
  },

  // payments
  PAYMENT_AMOUNT_MISMATCH: {
    code: 'PAYMENT_AMOUNT_MISMATCH',
    message: 'Cash and card amounts do not add up to the amount due',
  },
  PAYMENT_SPLIT_INVALID: {
    code: 'PAYMENT_SPLIT_INVALID',
    message:
      'A mixed payment needs positive cash and card amounts; cash or card payments take no amounts',
  },
  PAYMENT_NOTHING_DUE: {
    code: 'PAYMENT_NOTHING_DUE',
    message: 'Nothing is due for payment',
  },
  PAYMENT_DATE_INVALID: {
    code: 'PAYMENT_DATE_INVALID',
    message:
      'Payment date cannot be in the future or more than 366 days in the past',
  },
  PAYMENT_IDEMPOTENCY_CONFLICT: {
    code: 'PAYMENT_IDEMPOTENCY_CONFLICT',
    message: 'This payment key was already used for a different operation',
  },
  PAYMENT_REFUND_EXCEEDS_PAID: {
    code: 'PAYMENT_REFUND_EXCEEDS_PAID',
    message: 'The refund is greater than the amount paid',
  },
  PAYMENT_OPERATION_NOT_FOUND: {
    code: 'PAYMENT_OPERATION_NOT_FOUND',
    message: 'Payment operation not found',
  },
  PAYMENT_OPERATION_LINKED_TO_RETURN: {
    code: 'PAYMENT_OPERATION_LINKED_TO_RETURN',
    message: 'A refund made with a product return cannot be voided alone',
  },
  PAYMENT_VOID_HAS_REFUNDS: {
    code: 'PAYMENT_VOID_HAS_REFUNDS',
    message:
      'The order has active refunds; change the payment or void the refunds first',
  },
  PAYMENT_TRACKING_DISABLED: {
    code: 'PAYMENT_TRACKING_DISABLED',
    message: 'Payment tracking is disabled in this location',
  },
  PAYMENT_ALREADY_RECORDED: {
    code: 'PAYMENT_ALREADY_RECORDED',
    message: 'The order already has a payment',
  },
  PAYMENT_UNDO_NOT_ALLOWED: {
    code: 'PAYMENT_UNDO_NOT_ALLOWED',
    message: 'Only the author can undo a first payment without refunds',
  },
  PAYMENT_UNDO_EXPIRED: {
    code: 'PAYMENT_UNDO_EXPIRED',
    message: 'The payment can no longer be undone',
  },

  // dashboard
  DASHBOARD_CUSTOM_RANGE_REQUIRED: {
    code: 'DASHBOARD_CUSTOM_RANGE_REQUIRED',
    message: 'from and to are required when period is CUSTOM',
  },
  DASHBOARD_CUSTOM_RANGE_INVALID: {
    code: 'DASHBOARD_CUSTOM_RANGE_INVALID',
    message: 'Invalid dashboard date range',
  },
  FINANCE_SUMMARY_RANGE_TOO_LONG: {
    code: 'FINANCE_SUMMARY_RANGE_TOO_LONG',
    message: 'Finance summary period cannot exceed 62 days',
  },
  ANALYTICS_BRAND_HAS_NO_LOCATIONS: {
    code: 'ANALYTICS_BRAND_HAS_NO_LOCATIONS',
    message: 'Brand analytics requires at least one location',
  },
  ANALYTICS_MIXED_LOCATION_LOCALES: {
    code: 'ANALYTICS_MIXED_LOCATION_LOCALES',
    message:
      'Brand analytics requires one currency and an explicit timezone for mixed-timezone locations',
  },
  ACCESS_VERSION_CONFLICT: {
    code: 'ACCESS_VERSION_CONFLICT',
    message: 'Access settings have changed; reload and retry',
  },
  FILE_IN_USE: {
    code: 'FILE_IN_USE',
    message: 'Detach the file from its resource before deleting it',
  },
  INVENTORY_DOCUMENT_CONCURRENT_UPDATE: {
    code: 'INVENTORY_DOCUMENT_CONCURRENT_UPDATE',
    message: 'Inventory document changed; reload it and try again',
  },
  BOOKING_CONCURRENT_UPDATE: {
    code: 'BOOKING_CONCURRENT_UPDATE',
    message: 'Booking has changed; reload and retry',
  },
  BOOKING_HAS_PAYMENTS: {
    code: 'BOOKING_HAS_PAYMENTS',
    message:
      'The booking is paid; void the payment or refund the money before deleting it',
  },
  BOOKING_PAYMENT_NOT_ALLOWED: {
    code: 'BOOKING_PAYMENT_NOT_ALLOWED',
    message:
      'This action is not allowed for the booking status or a deleted booking',
  },
  ACCESS_POLICY_INVALID: {
    code: 'ACCESS_POLICY_INVALID',
    message: 'Invalid permission settings or dependencies',
  },
  ACCESS_OWNER_PROTECTED: {
    code: 'ACCESS_OWNER_PROTECTED',
    message:
      'Only a platform administrator can revoke or downgrade another owner',
  },
  ACCESS_LAST_OWNER: {
    code: 'ACCESS_LAST_OWNER',
    message: 'A brand must retain at least one owner',
  },
  ACCESS_INVITATION_INVALID: {
    code: 'ACCESS_INVITATION_INVALID',
    message:
      'Invitation is unavailable, expired, or already accepted by another account',
  },
  EMAIL_DELIVERY_FAILED: {
    code: 'EMAIL_DELIVERY_FAILED',
    message: 'Email could not be sent; please try again',
  },
  EMAIL_RETRY_UNAVAILABLE: {
    code: 'EMAIL_RETRY_UNAVAILABLE',
    message: 'This email cannot be sent again; see reason',
  },
  EMAIL_CANCEL_UNAVAILABLE: {
    code: 'EMAIL_CANCEL_UNAVAILABLE',
    message: 'Only emails that are waiting or failed can be cancelled',
  },
  EMAIL_PREVIEW_UNAVAILABLE: {
    code: 'EMAIL_PREVIEW_UNAVAILABLE',
    message: 'The content of this email is not stored',
  },
  ACCESS_GRANT_INVALID: {
    code: 'ACCESS_GRANT_INVALID',
    message: 'Invalid role, scope, or staff binding',
  },
  TOO_MANY_REQUESTS: {
    code: 'TOO_MANY_REQUESTS',
    message: 'Too many requests. Try again later',
  },
  SUBSCRIPTION_CHANGED: {
    code: 'SUBSCRIPTION_CHANGED',
    message: 'The end of access has changed. Load the subscription again',
  },
  SUPPORT_EMAIL_REQUIRED: {
    code: 'SUPPORT_EMAIL_REQUIRED',
    message: 'Email is required when the account has no email',
  },
  SUPPORT_ATTACHMENTS_REQUIRE_AUTH: {
    code: 'SUPPORT_ATTACHMENTS_REQUIRE_AUTH',
    message: 'Sign in to attach files to a support request',
  },
  REVIEW_NOT_ALLOWED: {
    code: 'REVIEW_NOT_ALLOWED',
    message: 'A review cannot be left for this booking',
  },
  REVIEW_NOT_FOUND: {
    code: 'REVIEW_NOT_FOUND',
    message: 'Review not found',
  },
  REVIEW_REPLY_NOT_FOUND: {
    code: 'REVIEW_REPLY_NOT_FOUND',
    message: 'Review has no reply',
  },
  REVIEW_ALREADY_REPLIED: {
    code: 'REVIEW_ALREADY_REPLIED',
    message: 'Review already has another reply',
  },
  REVIEW_IMPORT_FILE_MISSING: {
    code: 'REVIEW_IMPORT_FILE_MISSING',
    message: 'Import file is missing',
  },
  REVIEW_IMPORT_FILE_TOO_LARGE: {
    code: 'REVIEW_IMPORT_FILE_TOO_LARGE',
    message: 'Import file exceeds the maximum allowed size',
  },
  REVIEW_IMPORT_FILE_UNSUPPORTED: {
    code: 'REVIEW_IMPORT_FILE_UNSUPPORTED',
    message: 'Import file must be an .xlsx spreadsheet',
  },
  REVIEW_IMPORT_FILE_CORRUPT: {
    code: 'REVIEW_IMPORT_FILE_CORRUPT',
    message: 'Import file could not be read',
  },
  REVIEW_IMPORT_MISSING_COLUMNS: {
    code: 'REVIEW_IMPORT_MISSING_COLUMNS',
    message: 'Import file is missing required columns',
  },
  REVIEW_IMPORT_FILE_EMPTY: {
    code: 'REVIEW_IMPORT_FILE_EMPTY',
    message: 'Import file has no review rows',
  },
  REVIEW_IMPORT_TOO_MANY_ROWS: {
    code: 'REVIEW_IMPORT_TOO_MANY_ROWS',
    message: 'Import file exceeds the row limit',
  },
  PLAN_STAFF_LIMIT_REACHED: {
    code: 'PLAN_STAFF_LIMIT_REACHED',
    message: 'The subscription plan has no free staff seats',
  },
  PLAN_LOCATION_LIMIT_REACHED: {
    code: 'PLAN_LOCATION_LIMIT_REACHED',
    message: 'The subscription plan has no free locations',
  },
  PLAN_USAGE_EXCEEDS_LIMITS: {
    code: 'PLAN_USAGE_EXCEEDS_LIMITS',
    message: 'Current usage exceeds the limits of this plan',
  },
  BILLING_PLAN_NOT_AVAILABLE: {
    code: 'BILLING_PLAN_NOT_AVAILABLE',
    message: 'This plan is not available for purchase',
  },
  BILLING_PLAN_PRICE_MISSING: {
    code: 'BILLING_PLAN_PRICE_MISSING',
    message: 'This plan has no current price in the pricing country',
  },
  BILLING_PLAN_CODE_EXISTS: {
    code: 'BILLING_PLAN_CODE_EXISTS',
    message: 'A plan with this code already exists',
  },
  BILLING_PLAN_LAST_PUBLIC: {
    code: 'BILLING_PLAN_LAST_PUBLIC',
    message: 'The last public standard plan cannot be archived',
  },
  BILLING_PRICE_EFFECTIVE_FROM_PAST: {
    code: 'BILLING_PRICE_EFFECTIVE_FROM_PAST',
    message: 'Price version cannot start in the past',
  },
  BILLING_PRICE_ALREADY_EFFECTIVE: {
    code: 'BILLING_PRICE_ALREADY_EFFECTIVE',
    message: 'A price version that is already in effect cannot be deleted',
  },
  BILLING_PRICE_CURRENCY_MISMATCH: {
    code: 'BILLING_PRICE_CURRENCY_MISMATCH',
    message: 'Currency does not match the currency of the country',
  },
  SUBSCRIPTION_NOT_STARTED: {
    code: 'SUBSCRIPTION_NOT_STARTED',
    message: 'The brand has no subscription yet',
  },
  SUBSCRIPTION_PAYMENT_NOT_CONFIRMABLE: {
    code: 'SUBSCRIPTION_PAYMENT_NOT_CONFIRMABLE',
    message: 'This payment cannot be confirmed',
  },
  SUBSCRIPTION_PAYMENT_NOT_CANCELABLE: {
    code: 'SUBSCRIPTION_PAYMENT_NOT_CANCELABLE',
    message: 'This payment request is already closed',
  },
  SUBSCRIPTION_PAYMENT_NOT_OPEN: {
    code: 'SUBSCRIPTION_PAYMENT_NOT_OPEN',
    message: 'This payment request is not waiting for the money any more',
  },
  SUBSCRIPTION_PAYMENT_PENDING: {
    code: 'SUBSCRIPTION_PAYMENT_PENDING',
    message: 'The business has a request to pay for the same',
  },
  BILLING_MONEY_NOT_APPLICABLE: {
    code: 'BILLING_MONEY_NOT_APPLICABLE',
    message: 'This money can only be returned or closed',
  },
  BILLING_MONEY_RESOLVED: {
    code: 'BILLING_MONEY_RESOLVED',
    message: 'This money is already in order',
  },
  BILLING_REFUND_NOT_POSSIBLE: {
    code: 'BILLING_REFUND_NOT_POSSIBLE',
    message: 'No money of this payment can be returned',
  },
  BILLING_REFUND_PENDING: {
    code: 'BILLING_REFUND_PENDING',
    message: 'A refund of this payment has not ended yet',
  },
  BILLING_REFUND_CHANGED: {
    code: 'BILLING_REFUND_CHANGED',
    message: 'The refund has changed since it was shown',
  },
  BILLING_REFUND_TOO_BIG: {
    code: 'BILLING_REFUND_TOO_BIG',
    message: 'More than is left of the payment',
  },
  BILLING_REFUND_COMMENT_REQUIRED: {
    code: 'BILLING_REFUND_COMMENT_REQUIRED',
    message: 'Another amount needs a comment',
  },
  BILLING_REFUND_ACCESS_INVALID: {
    code: 'BILLING_REFUND_ACCESS_INVALID',
    message: 'The refund cannot change the access this way',
  },
  BILLING_REFUND_LATER_UPGRADE: {
    code: 'BILLING_REFUND_LATER_UPGRADE',
    message: 'A later payment for a bigger pack is refunded first',
  },
  BILLING_REFUND_NOT_SUPPORTED: {
    code: 'BILLING_REFUND_NOT_SUPPORTED',
    message: 'The payment company does not take refunds from us',
  },
  BILLING_REFUND_REFERENCE_REQUIRED: {
    code: 'BILLING_REFUND_REFERENCE_REQUIRED',
    message: 'A refund made by hand needs the number of its document',
  },
  PAYMENT_DOCUMENT_NOT_FOUND: {
    code: 'PAYMENT_DOCUMENT_NOT_FOUND',
    message: 'The payment has no such document',
  },
  PAYMENT_DOCUMENT_UNAVAILABLE: {
    code: 'PAYMENT_DOCUMENT_UNAVAILABLE',
    message: 'The document could not be made, try again later',
  },
  PAYMENT_LINK_NOT_FOUND: {
    code: 'PAYMENT_LINK_NOT_FOUND',
    message: 'Payment link not found',
  },
  PAYMENT_LINK_NOT_ACTIVE: {
    code: 'PAYMENT_LINK_NOT_ACTIVE',
    message: 'This payment link does not work any more',
  },
  PAYMENT_QUOTE_CHANGED: {
    code: 'PAYMENT_QUOTE_CHANGED',
    message: 'The amount has changed since it was shown',
  },
  RENEWAL_NOT_AVAILABLE: {
    code: 'RENEWAL_NOT_AVAILABLE',
    message: 'This cannot be renewed automatically',
  },
  RENEWAL_NO_CARD: {
    code: 'RENEWAL_NO_CARD',
    message: 'There is no saved card: auto-renewal starts with a payment',
  },
  ONLINE_PAYMENT_NOT_AVAILABLE: {
    code: 'ONLINE_PAYMENT_NOT_AVAILABLE',
    message: 'This cannot be paid online',
  },
  PAYMENT_PAGE_FAILED: {
    code: 'PAYMENT_PAGE_FAILED',
    message: 'The payment page did not open',
  },
  PAYMENT_OPENING: {
    code: 'PAYMENT_OPENING',
    message: 'The payment page is being opened',
  },
  PAYMENT_IN_PROGRESS: {
    code: 'PAYMENT_IN_PROGRESS',
    message: 'The money is moving, wait for the result',
  },
  PAYMENT_JUST_PAID: {
    code: 'PAYMENT_JUST_PAID',
    message: 'The open payment has turned out to be paid',
  },
  PAYMENT_STATUS_UNKNOWN: {
    code: 'PAYMENT_STATUS_UNKNOWN',
    message: 'The payment service does not answer about the open payment',
  },
  SUBSCRIPTION_PAYMENT_DATE_INVALID: {
    code: 'SUBSCRIPTION_PAYMENT_DATE_INVALID',
    message: 'Payment date cannot be in the future or before the request',
  },
  SUBSCRIPTION_NO_PAID_PERIOD: {
    code: 'SUBSCRIPTION_NO_PAID_PERIOD',
    message: 'There is no paid period left to convert',
  },
  SUBSCRIPTION_PLAN_MANAGED_BY_SUPPORT: {
    code: 'SUBSCRIPTION_PLAN_MANAGED_BY_SUPPORT',
    message: 'This plan is managed by support',
  },
  SUBSCRIPTION_SUSPENDED: {
    code: 'SUBSCRIPTION_SUSPENDED',
    message: 'The brand is suspended by support, a payment does not lift it',
  },
  SUBSCRIPTION_PLAN_REQUIRED: {
    code: 'SUBSCRIPTION_PLAN_REQUIRED',
    message: 'The subscription needs a plan for this action',
  },
  SUBSCRIPTION_ALREADY_EXISTS: {
    code: 'SUBSCRIPTION_ALREADY_EXISTS',
    message: 'The brand already has a subscription',
  },
  PRICE_LEVEL_NOT_FOUND: {
    code: 'PRICE_LEVEL_NOT_FOUND',
    message: 'Price level not found',
  },
  PRICE_LEVEL_NAME_EXISTS: {
    code: 'PRICE_LEVEL_NAME_EXISTS',
    message: 'A price level with this name already exists',
  },
  PRICE_LEVEL_DEFAULT_IN_USE: {
    code: 'PRICE_LEVEL_DEFAULT_IN_USE',
    message:
      'The default price level cannot be deleted while other levels exist',
  },
  PRICE_LEVEL_DEFAULT_PRICE: {
    code: 'PRICE_LEVEL_DEFAULT_PRICE',
    message: 'The default level price is the base price of the service',
  },
  PRICE_RULE_NOT_FOUND: {
    code: 'PRICE_RULE_NOT_FOUND',
    message: 'Price rule not found',
  },
  PRICE_RULE_INVALID: {
    code: 'PRICE_RULE_INVALID',
    message: 'The price rule fields are invalid',
  },
  PRICE_RULE_ARCHIVED: {
    code: 'PRICE_RULE_ARCHIVED',
    message: 'The price rule is archived; restore it to change it',
  },
  PRICE_RULE_HOLIDAY_CONFLICT: {
    code: 'PRICE_RULE_HOLIDAY_CONFLICT',
    message: 'An exclusive holiday price rule already exists for this date',
  },
  PROMO_CODE_TAKEN: {
    code: 'PROMO_CODE_TAKEN',
    message: 'Another promotion already has this promo code',
  },
  PRICE_ANALYTICS_FILTER_INVALID: {
    code: 'PRICE_ANALYTICS_FILTER_INVALID',
    message: 'A rule filter needs the reason PROMOTION or SURCHARGE',
  },
  PRICE_ANALYTICS_EXPORT_TOO_LARGE: {
    code: 'PRICE_ANALYTICS_EXPORT_TOO_LARGE',
    message: 'Too many items to export; narrow the period or the filters',
  },
  PROMOTION_NOT_APPLICABLE: {
    code: 'PROMOTION_NOT_APPLICABLE',
    message: 'The promotion does not apply to this service',
  },
  PROMOTION_NOT_FOUND: {
    code: 'PROMOTION_NOT_FOUND',
    message: 'The promotion is not found or has ended',
  },
  BOOKING_REPRICE_COMPLETED: {
    code: 'BOOKING_REPRICE_COMPLETED',
    message: 'A completed, cancelled or missed visit cannot be repriced',
  },
  BOOKING_REPRICE_UNAVAILABLE: {
    code: 'BOOKING_REPRICE_UNAVAILABLE',
    message:
      'The booking cannot be repriced: its service or bundle has changed',
  },
  PRICE_LEVEL_FILL_INVALID: {
    code: 'PRICE_LEVEL_FILL_INVALID',
    message: 'The level price must be greater than zero',
  },
  STAFF_SERVICE_NOT_ASSIGNED: {
    code: 'STAFF_SERVICE_NOT_ASSIGNED',
    message: 'The staff member does not perform this service',
  },
  ONLINE_BOOKING_UNAVAILABLE: {
    code: 'ONLINE_BOOKING_UNAVAILABLE',
    message: 'Online booking is temporarily unavailable',
  },
  PRICE_CHANGE_NOT_FOUND: {
    code: 'PRICE_CHANGE_NOT_FOUND',
    message: 'Price change not found',
  },
  PRICE_CHANGE_INVALID: {
    code: 'PRICE_CHANGE_INVALID',
    message: 'The price change conditions are invalid',
  },
  PRICE_CHANGE_DATE_INVALID: {
    code: 'PRICE_CHANGE_DATE_INVALID',
    message: 'The date must be after today and within two years',
  },
  PRICE_CHANGE_TOO_LARGE: {
    code: 'PRICE_CHANGE_TOO_LARGE',
    message: 'Too many prices in one change',
  },
  PRICE_CHANGE_ROW_INVALID: {
    code: 'PRICE_CHANGE_ROW_INVALID',
    message: 'The new price of a row is invalid',
  },
  PRICE_CHANGE_EMPTY: {
    code: 'PRICE_CHANGE_EMPTY',
    message: 'No prices would change',
  },
  PRICE_CHANGE_STALE: {
    code: 'PRICE_CHANGE_STALE',
    message: 'Prices have changed since the preview',
  },
  PRICE_CHANGE_DATE_CONFLICT: {
    code: 'PRICE_CHANGE_DATE_CONFLICT',
    message: 'A change of these prices is already scheduled for this date',
  },
  PRICE_CHANGE_LIMIT: {
    code: 'PRICE_CHANGE_LIMIT',
    message: 'Too many price changes are scheduled',
  },
  PRICE_CHANGE_NOT_SCHEDULED: {
    code: 'PRICE_CHANGE_NOT_SCHEDULED',
    message: 'The price change is no longer scheduled',
  },
  PRICE_CHANGE_NOT_APPLIED: {
    code: 'PRICE_CHANGE_NOT_APPLIED',
    message: 'Only an applied price change can be rolled back',
  },
  PRICE_IMPORT_FILE_INVALID: {
    code: 'PRICE_IMPORT_FILE_INVALID',
    message: 'The price file cannot be imported',
  },
  PRICE_IMPORT_FILE_TOO_LARGE: {
    code: 'PRICE_IMPORT_FILE_TOO_LARGE',
    message: 'The price file exceeds the maximum allowed size',
  },
  PRICE_IMPORT_INVALID: {
    code: 'PRICE_IMPORT_INVALID',
    message: 'The price file has rows with errors',
  },
  PRODUCT_IMPORT_FILE_INVALID: {
    code: 'PRODUCT_IMPORT_FILE_INVALID',
    message: 'The product file cannot be imported',
  },
  PRODUCT_IMPORT_FILE_TOO_LARGE: {
    code: 'PRODUCT_IMPORT_FILE_TOO_LARGE',
    message: 'The product file exceeds the maximum allowed size',
  },
  PRODUCT_IMPORT_NOTHING: {
    code: 'PRODUCT_IMPORT_NOTHING',
    message: 'The product file has nothing to import',
  },
  PRODUCT_IMPORT_CHANGED: {
    code: 'PRODUCT_IMPORT_CHANGED',
    message: 'The catalog has changed since the preview',
  },
  SERVICE_PRICE_IMPORT_SERVICE_ACCESS: {
    code: 'SERVICE_PRICE_IMPORT_SERVICE_ACCESS',
    message: 'Creating services from the price file requires service access',
  },
  // sms connection
  SMS_AUTH_FAILED: {
    code: 'SMS_AUTH_FAILED',
    message: 'The SMS service refused the login',
  },
  SMS_PROVIDER_UNAVAILABLE: {
    code: 'SMS_PROVIDER_UNAVAILABLE',
    message: 'The SMS service did not answer, try again later',
  },
  SMS_SENDER_NOT_AVAILABLE: {
    code: 'SMS_SENDER_NOT_AVAILABLE',
    message: 'The sender name is not ready for sending in the SMS service',
  },
  // client notifications
  SMS_NOT_READY: {
    code: 'SMS_NOT_READY',
    message: 'The SMS service is not connected or has no sender name',
  },
  SMS_NOT_CONNECTED: {
    code: 'SMS_NOT_CONNECTED',
    message: 'SMS are not connected at this location',
  },
  SMS_TEST_LIMIT: {
    code: 'SMS_TEST_LIMIT',
    message: 'Too many test messages, try again later',
  },
  SMS_TEXT_TOO_LONG: {
    code: 'SMS_TEXT_TOO_LONG',
    message: 'The SMS text is too long',
  },
  SMS_TEXT_UNKNOWN_VARIABLE: {
    code: 'SMS_TEXT_UNKNOWN_VARIABLE',
    message: 'The SMS text has an unknown variable',
  },
  SMS_TEXT_EMPTY: {
    code: 'SMS_TEXT_EMPTY',
    message: 'The SMS text is empty',
  },
  SMS_REMINDER_DUPLICATE: {
    code: 'SMS_REMINDER_DUPLICATE',
    message: 'The same reminder is set twice',
  },
  PHONE_VERIFICATION_REQUIRED: {
    code: 'PHONE_VERIFICATION_REQUIRED',
    message: 'The phone must be confirmed with an SMS code',
  },
  PHONE_CODE_INVALID: {
    code: 'PHONE_CODE_INVALID',
    message: 'The code is wrong',
  },
  PHONE_CODE_EXPIRED: {
    code: 'PHONE_CODE_EXPIRED',
    message: 'The code is no longer valid, request a new one',
  },
  PHONE_CODE_TOO_EARLY: {
    code: 'PHONE_CODE_TOO_EARLY',
    message: 'A code was sent recently, try again later',
  },
  PHONE_REQUEST_NOT_ALLOWED: {
    code: 'PHONE_REQUEST_NOT_ALLOWED',
    message: 'A request without a code is not allowed yet',
  },
  PHONE_REQUEST_LIMIT: {
    code: 'PHONE_REQUEST_LIMIT',
    message: 'Too many requests without a code',
  },

  // staff notifications
  STAFF_NOTIFICATION_NOT_FOUND: {
    code: 'STAFF_NOTIFICATION_NOT_FOUND',
    message: 'Notification not found',
  },
  STAFF_NOTIFICATION_SCOPE_FORBIDDEN: {
    code: 'STAFF_NOTIFICATION_SCOPE_FORBIDDEN',
    message:
      'Only someone who sees every booking of the location may follow all of them',
  },

  // loyalty: gift certificates (docs/loyalty-stage1-api.md, section 12)
  CERTIFICATE_NOT_FOUND: {
    code: 'CERTIFICATE_NOT_FOUND',
    message: 'Certificate not found',
  },
  CERTIFICATE_VOIDED: {
    code: 'CERTIFICATE_VOIDED',
    message: 'The certificate is voided',
  },
  CERTIFICATE_EXPIRED: {
    code: 'CERTIFICATE_EXPIRED',
    message: 'The certificate has expired',
  },
  CERTIFICATE_WRONG_LOCATION: {
    code: 'CERTIFICATE_WRONG_LOCATION',
    message: 'The certificate is not valid at this location',
  },
  CERTIFICATE_BALANCE_EXCEEDED: {
    code: 'CERTIFICATE_BALANCE_EXCEEDED',
    message: 'The amount exceeds the certificate balance',
  },
  CERTIFICATE_SCOPE_EXCEEDED: {
    code: 'CERTIFICATE_SCOPE_EXCEEDED',
    message: 'The certificate pays only for the lines it may be spent on',
  },
  CERTIFICATE_AMOUNT_EXCEEDS_DUE: {
    code: 'CERTIFICATE_AMOUNT_EXCEEDS_DUE',
    message: 'Certificates and bonuses exceed the amount due',
  },
  CERTIFICATE_NOT_USABLE: {
    code: 'CERTIFICATE_NOT_USABLE',
    message: 'This certificate cannot be used',
  },
  CERTIFICATE_ALREADY_USED: {
    code: 'CERTIFICATE_ALREADY_USED',
    message:
      'A certificate of the sale has been used; void the certificate instead',
  },
  CERTIFICATE_TEMPLATE_IN_USE: {
    code: 'CERTIFICATE_TEMPLATE_IN_USE',
    message:
      'Certificates of this template have been sold; take it off sale instead',
  },
  CERTIFICATE_TEMPLATE_NOT_ON_SALE: {
    code: 'CERTIFICATE_TEMPLATE_NOT_ON_SALE',
    message: 'The certificate template is not on sale at this location',
  },
  CERTIFICATE_SALE_REQUIRES_CONFIRM: {
    code: 'CERTIFICATE_SALE_REQUIRES_CONFIRM',
    message: 'A certificate sale must be confirmed immediately',
  },
  CERTIFICATE_NOT_IN_VISIT: {
    code: 'CERTIFICATE_NOT_IN_VISIT',
    message: 'A certificate is sold in a separate sale',
  },
  CERTIFICATE_SCOPE_EMPTY: {
    code: 'CERTIFICATE_SCOPE_EMPTY',
    message: 'A certificate must be valid for services, products or both',
  },
  LOYALTY_REMINDER_NO_PHONE: {
    code: 'LOYALTY_REMINDER_NO_PHONE',
    message: 'The client of the account has no phone number',
  },
  LOYALTY_REMINDER_NOT_ACTIVE: {
    code: 'LOYALTY_REMINDER_NOT_ACTIVE',
    message: 'The account is not active or has nothing left',
  },
  LOYALTY_REMINDER_FAILED: {
    code: 'LOYALTY_REMINDER_FAILED',
    message: 'The reminder could not be sent',
  },
  LOYALTY_REMINDER_IN_PROGRESS: {
    code: 'LOYALTY_REMINDER_IN_PROGRESS',
    message: 'A request with this idempotency key is still being handled',
  },
  LOYALTY_CURRENCY_MIXED: {
    code: 'LOYALTY_CURRENCY_MIXED',
    message: 'Locations of the brand use different currencies',
  },
  BONUS_PROGRAM_DISABLED: {
    code: 'BONUS_PROGRAM_DISABLED',
    message: 'The bonus program is off',
  },
  BONUS_NO_CLIENT: {
    code: 'BONUS_NO_CLIENT',
    message: 'Only a client pays with bonuses: choose the client',
  },
  BONUS_BALANCE_EXCEEDED: {
    code: 'BONUS_BALANCE_EXCEEDED',
    message: 'The amount exceeds the bonus balance of the client',
  },
  BONUS_LIMIT_EXCEEDED: {
    code: 'BONUS_LIMIT_EXCEEDED',
    message: 'Bonuses exceed the share of the payment they may cover',
  },
  BONUS_ACCOUNT_NOT_FOUND: {
    code: 'BONUS_ACCOUNT_NOT_FOUND',
    message: 'Bonus account not found',
  },
  LOYALTY_LEVELS_INVALID: {
    code: 'LOYALTY_LEVELS_INVALID',
    message:
      'Levels must start at 0, have ascending thresholds and different names',
  },
  REFERRAL_INVALID: {
    code: 'REFERRAL_INVALID',
    message:
      'The referrer must be another client of the brand, with the referral source',
  },
  CERTIFICATE_EXTEND_NOT_LATER: {
    code: 'CERTIFICATE_EXTEND_NOT_LATER',
    message: 'The new date must be later than the current one',
  },
  CERTIFICATE_REFUND_EXCEEDS_BALANCE: {
    code: 'CERTIFICATE_REFUND_EXCEEDS_BALANCE',
    message: 'The refund exceeds the certificate balance',
  },
  CERTIFICATE_REFUND_NOT_VOIDABLE: {
    code: 'CERTIFICATE_REFUND_NOT_VOIDABLE',
    message: 'A refund to a certificate cannot be voided',
  },
  ORDER_ITEM_NOT_RETURNABLE: {
    code: 'ORDER_ITEM_NOT_RETURNABLE',
    message: 'This order line cannot be returned',
  },
  PHONE_TOKEN_INVALID: {
    code: 'PHONE_TOKEN_INVALID',
    message: 'The phone token is invalid or expired',
  },
  ABONEMENT_NOT_FOUND: {
    code: 'ABONEMENT_NOT_FOUND',
    message: 'Abonement not found',
  },
  ABONEMENT_REQUIRES_CLIENT: {
    code: 'ABONEMENT_REQUIRES_CLIENT',
    message: 'An abonement is sold to a client: choose the client',
  },
  ABONEMENT_SALE_REQUIRES_CONFIRM: {
    code: 'ABONEMENT_SALE_REQUIRES_CONFIRM',
    message: 'An abonement sale must be confirmed immediately',
  },
  ABONEMENT_NOT_IN_VISIT: {
    code: 'ABONEMENT_NOT_IN_VISIT',
    message: 'An abonement is sold in a separate sale',
  },
  ABONEMENT_TEMPLATE_NOT_ON_SALE: {
    code: 'ABONEMENT_TEMPLATE_NOT_ON_SALE',
    message: 'The abonement template is not on sale',
  },
  ABONEMENT_TEMPLATE_IN_USE: {
    code: 'ABONEMENT_TEMPLATE_IN_USE',
    message: 'Abonements of this template were sold; turn off its sale instead',
  },
  ABONEMENT_TEMPLATE_MODE_LOCKED: {
    code: 'ABONEMENT_TEMPLATE_MODE_LOCKED',
    message: 'The counter mode cannot change after the first sale',
  },
  ABONEMENT_LEVEL_MISSING: {
    code: 'ABONEMENT_LEVEL_MISSING',
    message: 'Every location of the composition needs at least one staff level',
  },
  ABONEMENT_LEVEL_OUTSIDE_COMPOSITION: {
    code: 'ABONEMENT_LEVEL_OUTSIDE_COMPOSITION',
    message: 'A staff level is not of a location of the composition',
  },
  ABONEMENT_ALREADY_USED: {
    code: 'ABONEMENT_ALREADY_USED',
    message: 'The abonement was already used; the sale cannot be voided',
  },
  ABONEMENT_NOT_APPLICABLE: {
    code: 'ABONEMENT_NOT_APPLICABLE',
    message: 'The abonement does not apply to this service',
  },
  ABONEMENT_NOT_ENOUGH_VISITS: {
    code: 'ABONEMENT_NOT_ENOUGH_VISITS',
    message: 'Not enough free visits on the abonement',
  },
  ABONEMENT_NOT_STARTED: {
    code: 'ABONEMENT_NOT_STARTED',
    message: 'The abonement term has not started',
  },
  ABONEMENT_CLOSED: {
    code: 'ABONEMENT_CLOSED',
    message: 'The abonement is closed',
  },
  ABONEMENT_FREEZE_DISABLED: {
    code: 'ABONEMENT_FREEZE_DISABLED',
    message: 'The abonement cannot be frozen',
  },
  ABONEMENT_FREEZE_LIMIT: {
    code: 'ABONEMENT_FREEZE_LIMIT',
    message: 'No freezes left on the abonement',
  },
  ABONEMENT_FREEZE_DAYS_LIMIT: {
    code: 'ABONEMENT_FREEZE_DAYS_LIMIT',
    message: 'Not enough freeze days left on the abonement',
  },
  ABONEMENT_FREEZE_OVERLAP: {
    code: 'ABONEMENT_FREEZE_OVERLAP',
    message: 'The dates overlap another freeze',
  },
  ABONEMENT_REFUND_EXCEEDS_PRICE: {
    code: 'ABONEMENT_REFUND_EXCEEDS_PRICE',
    message: 'The refund exceeds the abonement price',
  },
  MAILING_PROMOTION_INVALID: {
    code: 'MAILING_PROMOTION_INVALID',
    message: 'The promotion cannot go into a mailing link of this location',
  },
  MAILING_CAMPAIGN_NOT_SCHEDULED: {
    code: 'MAILING_CAMPAIGN_NOT_SCHEDULED',
    message: 'Only a scheduled mailing can be changed or cancelled',
  },
  MAILING_CAMPAIGN_SCHEDULE_INVALID: {
    code: 'MAILING_CAMPAIGN_SCHEDULE_INVALID',
    message:
      'A mailing can be planned from 10 minutes to 30 days ahead, from 9:00 to 21:00',
  },
  MAILING_TEST_NO_PHONE: {
    code: 'MAILING_TEST_NO_PHONE',
    message: 'Your profile has no phone number',
  },
  MAILING_TEST_LIMIT: {
    code: 'MAILING_TEST_LIMIT',
    message: 'The brand sent all its test mailings for today',
  },
  MAILING_NO_BOOKING_PAGE: {
    code: 'MAILING_NO_BOOKING_PAGE',
    message: 'The location has no published booking page',
  },
  MAILING_LINK_NOT_FOUND: {
    code: 'MAILING_LINK_NOT_FOUND',
    message: 'The mailing link is unknown or leads nowhere',
  },
  MAILING_AUDIENCE_EMPTY: {
    code: 'MAILING_AUDIENCE_EMPTY',
    message: 'The mailing reaches nobody',
  },
  AI_CONNECTION_REQUEST_EXPIRED: {
    code: 'AI_CONNECTION_REQUEST_EXPIRED',
    message:
      'The AI agent connection request expired, is finished or belongs to another account',
  },
  AI_OFF: {
    code: 'AI_OFF',
    message:
      'The AI does not work for this business: it is blocked or its limit is 0',
  },
  AI_ALLOWANCE_OVER: {
    code: 'AI_ALLOWANCE_OVER',
    message: 'The business has used all its requests to the AI in this period',
  },
  AI_PAUSED: {
    code: 'AI_PAUSED',
    message: 'The AI is paused for everybody until midnight',
  },
  AI_TRIAL_USED: {
    code: 'AI_TRIAL_USED',
    message: 'The trial of this AI has been used by the business or its owner',
  },
  AI_PACK_NOT_AVAILABLE: {
    code: 'AI_PACK_NOT_AVAILABLE',
    message: 'This pack of dialogues has no price for the business',
  },
  AI_PACK_IN_USE: {
    code: 'AI_PACK_IN_USE',
    message: 'Businesses use this pack of dialogues, it can only go off sale',
  },
  AI_QUOTE_CHANGED: {
    code: 'AI_QUOTE_CHANGED',
    message: 'The amount has changed since it was shown',
  },
  AI_UPGRADE_OUTDATED: {
    code: 'AI_UPGRADE_OUTDATED',
    message: 'The months of this bigger pack are over or have changed',
  },
  AI_NO_PERIOD: {
    code: 'AI_NO_PERIOD',
    message: 'The AI has no trial or paid month now',
  },
  AI_DAILY_LIMIT: {
    code: 'AI_DAILY_LIMIT',
    message: 'The person has used all their requests to the AI for today',
  },
  AI_BUTTON_OLD: {
    code: 'AI_BUTTON_OLD',
    message: 'The answer with this button is too old or of another business',
  },
  AI_BUSY: {
    code: 'AI_BUSY',
    message: 'The previous question of the person has no answer yet',
  },
  TELEGRAM_NOT_CONNECTED: {
    code: 'TELEGRAM_NOT_CONNECTED',
    message: 'This Telegram is not connected to a Klendo user',
  },
  TELEGRAM_UNAVAILABLE: {
    code: 'TELEGRAM_UNAVAILABLE',
    message: 'Telegram does not answer now',
  },
  CLIENT_BOT_NOT_FOUND: {
    code: 'CLIENT_BOT_NOT_FOUND',
    message: 'The business has no such bot',
  },
  CLIENT_BOT_NOT_READY: {
    code: 'CLIENT_BOT_NOT_READY',
    message: 'Online booking is not ready for the bot',
  },
  CLIENT_BOT_BROKEN: {
    code: 'CLIENT_BOT_BROKEN',
    message: 'Telegram does not take the token of the bot',
  },
  CLIENT_BOT_STOPPED: {
    code: 'CLIENT_BOT_STOPPED',
    message: 'Klendo has stopped the bot of the business',
  },
  CLIENT_BOT_GONE: {
    code: 'CLIENT_BOT_GONE',
    message: 'The bot is deleted in Telegram or is not managed by Klendo',
  },
  CLIENT_BOT_LOGO_INVALID: {
    code: 'CLIENT_BOT_LOGO_INVALID',
    message: 'The logo must be JPG, PNG or WEBP up to 5 MB',
  },
  CLIENT_BOT_VISIT_LIMIT: {
    code: 'CLIENT_BOT_VISIT_LIMIT',
    message: 'The person has made as many bookings in the bot as it allows',
  },
  CLIENT_BOT_PHONE_INVALID: {
    code: 'CLIENT_BOT_PHONE_INVALID',
    message: 'Telegram gave no phone',
  },
  CLIENT_DIALOG_NOT_FOUND: {
    code: 'CLIENT_DIALOG_NOT_FOUND',
    message: 'There is no such person in the bot of this location',
  },
  CLIENT_DIALOG_TAKEN: {
    code: 'CLIENT_DIALOG_TAKEN',
    message: 'Another employee answers this client now',
  },
  CLIENT_DIALOG_MUTED: {
    code: 'CLIENT_DIALOG_MUTED',
    message: 'The salon does not answer this person: allow it first',
  },
  CLIENT_DIALOG_UNREACHABLE: {
    code: 'CLIENT_DIALOG_UNREACHABLE',
    message: 'The person has blocked the bot, or the bot is off in Telegram',
  },
  CLIENT_DIALOG_NO_PHONE: {
    code: 'CLIENT_DIALOG_NO_PHONE',
    message:
      'The person has not confirmed a phone: there is nothing to tie to a client',
  },
  TELEGRAM_BRAND_CLOSED: {
    code: 'TELEGRAM_BRAND_CLOSED',
    message: 'The business is closed: its subscription does not work now',
  },
  HISTORY_IMPORT_NOT_EMPTY: {
    code: 'HISTORY_IMPORT_NOT_EMPTY',
    message: 'The business has visits already: its history cannot be filled',
  },
  HISTORY_IMPORT_RUNNING: {
    code: 'HISTORY_IMPORT_RUNNING',
    message: 'Another run fills the history of the business now',
  },
  HISTORY_IMPORT_NOT_OPEN: {
    code: 'HISTORY_IMPORT_NOT_OPEN',
    message: 'The run does not fill the history of this business now',
  },
  HISTORY_IMPORT_NO_OWNER: {
    code: 'HISTORY_IMPORT_NO_OWNER',
    message: 'The business has no owner to fill its history for',
  },
  HISTORY_EVENTS_PENDING: {
    code: 'HISTORY_EVENTS_PENDING',
    message: 'The accruals of the business are not finished yet',
  },
  HISTORY_DATE_INVALID: {
    code: 'HISTORY_DATE_INVALID',
    message:
      'The moment is in the future or in the part that is filled already',
  },
  HISTORY_DATE_NOT_ACCEPTED: {
    code: 'HISTORY_DATE_NOT_ACCEPTED',
    message: 'This request cannot be made in the past',
  },
  HISTORY_STEPS_OUT_OF_ORDER: {
    code: 'HISTORY_STEPS_OUT_OF_ORDER',
    message: 'The steps must go in the order of time',
  },
} as const satisfies Record<string, ErrorCodeEntry>;
