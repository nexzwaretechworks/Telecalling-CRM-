import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import { files, imports, invalid, leads, need, org, type Ctx } from '@nexzware/domain';
import { DOC_CATEGORIES } from '@nexzware/shared';
import { attachmentMeta, assignInput, bulkIdsInput, bulkStatusInput, consentInput, importCommitInput, leadInput, leadQuery, leadUpdate, mergeInput, noteInput, pageQuery, savedViewInput, z, type LeadQuery } from '@nexzware/validation';
import type { Response } from 'express';
import { C, MIME, sendFile, ZBody, ZQuery } from '../http';

type O<T extends z.ZodType> = z.output<T>;
const exportQuery = leadQuery.extend({ format: z.enum(['csv', 'xlsx', 'pdf']).default('xlsx') });
const reasonInput = z.object({ notes: z.string().max(500).optional() });
const upload = (mb: number) => UseInterceptors(FileInterceptor('file', { limits: { fileSize: mb * 1024 * 1024, files: 1 } }));
export const requireFile = (f?: Express.Multer.File) => { if (!f) throw invalid('Choose a file.', 'file'); return f; };
export const docUpload = () => upload(files.MAX_UPLOAD_MB);
export const categoryOf = (v?: string) => ((DOC_CATEGORIES as readonly string[]).includes(v ?? '') ? v : 'OTHER') as (typeof DOC_CATEGORIES)[number];

