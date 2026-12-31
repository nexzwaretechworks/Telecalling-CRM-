import { Controller, Delete, Get, Param, Post, Query, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { alerts, dataExport, type Ctx } from '@nexzware/domain';
import { leaveInput, z } from '@nexzware/validation';
import type { Response } from 'express';
import { C, Limit, MIME, sendFile, ZBody, ZQuery } from '../http';

const day = z.preprocess((v) => (v === '' ? undefined : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional());
const exportQuery = z.object({ format: z.enum(['csv', 'xlsx']).default('xlsx'), from: day, to: day });

@ApiTags('Alerts')
@Controller('alerts')
export class AlertsController {
  @Get() overview(@C() c: Ctx) { return alerts.overview(c); }
  @Limit(6, 60) @Post('run') run(@C() c: Ctx) { return alerts.runNow(c); }
}
@ApiTags('Alerts')
@Controller('leaves')
export class LeavesController {
  @Get() list(@C() c: Ctx) { return alerts.leaves(c); }
  @Post() add(@C() c: Ctx, @ZBody(leaveInput) b: z.output<typeof leaveInput>) { return alerts.addLeave(c, b); }
  @Delete(':id') async remove(@C() c: Ctx, @Param('id') id: string) { await alerts.removeLeave(c, id); return { ok: true }; }
}
@ApiTags('Data import and export')
@Controller('data')
export class DataController {
  @Get('exports') list(@C() c: Ctx) { return dataExport.available(c); }
  @Limit(20, 60) @Get('export/:kind') async export(@C() c: Ctx, @Param('kind') kind: string, @ZQuery(exportQuery) q: z.output<typeof exportQuery>, @Res() res: Response) {
    const f = await dataExport.exportData(c, kind, q.format, { from: q.from, to: q.to }); sendFile(res, f.name, MIME[q.format], f.data);
  }
  @Get('import-template') async template(@Query('format') format: string, @Res() res: Response) { const fmt = format === 'csv' ? 'csv' : 'xlsx', f = await dataExport.importTemplate(fmt); sendFile(res, f.name, MIME[fmt], f.data); }
}
