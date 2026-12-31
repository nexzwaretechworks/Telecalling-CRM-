export const LEAD_STATUSES = ['NEW', 'CONTACTED', 'INTERESTED', 'QUALIFIED', 'CONVERTED', 'NOT_INTERESTED', 'CLOSED', 'FOLLOW_UP', 'DEMO_SCHEDULED', 'FEES_DISCUSSION', 'NO_ANSWER'] as const;
/** The statuses offered in forms, in working order. QUALIFIED stays valid for older records. */
export const ENQUIRY_STATUSES = ['NEW', 'CONTACTED', 'INTERESTED', 'FOLLOW_UP', 'DEMO_SCHEDULED', 'FEES_DISCUSSION', 'NO_ANSWER', 'NOT_INTERESTED', 'CONVERTED', 'CLOSED'] as const;
export const STATUS_LABELS: Record<string, string> = { NEW: 'New', CONTACTED: 'Contacted', INTERESTED: 'Interested', QUALIFIED: 'Qualified', FOLLOW_UP: 'Follow-up', DEMO_SCHEDULED: 'Demo Scheduled', FEES_DISCUSSION: 'Price Discussion', NO_ANSWER: 'No Answer', NOT_INTERESTED: 'Not Interested', CONVERTED: 'Converted', CLOSED: 'Closed' };
export const INTEREST_LEVELS = ['HOT', 'WARM', 'COLD'] as const;
export const INTEREST_HINT: Record<string, string> = { HOT: 'Ready to buy soon', WARM: 'Interested, needs more time', COLD: 'Future need or low interest' };
export const LEARNING_MODES = ['ONLINE', 'OFFLINE', 'HYBRID'] as const;
export const BATCHES = ['MORNING', 'AFTERNOON', 'EVENING', 'WEEKEND', 'FLEXIBLE'] as const;
export const DOC_CATEGORIES = ['COURSE_BROCHURE', 'RESUME', 'CERTIFICATE', 'ADMISSION_FORM', 'FEE_QUOTATION', 'PAYMENT_RECEIPT', 'OTHER'] as const;
export const PAYMENT_STATUSES = ['PENDING', 'PARTIALLY_PAID', 'PAID'] as const;
export const CALL_OUTCOMES = ['INTERESTED', 'CALL_BACK', 'NO_ANSWER', 'BUSY', 'NOT_INTERESTED', 'SWITCHED_OFF', 'WRONG_NUMBER', 'DEMO_REQUESTED', 'JOINING'] as const;
export const PRIORITIES = ['LOW', 'NORMAL', 'HIGH'] as const;
export const PRESENCE = ['AVAILABLE', 'ON_CALL', 'RINGING', 'AFTER_CALL_WORK', 'ON_BREAK', 'IN_MEETING', 'OFFLINE'] as const;
export const CAMPAIGN_STATUSES = ['DRAFT', 'SCHEDULED', 'ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED'] as const;
export const CALL_STATES = ['DIALING', 'RINGING', 'CONNECTED', 'ON_HOLD', 'TRANSFERRING', 'AFTER_CALL_WORK', 'ENDED', 'FAILED'] as const;
export const OUTCOMES = ['INTERESTED', 'CALL_BACK', 'NO_ANSWER', 'BUSY', 'NOT_INTERESTED', 'DO_NOT_CALL', 'WRONG_NUMBER', 'SWITCHED_OFF', 'DEMO_REQUESTED', 'QUOTATION_REQUESTED', 'LANGUAGE_ISSUE'] as const;
export const FOLLOW_UP_STATUSES = ['PENDING', 'OVERDUE', 'COMPLETED', 'CANCELLED'] as const;
export const FOLLOW_UP_TYPES = ['CALL', 'WHATSAPP', 'EMAIL', 'VISIT', 'DEMO_CLASS', 'FEE_DISCUSSION', 'GENERAL', 'MEETING', 'PAYMENT'] as const;
export const FOLLOW_UP_TYPE_LABELS: Record<string, string> = { CALL: 'Phone Call', WHATSAPP: 'WhatsApp', EMAIL: 'Email', VISIT: 'Office Visit', DEMO_CLASS: 'Demo', FEE_DISCUSSION: 'Price Discussion', GENERAL: 'General Reminder', MEETING: 'Meeting', PAYMENT: 'Payment' };
export const TICKET_STATUSES = ['OPEN', 'IN_PROGRESS', 'WAITING', 'RESOLVED', 'CLOSED'] as const;
export const TICKET_CATEGORIES = ['GENERAL', 'COMPLAINT', 'TECHNICAL', 'BILLING', 'CHANGE_REQUEST'] as const;
export const CHANNELS = ['WHATSAPP', 'TELEGRAM'] as const;
export const LANGUAGES = ['Tamil', 'English', 'Hindi', 'Telugu', 'Malayalam', 'Kannada'] as const;
export const ASSIGN_METHODS = ['MANUAL', 'ROUND_ROBIN', 'LANGUAGE', 'LOCATION', 'SERVICE', 'WORKLOAD'] as const;

