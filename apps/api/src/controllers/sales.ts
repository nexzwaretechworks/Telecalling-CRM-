import { Controller, Delete, Get, Param, Patch, Post, Put, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import { deals, documents, invalid, sales, support, type Ctx } from '@nexzware/domain';
import { customerUpdate, dealInput, dealUpdate, moveDealInput, noteInput, pageQuery, paymentInput, quotationInput, rangeQuery, serviceInput, statusInput, ticketInput, ticketUpdate, z } from '@nexzware/validation';
import type { Response } from 'express';
import { C, MIME, sendFile, ZBody, ZQuery } from '../http';

type O<T extends z.ZodType> = z.output<T>;
const blank = (v: unknown) => (v === '' ? undefined : v);
const boardQuery = rangeQuery.extend({ ownerId: z.preprocess(blank, z.uuid().optional()), serviceId: z.preprocess(blank, z.uuid().optional()), priority: z.preprocess(blank, z.enum(['LOW', 'NORMAL', 'HIGH']).optional()), search: z.string().max(100).optional(), status: z.preprocess(blank, z.enum(['OPEN', 'WON', 'LOST']).optional()) });
const statusOf = <const T extends readonly [string, ...string[]]>(v: T) => pageQuery.extend({ status: z.preprocess(blank, z.enum(v).optional()) });
const quoteQuery = statusOf(['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'SENT', 'ACCEPTED', 'REJECTED', 'EXPIRED']), invoiceQuery = statusOf(['DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'CANCELLED']);
const ticketQuery = pageQuery.extend({ status: z.preprocess(blank, z.string().regex(/^(OPEN|IN_PROGRESS|WAITING|RESOLVED|CLOSED)(,(OPEN|IN_PROGRESS|WAITING|RESOLVED|CLOSED))*$/).optional()), mine: z.string().optional().transform((v) => v === 'true') });

@ApiTags('Pipeline')
@Controller('deals')
export class DealsController {
  @Get() board(@C() c: Ctx, @ZQuery(boardQuery) q: O<typeof boardQuery>) { return deals.board(c, q); }
  @Get('analytics') analytics(@C() c: Ctx, @Query('ownerId') ownerId?: string) { return deals.analytics(c, { ownerId: ownerId || undefined }); }
  @Post() create(@C() c: Ctx, @ZBody(dealInput) b: O<typeof dealInput>) { return deals.create(c, b); }
  @Get(':id') detail(@C() c: Ctx, @Param('id') id: string) { return deals.detail(c, id); }
  @Patch(':id') update(@C() c: Ctx, @Param('id') id: string, @ZBody(dealUpdate) b: O<typeof dealUpdate>) { return deals.update(c, id, b); }
  @Get(':id/admission-letter') async letter(@C() c: Ctx, @Param('id') id: string, @Res() res: Response) { const f = await documents.admissionLetter(c, id); sendFile(res, f.name, MIME.pdf, f.data, true); }
  @Post(':id/move') move(@C() c: Ctx, @Param('id') id: string, @ZBody(moveDealInput) b: O<typeof moveDealInput>) { return deals.move(c, id, b); }
}
@ApiTags('Catalog')
@Controller('services')
export class ServicesController {
  @Get() list(@C() c: Ctx, @Query('all') all?: string) { return sales.services(c, all === 'true'); }
  @Post() create(@C() c: Ctx, @ZBody(serviceInput) b: O<typeof serviceInput>) { return sales.saveService(c, b); }
  @Put(':id') update(@C() c: Ctx, @Param('id') id: string, @ZBody(serviceInput) b: O<typeof serviceInput>) { return sales.saveService(c, b, id); }
  @Post(':id/status') status(@C() c: Ctx, @Param('id') id: string, @ZBody(statusInput) b: { isActive: boolean }) { return sales.setServiceStatus(c, id, b.isActive); }
  @Delete(':id') remove(@C() c: Ctx, @Param('id') id: string) { return sales.removeService(c, id); }
  @ApiConsumes('multipart/form-data') @Post(':id/brochure') @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 50 * 1024 * 1024, files: 1 } })) uploadBrochure(@C() c: Ctx, @Param('id') id: string, @UploadedFile() f?: Express.Multer.File) { if (!f) throw invalid('Choose a PDF file.', 'file'); return sales.uploadBrochure(c, id, f.originalname, f.buffer); }
  @Delete(':id/brochure') removeBrochure(@C() c: Ctx, @Param('id') id: string) { return sales.removeBrochure(c, id); }
  @Get(':id/brochure') async brochure(@C() c: Ctx, @Param('id') id: string, @Res() res: Response) { const f = await documents.courseBrochure(c, id); sendFile(res, f.name, MIME.pdf, f.data, true); }
}
@ApiTags('Quotations')
@Controller('quotations')
export class QuotationsController {
  @Get() list(@C() c: Ctx, @ZQuery(quoteQuery) q: O<typeof quoteQuery>) { return sales.quotations(c, q); }
  @Post() create(@C() c: Ctx, @ZBody(quotationInput) b: O<typeof quotationInput>) { return sales.saveQuotation(c, b); }
  @Get(':id') get(@C() c: Ctx, @Param('id') id: string) { return sales.quotation(c, id); }
  @Put(':id') update(@C() c: Ctx, @Param('id') id: string, @ZBody(quotationInput) b: O<typeof quotationInput>) { return sales.saveQuotation(c, b, id); }
  @Get(':id/pdf') async pdf(@C() c: Ctx, @Param('id') id: string, @Res() res: Response) { const f = await documents.documentPdf(c, 'quotation', id); sendFile(res, f.name, MIME.pdf, f.data, true); }
  @Post(':id/:action') action(@C() c: Ctx, @Param('id') id: string, @Param('action') a: string) { return sales.quotationAction(c, id, a); }
}
@ApiTags('Customers')
@Controller('customers')
export class CustomersController {
  @Get() list(@C() c: Ctx, @ZQuery(pageQuery) q: O<typeof pageQuery>) { return sales.customers(c, q); }
  @Get(':id') get(@C() c: Ctx, @Param('id') id: string) { return sales.customer(c, id); }
  @Patch(':id') async update(@C() c: Ctx, @Param('id') id: string, @ZBody(customerUpdate) b: O<typeof customerUpdate>) { await sales.updateCustomer(c, id, b); return { ok: true }; }
}
@ApiTags('Tasks')
@Controller('tasks')
export class TasksController {
  @Get() list(@C() c: Ctx) { return sales.tasks(c, {}); }
  @Post(':id/complete') async done(@C() c: Ctx, @Param('id') id: string) { await sales.completeTask(c, id); return { ok: true }; }
}
@ApiTags('Payments')
@Controller('invoices')
export class InvoicesController {
  @Get() list(@C() c: Ctx, @ZQuery(invoiceQuery) q: O<typeof invoiceQuery>) { return sales.invoices(c, q); }
  @Get(':id/pdf') async pdf(@C() c: Ctx, @Param('id') id: string, @Res() res: Response) { const f = await documents.documentPdf(c, 'invoice', id); sendFile(res, f.name, MIME.pdf, f.data, true); }
  @Post(':id/payments') pay(@C() c: Ctx, @Param('id') id: string, @ZBody(paymentInput) b: O<typeof paymentInput>) { return sales.addPayment(c, id, b); }
  @Post(':id/issue') async issue(@C() c: Ctx, @Param('id') id: string) { await sales.invoiceAction(c, id, 'issue'); return { ok: true }; }
  @Post(':id/cancel') async cancel(@C() c: Ctx, @Param('id') id: string) { await sales.invoiceAction(c, id, 'cancel'); return { ok: true }; }
}
@ApiTags('Support')
@Controller('tickets')
export class TicketsController {
  @Get() list(@C() c: Ctx, @ZQuery(ticketQuery) q: O<typeof ticketQuery>) { return support.list(c, q); }
  @Post() create(@C() c: Ctx, @ZBody(ticketInput) b: O<typeof ticketInput>) { return support.create(c, b); }
  @Get(':id') get(@C() c: Ctx, @Param('id') id: string) { return support.get(c, id); }
  @Patch(':id') update(@C() c: Ctx, @Param('id') id: string, @ZBody(ticketUpdate) b: O<typeof ticketUpdate>) { return support.update(c, id, b); }
  @Post(':id/comments') comment(@C() c: Ctx, @Param('id') id: string, @ZBody(noteInput) b: { body: string }) { return support.comment(c, id, b.body); }
}
