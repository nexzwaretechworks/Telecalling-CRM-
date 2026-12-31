import { Controller, Delete, Get, Inject, Param, Patch, Post, Put, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import { analytics, assistant, branding, campaigns, globalSearch, invalid, messaging, org, people, quality, sales, sha256, type Ctx } from '@nexzware/domain';
import { resolveRange, type CAMPAIGN_STATUSES } from '@nexzware/shared';
import { aiCallInput, reassignInput, sourceInput, sourceUpdate, aiCommandInput, analyticsQuery, auditQuery, campaignInput, campaignLeadsInput, campaignStatusInput, criteriaInput, employeeInput, integrationInput, organizationInput, orgSettings, pageQuery, presenceInput, rangeQuery, reportQuery, reviewInput, rolePermissionsInput, sendMessageInput, shiftInput, statusInput, suppressionInput, targetsInput, teamInput, templateInput, z, type AnalyticsQuery, type OrgSettings } from '@nexzware/validation';
import type { Response } from 'express';
import { C, Limit, MIME, RUNTIME, sendFile, ZBody, ZQuery, type Runtime } from '../http';

type O<T extends z.ZodType> = z.output<T>;
const blank = (v: unknown) => (v === '' ? undefined : v), optId = z.preprocess(blank, z.uuid().optional()), optText = z.preprocess(blank, z.string().max(60).optional());
const listQuery = pageQuery.extend({ status: optText, channel: optText, leadId: optId, userId: optId, teamId: optId });
const peopleQuery = z.object({ search: optText, teamId: optId }), attendanceQuery = rangeQuery.extend({ userId: optId, teamId: optId });
const reason = z.object({ reason: z.string().trim().min(3, 'Give a reason').max(300) });

@ApiTags('Dashboard and reports')
@Controller()
export class AnalyticsController {
  constructor(@Inject(RUNTIME) private readonly rt: Runtime) {}
  @Get('dashboard') async dashboard(@C() c: Ctx, @ZQuery(analyticsQuery) q: AnalyticsQuery) {
    const key = `dash:${c.orgId}:${c.user.id}:${sha256(JSON.stringify([q, [...c.user.permissions]]))}`, hit = await this.rt.deps.cache!.get(key);
    if (hit) return JSON.parse(hit) as Awaited<ReturnType<typeof analytics.dashboard>>;
    const d = await analytics.dashboard(c, q);
    await this.rt.deps.cache!.set(key, JSON.stringify(d), 3);
    return d;
  }
  @Get('reports') list() { return analytics.reportList(); }
  @Get('reports/:key') async report(@C() c: Ctx, @Param('key') key: string, @ZQuery(reportQuery) q: O<typeof reportQuery>, @Res({ passthrough: true }) res: Response) {
    const { format, ...f } = q;
    if (!format || format === 'json') return analytics.report(c, key, f);
    const x = await analytics.exportReport(c, key, f, format);
    sendFile(res, x.name, MIME[format], x.data);
  }
  @Get('search') search(@C() c: Ctx, @Query('q') q = '') { return globalSearch(c, String(q).slice(0, 100)); }
}
@ApiTags('Campaigns')
@Controller('campaigns')
export class CampaignsController {
  @Get() list(@C() c: Ctx, @ZQuery(listQuery) q: O<typeof listQuery>) { return campaigns.list(c, q); }
  @Post() create(@C() c: Ctx, @ZBody(campaignInput) b: O<typeof campaignInput>) { return campaigns.save(c, b); }
  @Get(':id') get(@C() c: Ctx, @Param('id') id: string) { return campaigns.get(c, id); }
  @Put(':id') update(@C() c: Ctx, @Param('id') id: string, @ZBody(campaignInput) b: O<typeof campaignInput>) { return campaigns.save(c, b, id); }
  @Post(':id/status') status(@C() c: Ctx, @Param('id') id: string, @ZBody(campaignStatusInput) b: { status: (typeof CAMPAIGN_STATUSES)[number] }) { return campaigns.setStatus(c, id, b.status); }
  @Post(':id/leads') leads(@C() c: Ctx, @Param('id') id: string, @ZBody(campaignLeadsInput) b: O<typeof campaignLeadsInput>) { return campaigns.addLeads(c, id, b); }
}
@ApiTags('Employees')
@Controller()
export class PeopleController {
  @Get('directory') directory(@C() c: Ctx) { return people.directory(c); }
  @Get('lookups') async lookups(@C() c: Ctx) {
    const [services, sources, teams, cps] = await Promise.all([c.db.service.findMany({ where: { isActive: true }, select: { id: true, name: true, unitPrice: true, taxRate: true, discountedFee: true, batches: true, duration: true, mode: true }, orderBy: { name: 'asc' } }), c.db.leadSource.findMany({ select: { id: true, key: true, name: true, hidden: true }, orderBy: { name: 'asc' } }), c.db.team.findMany({ select: { id: true, name: true, leaderId: true }, orderBy: { name: 'asc' } }), c.db.campaign.findMany({ where: { status: { notIn: ['CANCELLED'] } }, select: { id: true, name: true, status: true }, orderBy: { startDate: 'desc' } })]);
    return { services, sources, teams, campaigns: cps };
  }
  @Post('sources') addSource(@C() c: Ctx, @ZBody(sourceInput) b: { name: string }) { return sales.saveSource(c, b.name); }
  @Patch('sources/:id') renameSource(@C() c: Ctx, @Param('id') id: string, @ZBody(sourceUpdate) b: O<typeof sourceUpdate>) { return b.name === undefined && b.hidden !== undefined ? sales.setSourceHidden(c, id, b.hidden) : sales.saveSource(c, b.name ?? '', id, b.hidden); }
  @Get('employees') employees(@C() c: Ctx, @ZQuery(peopleQuery) q: O<typeof peopleQuery>) { return people.employees(c, q); }
  @Post('employees') create(@C() c: Ctx, @ZBody(employeeInput) b: O<typeof employeeInput>) { return people.saveEmployee(c, b); }
  @Put('employees/:id') update(@C() c: Ctx, @Param('id') id: string, @ZBody(employeeInput) b: O<typeof employeeInput>) { return people.saveEmployee(c, b, id); }
  @Post('employees/:id/status') async status(@C() c: Ctx, @Param('id') id: string, @ZBody(statusInput) b: { isActive: boolean }) { return people.setEmployeeStatus(c, id, b.isActive); }
  @Delete('employees/:id') removeEmployee(@C() c: Ctx, @Param('id') id: string) { return people.removeEmployee(c, id); }
  @Post('employees/:id/hand-over') handOver(@C() c: Ctx, @Param('id') id: string, @ZBody(reassignInput) b: { userId: string }) { return people.handOver(c, id, b.userId); }
  @Put('employees/:id/targets') async targets(@C() c: Ctx, @Param('id') id: string, @ZBody(targetsInput) b: O<typeof targetsInput>) { await people.setTargets(c, id, b); return { ok: true }; }
  @Get('roles') roles(@C() c: Ctx) { return people.roles(c); }
  @Get('teams') teams(@C() c: Ctx) { return people.teams(c); }
  @Post('teams') addTeam(@C() c: Ctx, @ZBody(teamInput) b: O<typeof teamInput>) { return people.saveTeam(c, b); }
  @Put('teams/:id') saveTeam(@C() c: Ctx, @Param('id') id: string, @ZBody(teamInput) b: O<typeof teamInput>) { return people.saveTeam(c, b, id); }
  @Get('shifts') shifts(@C() c: Ctx) { return people.shifts(c); }
  @Post('shifts') addShift(@C() c: Ctx, @ZBody(shiftInput) b: O<typeof shiftInput>) { return people.saveShift(c, b); }
  @Put('shifts/:id') saveShift(@C() c: Ctx, @Param('id') id: string, @ZBody(shiftInput) b: O<typeof shiftInput>) { return people.saveShift(c, b, id); }
  @Post('presence') async presence(@C() c: Ctx, @ZBody(presenceInput) b: { status: 'AVAILABLE' }) { await people.changePresence(c, b.status); return { ok: true }; }
  @Get('attendance') attendance(@C() c: Ctx, @ZQuery(attendanceQuery) q: O<typeof attendanceQuery>) { const r = resolveRange(q.range ?? 'week', c.now, c.tz, q.from, q.to); return people.attendance(c, { ...r, userId: q.userId, teamId: q.teamId }); }
  @Get('attendance/today') async today(@C() c: Ctx) { return { record: await people.todayRecord(c) }; }
  @Post('attendance/:action') async clock(@C() c: Ctx, @Param('action') a: string) { if (!['in', 'out', 'break-start', 'break-end'].includes(a)) throw invalid('Unknown action.'); return { record: await people.clock(c, a as 'in') }; }
  @Get('monitoring') monitoring(@C() c: Ctx, @ZQuery(peopleQuery) q: O<typeof peopleQuery>) { return people.monitoring(c, q); }
}
@ApiTags('Quality')
@Controller('quality')
export class QualityController {
  @Get('criteria') criteria(@C() c: Ctx) { return quality.criteria(c); }
  @Put('criteria') save(@C() c: Ctx, @ZBody(criteriaInput) b: O<typeof criteriaInput>) { return quality.saveCriteria(c, b); }
  @Get('reviews') reviews(@C() c: Ctx, @ZQuery(listQuery) q: O<typeof listQuery>) { return quality.reviews(c, q); }
  @Post('reviews') review(@C() c: Ctx, @ZBody(reviewInput) b: O<typeof reviewInput>) { return quality.review(c, b); }
  @Post('reviews/:id/acknowledge') async ack(@C() c: Ctx, @Param('id') id: string) { await quality.acknowledge(c, id); return { ok: true }; }
}
@ApiTags('Communication')
@Controller('messages')
export class MessagesController {
  @Get() list(@C() c: Ctx, @ZQuery(listQuery) q: O<typeof listQuery>) { return messaging.list(c, q); }
  @Post() send(@C() c: Ctx, @ZBody(sendMessageInput) b: O<typeof sendMessageInput>) { return messaging.send(c, b); }
  @Get('channels') channels(@C() c: Ctx) { return messaging.channels(c); }
  @Get('templates') templates(@C() c: Ctx) { return messaging.templates(c); }
  @Post('templates') add(@C() c: Ctx, @ZBody(templateInput) b: O<typeof templateInput>) { return messaging.saveTemplate(c, b); }
  @Put('templates/:id') save(@C() c: Ctx, @Param('id') id: string, @ZBody(templateInput) b: O<typeof templateInput>) { return messaging.saveTemplate(c, b, id); }
  @Post(':id/retry') async retry(@C() c: Ctx, @Param('id') id: string) { await messaging.retry(c, id); return { ok: true }; }
}
@ApiTags('Notifications')
@Controller('notifications')
export class NotificationsController {
  @Get() async list(@C() c: Ctx, @ZQuery(pageQuery) q: O<typeof pageQuery>) {
    const where = { userId: c.user.id! }, [items, unread] = await Promise.all([c.db.notification.findMany({ where, orderBy: { createdAt: 'desc' }, take: q.pageSize, skip: (q.page - 1) * q.pageSize }), c.db.notification.count({ where: { ...where, readAt: null } })]);
    return { items, unread };
  }
  @Post('read-all') async all(@C() c: Ctx) { await c.db.notification.updateMany({ where: { userId: c.user.id!, readAt: null }, data: { readAt: c.now } }); return { ok: true }; }
  @Post(':id/read') async read(@C() c: Ctx, @Param('id') id: string) { await c.db.notification.updateMany({ where: { id, userId: c.user.id! }, data: { readAt: c.now } }); return { ok: true }; }
}
@ApiTags('AI assistant')
@Controller('ai')
export class AiController {
  @Limit(30, 60) @Post('command') command(@C() c: Ctx, @ZBody(aiCommandInput) b: O<typeof aiCommandInput>) { return assistant.command(c, b); }
  @Limit(20, 60) @Post('summarize') summarize(@C() c: Ctx, @ZBody(aiCallInput) b: O<typeof aiCallInput>) { return assistant.summarizeCall(c, b); }
  @Limit(10, 60) @Post('transcribe') @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 25 * 1024 * 1024, files: 1 } })) transcribe(@C() c: Ctx, @Query('allowExternal') ok: string, @UploadedFile() f?: Express.Multer.File) { if (!f) throw invalid('Choose an audio file.', 'file'); return assistant.transcribe(c, f.buffer, f.originalname, ok === 'true'); }
}
@ApiTags('Administration')
@Controller('admin')
export class AdminController {
  @Get('settings') settings(@C() c: Ctx) { return org.getSettings(c); }
  @Put('settings') async save(@C() c: Ctx, @ZBody(orgSettings) b: OrgSettings) { await org.saveSettings(c, b); return { ok: true }; }
  @Put('organization') async organization(@C() c: Ctx, @ZBody(organizationInput) b: O<typeof organizationInput>) { await org.saveOrganization(c, b); return { ok: true }; }
  @Post('branding/:kind') @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 1024 * 1024, files: 1 } })) upload(@C() c: Ctx, @Param('kind') kind: string, @UploadedFile() f?: Express.Multer.File) { if (!f) throw invalid('Choose an image.', 'file'); return branding.uploadAsset(c, kind, f.buffer); }
  @Delete('branding/:kind') async unbrand(@C() c: Ctx, @Param('kind') kind: string) { await branding.removeAsset(c, kind); return { ok: true }; }
  @Get('branding/:kind') async preview(@C() c: Ctx, @Param('kind') kind: string, @Res() res: Response) { const a = await branding.readAsset(c.deps, kind, c); if (!a) throw invalid('No image has been uploaded.', 'file'); sendFile(res, kind, a.mime, a.data, true); }
  @Get('roles') roles(@C() c: Ctx) { return org.rolesWithPermissions(c); }
  @Put('roles/:id') async role(@C() c: Ctx, @Param('id') id: string, @ZBody(rolePermissionsInput) b: { permissions: string[] }) { await org.setRolePermissions(c, id, b.permissions); return { ok: true }; }
  @Get('integrations') integrations(@C() c: Ctx) { return org.integrations(c); }
  @Put('integrations/:kind') async integration(@C() c: Ctx, @Param('kind') kind: string, @ZBody(integrationInput) b: O<typeof integrationInput>) { await org.saveIntegration(c, kind, b); return { ok: true }; }
  @Get('audit-logs') audit(@C() c: Ctx, @ZQuery(auditQuery) q: O<typeof auditQuery>) { return org.auditLogs(c, q); }
  @Get('suppression') suppression(@C() c: Ctx, @ZQuery(pageQuery) q: O<typeof pageQuery>) { return org.suppressionList(c, q); }
  @Post('suppression') async suppress(@C() c: Ctx, @ZBody(suppressionInput) b: O<typeof suppressionInput>) { await org.addSuppression(c, b); return { ok: true }; }
  @Delete('suppression/:id') async lift(@C() c: Ctx, @Param('id') id: string, @ZBody(reason) b: { reason: string }) { await org.liftSuppression(c, id, b.reason); return { ok: true }; }
  @Get('data-requests') requests(@C() c: Ctx) { return org.dataRequests(c); }
  @Patch('data-requests/:id/complete') async erase(@C() c: Ctx, @Param('id') id: string) { await org.completeErasure(c, id); return { ok: true }; }
}