/** Enquiry types offered by default. Admins rename, hide or add types in Settings, Enquiry. */
export const ENQUIRY_TYPES = [
  ['GENERAL', 'General Enquiry'], ['PRODUCT', 'Product Enquiry'], ['SERVICE', 'Service Enquiry'], ['PRICING', 'Pricing Enquiry'],
  ['SALES', 'Sales Enquiry'], ['DEMO', 'Demo Request'], ['QUOTATION', 'Quotation Request'], ['SUPPORT', 'Customer Support'],
  ['COMPLAINT', 'Complaint'], ['FEEDBACK', 'Feedback'], ['PARTNERSHIP', 'Partnership'], ['OTHER', 'Others'],
] as const;
export const CONTACT_METHODS = [['CALL', 'Phone call'], ['WHATSAPP', 'WhatsApp'], ['EMAIL', 'Email'], ['SMS', 'SMS']] as const;
export const CALL_TIMES = [['MORNING', 'Morning (9 am to 12 pm)'], ['AFTERNOON', 'Afternoon (12 pm to 4 pm)'], ['EVENING', 'Evening (4 pm to 8 pm)'], ['ANYTIME', 'Any time']] as const;
export const PRIORITY_LABELS: Record<string, string> = { LOW: 'Low', NORMAL: 'Normal', HIGH: 'High' };
/** Field kinds an admin can add to enquiries. Values are stored in the enquiry's custom fields. */
export const CUSTOM_FIELD_TYPES = ['text', 'number', 'date', 'select'] as const;
/** Sources from the course-enquiry edition. Kept for older records, hidden from forms by default. */
export const LEGACY_SOURCES = ['education_fair', 'seminar', 'college_visit', 'education_portal'] as const;

export type LeadStatus = (typeof LEAD_STATUSES)[number];
export type Priority = (typeof PRIORITIES)[number];
export type Presence = (typeof PRESENCE)[number];
export type CallState = (typeof CALL_STATES)[number];
export type Outcome = (typeof OUTCOMES)[number];
export type FollowUpStatus = (typeof FOLLOW_UP_STATUSES)[number];
export type AssignMethod = (typeof ASSIGN_METHODS)[number];

export const LEAD_SOURCES = [
  ['incoming_call', 'Incoming Call'], ['outgoing_call', 'Outgoing Call'], ['website', 'Website'], ['walk_in', 'Walk-in'], ['campaign', 'Outgoing campaign'], ['whatsapp', 'WhatsApp'],
  ['telegram', 'Telegram'], ['email', 'Email'], ['facebook', 'Facebook'], ['instagram', 'Instagram'], ['youtube', 'YouTube'], ['google_ads', 'Google Ads'],
  ['education_fair', 'Education fair'], ['seminar', 'Seminar / workshop'], ['college_visit', 'School / college visit'], ['education_portal', 'Education portal'],
  ['excel', 'Excel upload'], ['referral', 'Referral'], ['manual', 'Manual entry'], ['other', 'Other'],
] as const;

