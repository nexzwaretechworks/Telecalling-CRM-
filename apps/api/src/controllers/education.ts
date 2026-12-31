import { Body, Controller, Get, Param, Patch, Post, Res, UploadedFile } from '@nestjs/common';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import { admissions, documents, files, home, notes, students, type Ctx } from '@nexzware/domain';
import { admissionInput, admissionQuery, admissionUpdate, noteQuery, noteSave, noteToEnquiry, studentQuery, studentUpdate, z } from '@nexzware/validation';
import type { Response } from 'express';
import { C, MIME, sendFile, ZBody, ZQuery } from '../http';
import { categoryOf, docUpload, requireFile } from './leads';

type O<T extends z.ZodType> = z.output<T>;
const pinInput = z.object({ pinned: z.boolean() });
const archiveInput = z.object({ archived: z.boolean() });
const restoreInput = z.object({ revisionId: z.uuid() });
const linkInput = z.object({ leadId: z.uuid() });

@ApiTags('Dashboard')
@Controller('home')
export class HomeController {
  @Get() summary(@C() c: Ctx) { return home.summary(c); }
}
@ApiTags('Customers')
@Controller('students')
export class StudentsController {
  @Get() list(@C() c: Ctx, @ZQuery(studentQuery) q: O<typeof studentQuery>) { return students.list(c, q); }
  @Get(':id') profile(@C() c: Ctx, @Param('id') id: string) { return students.profile(c, id); }
  @Patch(':id') update(@C() c: Ctx, @Param('id') id: string, @ZBody(studentUpdate) b: O<typeof studentUpdate>) { return students.update(c, id, b); }
}
@ApiTags('Notes')
@Controller('notes')
export class NotesController {
  @Get() list(@C() c: Ctx, @ZQuery(noteQuery) q: O<typeof noteQuery>) { return notes.list(c, q); }
  @Post() create(@C() c: Ctx, @ZBody(noteSave) b: O<typeof noteSave>) { return notes.create(c, b); }
  @Get(':id') detail(@C() c: Ctx, @Param('id') id: string) { return notes.detail(c, id); }
  @Patch(':id') save(@C() c: Ctx, @Param('id') id: string, @ZBody(noteSave) b: O<typeof noteSave>) { return notes.save(c, id, b); }
  @Post(':id/pin') pin(@C() c: Ctx, @Param('id') id: string, @ZBody(pinInput) b: { pinned: boolean }) { return notes.pin(c, id, b.pinned); }
  @Post(':id/archive') archive(@C() c: Ctx, @Param('id') id: string, @ZBody(archiveInput) b: { archived: boolean }) { return notes.setArchived(c, id, b.archived); }
  @Get(':id/revisions') revisions(@C() c: Ctx, @Param('id') id: string) { return notes.revisions(c, id); }
  @Post(':id/restore') restore(@C() c: Ctx, @Param('id') id: string, @ZBody(restoreInput) b: { revisionId: string }) { return notes.restore(c, id, b.revisionId); }
  @Post(':id/link') link(@C() c: Ctx, @Param('id') id: string, @ZBody(linkInput) b: { leadId: string }) { return notes.linkTo(c, id, b.leadId); }
  @Post(':id/enquiry') toEnquiry(@C() c: Ctx, @Param('id') id: string, @ZBody(noteToEnquiry) b: O<typeof noteToEnquiry>) { return notes.toEnquiry(c, id, b); }
  @ApiConsumes('multipart/form-data') @Post(':id/attachments') @docUpload() attach(@C() c: Ctx, @Param('id') id: string, @Body('category') cat: string | undefined, @UploadedFile() f?: Express.Multer.File) { const x = requireFile(f); return files.attach(c, { noteId: id }, x.originalname, x.buffer, categoryOf(cat)); }
}
@ApiTags('Conversions')
@Controller('admissions')
export class AdmissionsController {
  @Get() list(@C() c: Ctx, @ZQuery(admissionQuery) q: O<typeof admissionQuery>) { return admissions.list(c, q); }
  @Post() convert(@C() c: Ctx, @ZBody(admissionInput) b: O<typeof admissionInput>) { return admissions.convert(c, b); }
  @Get(':id') detail(@C() c: Ctx, @Param('id') id: string) { return admissions.detail(c, id); }
  @Patch(':id') update(@C() c: Ctx, @Param('id') id: string, @ZBody(admissionUpdate) b: O<typeof admissionUpdate>) { return admissions.update(c, id, b); }
  @Get(':id/pdf') async pdf(@C() c: Ctx, @Param('id') id: string, @Res() res: Response) { const f = await documents.admissionConfirmation(c, id); sendFile(res, f.name, MIME.pdf, f.data); }
}
