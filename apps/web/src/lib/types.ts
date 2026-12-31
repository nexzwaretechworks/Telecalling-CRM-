import type * as D from '@nexzware/domain';

type DecimalLike = { toFixed: (n?: number) => string; toDecimalPlaces: unknown };
/** The shape of a server result after JSON: dates and decimals arrive as strings. */
export type Json<T> = T extends Date | DecimalLike ? string : T extends (infer U)[] ? Json<U>[] : T extends object ? { [K in keyof T]: Json<T[K]> } : T;
type R<F extends (...a: never[]) => unknown> = Json<Awaited<ReturnType<F>>>;

export type Me = R<typeof D.auth.me> & { csrfToken: string; sessionId: string };
export type LeadPage = R<typeof D.leads.list>; export type LeadRow = LeadPage['items'][number]; export type LeadDetail = R<typeof D.leads.detail>; export type Timeline = R<typeof D.leads.timeline>;
export type DuplicatePair = R<typeof D.leads.duplicates>[number]; export type ImportPreview = R<typeof D.imports.preview>;
export type Queue = R<typeof D.calls.queue>; export type DeskLead = R<typeof D.calls.deskLead>; export type ActiveCall = NonNullable<R<typeof D.calls.active>>; export type CallPage = R<typeof D.calls.list>; export type CallRow = CallPage['items'][number];
export type FollowUpPage = R<typeof D.followUps.list>; export type FollowUpRow = FollowUpPage['items'][number]; export type FollowUpDetail = R<typeof D.followUps.detail>; export type CalEvent = R<typeof D.followUps.calendar>[number];
export type Board = R<typeof D.deals.board>; export type Deal = Board['deals'][number]; export type DealDetail = R<typeof D.deals.detail>; export type DealStats = R<typeof D.deals.analytics>;
export type QuotationPage = R<typeof D.sales.quotations>; export type QuotationDetail = R<typeof D.sales.quotation>; export type CustomerPage = R<typeof D.sales.customers>; export type CustomerDetail = R<typeof D.sales.customer>; export type InvoicePage = R<typeof D.sales.invoices>; export type InvoiceRow = InvoicePage['items'][number]; export type TaskRow = R<typeof D.sales.tasks>[number]; export type ServiceRow = R<typeof D.sales.services>[number];
export type CampaignPage = R<typeof D.campaigns.list>; export type CampaignRow = CampaignPage['items'][number];
export type Person = R<typeof D.people.directory>[number]; export type EmployeeRow = R<typeof D.people.employees>[number]; export type TeamRow = R<typeof D.people.teams>[number]; export type ShiftRow = R<typeof D.people.shifts>[number]; export type AttendanceRow = R<typeof D.people.attendance>[number]; export type Monitoring = R<typeof D.people.monitoring>; export type TodayRecord = { record: R<typeof D.people.todayRecord> };
export type Criterion = R<typeof D.quality.criteria>[number]; export type ReviewPage = R<typeof D.quality.reviews>; export type TicketPage = R<typeof D.support.list>; export type TicketDetail = R<typeof D.support.get>;
export type MessagePage = R<typeof D.messaging.list>; export type Template = R<typeof D.messaging.templates>[number]; export type ChannelInfo = R<typeof D.messaging.channels>[number];
export type Dashboard = R<typeof D.analytics.dashboard>; export type Report = R<typeof D.analytics.report>; export type AiReply = R<typeof D.assistant.command>; export type Script = R<typeof D.assistant.script>;
export type SearchResult = R<typeof D.globalSearch>; export type AdminSettings = R<typeof D.org.getSettings>; export type RolesView = R<typeof D.org.rolesWithPermissions>; export type IntegrationRow = R<typeof D.org.integrations>[number]; export type AuditPage = R<typeof D.org.auditLogs>; export type SuppressionPage = R<typeof D.org.suppressionList>; export type DataRequestRow = R<typeof D.org.dataRequests>[number];
export interface Lookups { services: { id: string; name: string; unitPrice: string; taxRate: string; discountedFee: string | null; batches: string[]; duration: string | null; mode: string | null }[]; sources: { id: string; key: string; name: string; hidden: boolean }[]; teams: { id: string; name: string; leaderId: string | null }[]; campaigns: { id: string; name: string; status: string }[] }
export interface Notice { id: string; type: string; title: string; body: string | null; link: string | null; data: { followUpId?: string; leadId?: string } | null; readAt: string | null; createdAt: string }
export type AlertsOverview = R<typeof D.alerts.overview>; export type LeaveRow = R<typeof D.alerts.leaves>[number]; export type ExportOption = R<typeof D.dataExport.available>[number];
export type NotePage = R<typeof D.notes.list>; export type NoteRow = NotePage['items'][number]; export type NoteDetail = R<typeof D.notes.detail>; export type NoteRevision = R<typeof D.notes.revisions>[number];
export type Home = R<typeof D.home.summary>; export type StudentProfile = R<typeof D.students.profile>; export type StudentPage = R<typeof D.students.list>;
export type AdmissionPage = R<typeof D.admissions.list>; export type AdmissionRow = AdmissionPage['items'][number];
export type AttachmentRow = R<typeof D.files.listForLead>[number]; export type AttachmentVersion = R<typeof D.files.versions>[number];