/** Admission stages. Keys stay the same as before, so history and reports carry over. */
export const PIPELINE_STAGES = [
  ['NEW_LEAD', 'New Enquiry', 5], ['CONTACTED', 'Contacted', 10], ['INTERESTED', 'Interested', 25], ['QUALIFIED', 'Qualified', 40],
  ['REQUIREMENT_ANALYSIS', 'Requirement Discussed', 50], ['DEMO_SCHEDULED', 'Demo / Site Visit', 60],
  ['PROPOSAL_SENT', 'Quotation Sent', 70], ['NEGOTIATION', 'Price Discussion', 85], ['DEAL_WON', 'Converted', 100], ['DEAL_LOST', 'Lost', 0],
] as const;
export type StageKey = (typeof PIPELINE_STAGES)[number][0];

const OPEN_STAGES = PIPELINE_STAGES.slice(0, 8).map((s) => s[0]) as StageKey[];
/**
 * Stage rules: a deal may move forward up to three stages, move back one stage, or be lost from any open stage.
 * Admission can be confirmed only from Fee Quotation Sent or Fee Discussion. Won is final. A lost deal can be reopened to Contacted.
 */
export function canMoveStage(from: StageKey, to: StageKey): boolean {
  if (from === to) return false;
  if (from === 'DEAL_WON') return false;
  if (from === 'DEAL_LOST') return to === 'CONTACTED';
  if (to === 'DEAL_LOST') return true;
  if (to === 'DEAL_WON') return from === 'PROPOSAL_SENT' || from === 'NEGOTIATION';
  const diff = OPEN_STAGES.indexOf(to) - OPEN_STAGES.indexOf(from);
  return diff === -1 || (diff > 0 && diff <= 3);
}

/** Legal call-state transitions. Anything else (duplicates, out-of-order webhooks) is ignored. */
const CALL_FLOW: Record<CallState, CallState[]> = {
  DIALING: ['RINGING', 'CONNECTED', 'FAILED', 'ENDED', 'AFTER_CALL_WORK'],
  RINGING: ['CONNECTED', 'FAILED', 'ENDED', 'AFTER_CALL_WORK'],
  CONNECTED: ['ON_HOLD', 'TRANSFERRING', 'AFTER_CALL_WORK', 'ENDED'],
  ON_HOLD: ['CONNECTED', 'TRANSFERRING', 'AFTER_CALL_WORK', 'ENDED'],
  TRANSFERRING: ['CONNECTED', 'AFTER_CALL_WORK', 'ENDED'],
  AFTER_CALL_WORK: ['ENDED'],
  ENDED: [], FAILED: [],
};
export const canMoveCall = (from: CallState, to: CallState) => CALL_FLOW[from].includes(to);
export const LIVE_CALL_STATES: CallState[] = ['DIALING', 'RINGING', 'CONNECTED', 'ON_HOLD', 'TRANSFERRING'];
export const OPEN_CALL_STATES: CallState[] = [...LIVE_CALL_STATES, 'AFTER_CALL_WORK'];

/** What the outcome form must collect. Shared by the Call Desk form and the server. */
export const OUTCOME_RULES: Record<Outcome, { label: string; followUp: 'required' | 'auto' | 'none'; reason?: boolean; meeting?: boolean; closes?: boolean }> = {
  INTERESTED: { label: 'Interested', followUp: 'required' },
  CALL_BACK: { label: 'Call back', followUp: 'required' },
  NO_ANSWER: { label: 'No answer', followUp: 'auto' },
  BUSY: { label: 'Busy', followUp: 'auto' },
  NOT_INTERESTED: { label: 'Not interested', followUp: 'none', reason: true, closes: true },
  DO_NOT_CALL: { label: 'Do not call', followUp: 'none', closes: true },
  WRONG_NUMBER: { label: 'Wrong number', followUp: 'none', closes: true },
  SWITCHED_OFF: { label: 'Switched off', followUp: 'auto' },
  DEMO_REQUESTED: { label: 'Demo requested', followUp: 'none', meeting: true },
  QUOTATION_REQUESTED: { label: 'Quotation requested', followUp: 'required' },
  LANGUAGE_ISSUE: { label: 'Language issue', followUp: 'none' },
};

export const QUALITY_SCORECARD = [
  ['Professional greeting', 10], ['Communication clarity', 15], ['Customer understanding', 15], ['Product knowledge', 15],
  ['Objection handling', 15], ['Professional behavior', 10], ['Closing technique', 10], ['Documentation accuracy', 10],
] as const;

export const titleCase = (value: string) =>
  value.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
