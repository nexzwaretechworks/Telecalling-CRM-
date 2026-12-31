import type { Permission, RoleKey } from './permissions';

/**
 * Optional parts of the CRM that an administrator can switch off in Settings → Modules.
 * Leads, follow-ups, calls, reports, employees and settings are the core and are always on.
 * Turning a module off hides it, blocks its pages and API, and pauses its background jobs. No data is deleted.
 */
export const MODULE_KEYS = ['pipeline', 'calendar', 'campaigns', 'customers', 'quotations', 'payments', 'support', 'attendance', 'monitoring', 'quality', 'communication', 'assistant'] as const;
export type ModuleKey = (typeof MODULE_KEYS)[number];

export interface ModuleDef {
  name: string; description: string;
  /** Permissions that only make sense with this module. They are withheld while it is off. */
  permissions: Permission[];
  /** Web pages, matched as a path prefix. */
  routes: string[];
  /** First segment of the API path after /api/v1. */
  api: string[];
}
export const MODULES: Record<ModuleKey, ModuleDef> = {
  pipeline: { name: 'Conversion pipeline', description: 'The stage board for conversions, and inactive-conversion reminders.', permissions: ['deals.view', 'deals.manage'], routes: ['/pipeline'], api: ['deals'] },
  calendar: { name: 'Calendar and meetings', description: 'Meeting scheduling and the shared calendar.', permissions: ['meetings.manage'], routes: ['/calendar'], api: ['calendar', 'meetings'] },
  campaigns: { name: 'Campaigns', description: 'Calling campaigns, members and the campaign scheduler.', permissions: ['campaigns.view', 'campaigns.manage'], routes: ['/campaigns'], api: ['campaigns'] },
  customers: { name: 'Billing accounts', description: 'Billing accounts for invoices, onboarding tasks and product / service handover.', permissions: ['customers.view', 'customers.manage'], routes: ['/customers'], api: ['customers', 'tasks'] },
  quotations: { name: 'Quotations', description: 'Quotations, approvals and the follow-up alert.', permissions: ['quotations.view', 'quotations.manage', 'quotations.approve'], routes: ['/quotations'], api: ['quotations'] },
  payments: { name: 'Invoices and payments', description: 'Invoices, payments and the payment-overdue alert.', permissions: ['payments.view', 'payments.manage'], routes: ['/payments'], api: ['invoices'] },
  support: { name: 'Support tickets', description: 'Customer support tickets and comments.', permissions: ['tickets.view', 'tickets.manage'], routes: ['/support'], api: ['tickets'] },
  attendance: { name: 'Attendance', description: 'Clock in and out, breaks and shifts.', permissions: ['attendance.self', 'attendance.view'], routes: ['/attendance'], api: ['attendance', 'shifts'] },
  monitoring: { name: 'Live monitoring', description: 'The live wallboard of agents and calls.', permissions: ['monitoring.view'], routes: ['/monitoring'], api: ['monitoring'] },
  quality: { name: 'Quality management', description: 'Call reviews and the scorecard.', permissions: ['quality.view', 'quality.review', 'quality.configure'], routes: ['/quality'], api: ['quality', 'reviews', 'criteria'] },
  communication: { name: 'Communication', description: 'WhatsApp and Telegram messages and templates.', permissions: ['messages.view', 'messages.send', 'templates.manage'], routes: ['/communication'], api: ['messages', 'templates', 'channels'] },
  assistant: { name: 'AI assistant', description: 'The AI command bar, call summaries and transcription.', permissions: ['ai.use'], routes: ['/assistant'], api: ['ai'] },
};

export interface ModuleSetting { enabled: boolean; roles: RoleKey[] }
export type ModuleSettings = Record<ModuleKey, ModuleSetting>;
export const defaultModules = (): ModuleSettings => Object.fromEntries(MODULE_KEYS.map((k) => [k, { enabled: true, roles: [] }])) as unknown as ModuleSettings;

/** Modules that are off for this role: switched off for everyone, or limited to other roles. Super Admin sees every enabled module. */
export function modulesOff(settings: Partial<ModuleSettings> | undefined, role: RoleKey | 'SYSTEM'): ModuleKey[] {
  return MODULE_KEYS.filter((k) => {
    const s = settings?.[k];
    if (!s) return false;
    if (!s.enabled) return true;
    return role !== 'SUPER_ADMIN' && role !== 'SYSTEM' && s.roles.length > 0 && !s.roles.includes(role);
  });
}
export const moduleOn = (settings: Partial<ModuleSettings> | undefined, key: ModuleKey) => settings?.[key]?.enabled !== false;
export const moduleForRoute = (path: string): ModuleKey | undefined => MODULE_KEYS.find((k) => MODULES[k].routes.some((r) => path === r || path.startsWith(`${r}/`)));
export const moduleForApi = (segment: string): ModuleKey | undefined => MODULE_KEYS.find((k) => MODULES[k].api.includes(segment));