@ApiTags('Leads')
@Controller('leads')
export class LeadsController {
  @Get() list(@C() c: Ctx, @ZQuery(leadQuery) q: LeadQuery) { return leads.list(c, q); }
  @Post() create(@C() c: Ctx, @ZBody(leadInput) b: O<typeof leadInput>) { return leads.create(c, b); }
  @Get('unassigned') unassigned(@C() c: Ctx, @ZQuery(pageQuery) q: O<typeof pageQuery>) { return leads.unassigned(c, q); }
  @Get('duplicates') duplicates(@C() c: Ctx) { return leads.duplicates(c); }
  @Get('check-phone') checkPhone(@C() c: Ctx, @Query('phone') phone?: string) { return leads.checkPhone(c, phone ?? ''); }
  @Get('export') async export(@C() c: Ctx, @ZQuery(exportQuery) q: LeadQuery & { format: 'csv' | 'xlsx' | 'pdf' }, @Res() res: Response) { const f = await leads.exportLeads(c, q, q.format); sendFile(res, f.name, MIME[q.format], f.data); }
  @Get('import-template') async template(@C() c: Ctx, @Res() res: Response) { need(c, 'leads.import'); sendFile(res, 'lead-import-template.xlsx', MIME.xlsx, await imports.template()); }
  @Get('views') views(@C() c: Ctx) { return c.db.savedView.findMany({ where: { userId: c.user.id!, entity: 'leads' }, orderBy: { createdAt: 'asc' } }); }
  @Post('views') saveView(@C() c: Ctx, @ZBody(savedViewInput) b: O<typeof savedViewInput>) { return c.db.savedView.create({ data: { organizationId: c.orgId, userId: c.user.id!, entity: b.entity, name: b.name, filters: b.filters } }); }
  @Delete('views/:id') async deleteView(@C() c: Ctx, @Param('id') id: string) { await c.db.savedView.deleteMany({ where: { id, userId: c.user.id! } }); return { ok: true }; }
  @Post('assign') assign(@C() c: Ctx, @ZBody(assignInput) b: O<typeof assignInput>) { return leads.assign(c, b); }
  @Post('bulk-status') bulk(@C() c: Ctx, @ZBody(bulkStatusInput) b: O<typeof bulkStatusInput>) { return leads.bulkStatus(c, b); }
  @Post('archive') archive(@C() c: Ctx, @ZBody(bulkIdsInput) b: { leadIds: string[] }) { return leads.setArchived(c, b.leadIds, true); }
  @Post('restore') restore(@C() c: Ctx, @ZBody(bulkIdsInput) b: { leadIds: string[] }) { return leads.setArchived(c, b.leadIds, false); }
  @Post('delete') remove(@C() c: Ctx, @ZBody(bulkIdsInput) b: { leadIds: string[] }) { return leads.remove(c, b.leadIds); }
  @Post('merge') merge(@C() c: Ctx, @ZBody(mergeInput) b: O<typeof mergeInput>) { return leads.merge(c, b); }
  @ApiConsumes('multipart/form-data') @Post('import') @upload(10) preview(@C() c: Ctx, @UploadedFile() f?: Express.Multer.File) { const x = requireFile(f); return imports.preview(c, x.originalname, x.buffer); }
  @Post('import/:id/commit') commit(@C() c: Ctx, @Param('id') id: string, @ZBody(importCommitInput) b: O<typeof importCommitInput>) { return imports.commit(c, id, b); }
  @Get('import/:id/errors') async errors(@C() c: Ctx, @Param('id') id: string, @Res() res: Response) { sendFile(res, 'import-errors.csv', MIME.csv, await imports.errorReport(c, id)); }
  @Get(':id') detail(@C() c: Ctx, @Param('id') id: string) { return leads.detail(c, id); }
  @Patch(':id') update(@C() c: Ctx, @Param('id') id: string, @ZBody(leadUpdate) b: O<typeof leadUpdate>) { return leads.update(c, id, b); }
  @Get(':id/timeline') timeline(@C() c: Ctx, @Param('id') id: string) { return leads.timeline(c, id); }
  @Post(':id/notes') async note(@C() c: Ctx, @Param('id') id: string, @ZBody(noteInput) b: { body: string }) { await leads.addNote(c, id, b.body); return { ok: true }; }
  @Post(':id/claim') claim(@C() c: Ctx, @Param('id') id: string) { return leads.claim(c, id); }
  @Post(':id/consent') async consent(@C() c: Ctx, @Param('id') id: string, @ZBody(consentInput) b: O<typeof consentInput>) { await leads.recordConsent(c, id, b); return { ok: true }; }
  @Post(':id/erasure') async erase(@C() c: Ctx, @Param('id') id: string, @ZBody(reasonInput) b: { notes?: string }) { await org.requestErasure(c, id, b.notes); return { ok: true }; }
  @ApiConsumes('multipart/form-data') @Post(':id/attachments') @docUpload() attach(@C() c: Ctx, @Param('id') id: string, @Body('category') cat: string | undefined, @UploadedFile() f?: Express.Multer.File) { const x = requireFile(f); return files.attach(c, { leadId: id }, x.originalname, x.buffer, categoryOf(cat)); }
  @Get(':id/attachments') attachments(@C() c: Ctx, @Param('id') id: string) { return files.listForLead(c, id); }
}
@ApiTags('Leads')
@Controller('attachments')
export class AttachmentsController {
  /** ?inline=1 previews PDFs and images in the browser; everything else downloads. Files are served only through this check. */
  @Get(':id') async get(@C() c: Ctx, @Param('id') id: string, @Query('inline') inline: string | undefined, @Res() res: Response) { const a = await files.readAttachment(c, id); sendFile(res, a.name, a.mime, a.data, inline === '1' && /^(application\/pdf|image\/(png|jpeg))$/.test(a.mime)); }
  @Get(':id/versions') versions(@C() c: Ctx, @Param('id') id: string) { return files.versions(c, id); }
  @Patch(':id') update(@C() c: Ctx, @Param('id') id: string, @ZBody(attachmentMeta) b: O<typeof attachmentMeta>) { return files.update(c, id, b); }
  @ApiConsumes('multipart/form-data') @Post(':id/replace') @docUpload() replace(@C() c: Ctx, @Param('id') id: string, @UploadedFile() f?: Express.Multer.File) { const x = requireFile(f); return files.replace(c, id, x.originalname, x.buffer); }
  @Delete(':id') async remove(@C() c: Ctx, @Param('id') id: string) { await files.removeAttachment(c, id); return { ok: true }; }
}
