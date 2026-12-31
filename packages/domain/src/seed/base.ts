import { randomBytes } from 'node:crypto';
import type { PrismaClient } from '@nexzware/database';
import { ALL_PERMISSIONS, LEAD_SOURCES, LEGACY_SOURCES, PERMISSIONS, PIPELINE_STAGES, QUALITY_SCORECARD, ROLE_KEYS, ROLES } from '@nexzware/shared';

/** Starter courses: name, fee, duration, mode, summary. Edit or switch them off in Settings → Courses. */
/** A starting catalogue that fits most businesses. Admins rename, edit or deactivate these in Settings, Products & Services. */
export const SERVICES: [string, number, string, string][] = [
  ['Standard Package', 25000, '12 months', 'Core product with email and phone support'],
  ['Premium Package', 50000, '12 months', 'Everything in Standard, with priority support and onboarding'],
  ['Installation and Setup', 5000, '1 week', 'On-site or remote installation and configuration'],
  ['Annual Maintenance Contract', 12000, '12 months', 'Scheduled maintenance, updates and repairs'],
  ['Consultation', 2000, '1 hour', 'A session to understand requirements and recommend a solution'],
  ['Custom Solution', 100000, 'As agreed', 'Built to the customer\'s requirements, priced on quotation'],
];
/** WhatsApp and Telegram templates. Company details come from Settings → Company when a message is sent. */
export const TEMPLATES: [string, 'WHATSAPP' | 'TELEGRAM', string][] = [
  ['Follow-up reminder', 'WHATSAPP', 'Hello {{first_name}}, this is {{agent}} from {{org_name}}. A reminder of our call about {{product}}, as discussed. Reply STOP to opt out.'],
  ['Appointment confirmation', 'WHATSAPP', 'Hello {{first_name}}, thank you for your time. Your appointment with {{org_name}} is confirmed. Reply here if you need another time.\n\n{{agent}}, {{org_name}} · {{org_phone}}'],
  ['Quotation', 'WHATSAPP', 'Hello {{first_name}}, your quotation for {{product}} from {{org_name}} is ready. {{agent}} will take you through it. Questions? Call or message {{org_phone}}.'],
  ['Brochure', 'WHATSAPP', 'Hello {{first_name}}, here is the {{product}} brochure from {{org_name}}. Visit us at {{org_address}} or see {{org_website}}.'],
  ['Order confirmation', 'WHATSAPP', 'Thank you {{first_name}}! Your order for {{product}} with {{org_name}} is confirmed. For help: {{org_phone}} · {{org_email}}'],
  ['Thank you', 'WHATSAPP', 'Thank you for speaking with {{org_name}}, {{first_name}}. We will call you as agreed. {{org_website}}'],
  ['Introduction', 'TELEGRAM', 'Hello {{first_name}}! {{agent}} here from {{org_name}}. How can we help you today? Call {{org_phone}} or visit {{org_website}}.'],
];
/** Reference data that every organization needs, demo or production. */
export async function createOrganization(prisma: PrismaClient, o: { name: string; slug: string; website?: string; phone?: string; email?: string; address?: string; publicKey?: string }) {
  await prisma.permission.createMany({ data: ALL_PERMISSIONS.map((key) => ({ key, description: PERMISSIONS[key] })), skipDuplicates: true });
  const perms = new Map((await prisma.permission.findMany()).map((p) => [p.key, p.id]));
  const org = await prisma.organization.create({ data: { ...o, publicKey: o.publicKey ?? `pk_${randomBytes(18).toString('hex')}` } }), organizationId = org.id;
  const roles: Record<string, string> = {};
  for (const key of ROLE_KEYS) {
    const r = await prisma.role.create({ data: { organizationId, key, name: ROLES[key].name } });
    roles[key] = r.id;
    await prisma.rolePermission.createMany({ data: ROLES[key].permissions.map((p) => ({ roleId: r.id, permissionId: perms.get(p)! })) });
  }
  await prisma.pipelineStage.createMany({ data: PIPELINE_STAGES.map(([key, name, probability], position) => ({ organizationId, key, name, probability, position })) });
  await prisma.leadSource.createMany({ data: LEAD_SOURCES.map(([key, name]) => ({ organizationId, key, name, hidden: (LEGACY_SOURCES as readonly string[]).includes(key) })) });
  await prisma.service.createMany({ data: SERVICES.map(([name, unitPrice, duration, description]) => ({ organizationId, name, unitPrice, duration, description })) });
  await prisma.qualityCriterion.createMany({ data: QUALITY_SCORECARD.map(([name, maxPoints], position) => ({ organizationId, name, maxPoints, position })) });
  await prisma.shift.createMany({ data: [{ organizationId, name: 'General', startTime: '09:30', endTime: '18:30' }, { organizationId, name: 'Evening', startTime: '12:00', endTime: '21:00' }] });
  await prisma.messageTemplate.createMany({ data: TEMPLATES.map(([name, channel, body]) => ({ organizationId, name, channel, body })) });
  return { org, roles };
}
