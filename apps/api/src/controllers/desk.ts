import { Controller, Get, Inject, Param, Patch, Post, Query, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { assistant, calls, DomainError, followUps, meetings, outcomes, signPayload, verifyPayload, type Ctx } from '@nexzware/domain';
import { calendarQuery, callQuery, completeInput, followUpInput, followUpQuery, meetingInput, meetingUpdate, outcomeInput, queueQuery, reassignInput, rescheduleInput, simulateIncomingInput, snoozeInput, startCallInput, transferInput, z } from '@nexzware/validation';
import type { Response } from 'express';
import { C, Public, RUNTIME, sendFile, ZBody, ZQuery, type Runtime } from '../http';

type O<T extends z.ZodType> = z.output<T>;
@ApiTags('Call Desk')
@Controller('call-desk')
export class DeskController {
  @Get('queue') queue(@C() c: Ctx, @ZQuery(queueQuery) q: O<typeof queueQuery>) { return calls.queue(c, q); }
  @Get('progress') progress(@C() c: Ctx) { return calls.progress(c); }
  @Get('leads/:id') lead(@C() c: Ctx, @Param('id') id: string) { return calls.deskLead(c, id); }
  @Get('leads/:id/script') script(@C() c: Ctx, @Param('id') id: string) { return assistant.script(c, id); }
  @Post('outcome') outcome(@C() c: Ctx, @ZBody(outcomeInput) b: O<typeof outcomeInput>) { return outcomes.apply(c, b); }
}
@ApiTags('Calls')
@Controller('calls')
export class CallsController {
  constructor(@Inject(RUNTIME) private readonly rt: Runtime) {}
  @Get() list(@C() c: Ctx, @ZQuery(callQuery) q: O<typeof callQuery>) { return calls.list(c, q); }
  @Get('active') async active(@C() c: Ctx) { return { call: await calls.active(c) }; }
  @Post() start(@C() c: Ctx, @ZBody(startCallInput) b: O<typeof startCallInput>) { return calls.start(c, b); }
  @Post('simulate-incoming') incoming(@C() c: Ctx, @ZBody(simulateIncomingInput) b: { leadId?: string }) { return calls.simulateIncoming(c, b.leadId); }
  @Post(':id/transfer') async transfer(@C() c: Ctx, @Param('id') id: string, @ZBody(transferInput) b: { userId: string }) { return { call: await calls.transfer(c, id, b.userId) }; }
  /** Returns a link that works for five minutes, so that recording addresses cannot be shared. */
  @Get(':id/recording') async recording(@C() c: Ctx, @Param('id') id: string) { const r = await calls.recording(c, id); return { url: `/api/v1/recordings/${signPayload({ r: r.id, o: c.orgId }, 300)}`, isSimulated: r.isSimulated }; }
  @Post(':id/dismiss') async dismiss(@C() c: Ctx, @Param('id') id: string) { return { call: await calls.dismiss(c, id) }; }
  @Post(':id/:action') async control(@C() c: Ctx, @Param('id') id: string, @Param('action') a: string) {
    if (!['mute', 'unmute', 'hold', 'resume', 'end', 'accept', 'decline'].includes(a)) throw new DomainError(404, 'NOT_FOUND', 'Unknown call control.');
    return { call: await calls.control(c, id, a as calls.Control) };
  }
}
@ApiTags('Calls')
@Controller('recordings')
export class RecordingsController {
  constructor(@Inject(RUNTIME) private readonly rt: Runtime) {}
  @Public() @Get(':token') async play(@Param('token') token: string, @Res() res: Response) {
    const p = verifyPayload<{ r: string; o: string }>(token);
    if (!p?.r) throw new DomainError(410, 'EXPIRED', 'This recording link has expired. Open it again from the CRM.');
    const { deps } = this.rt, r = await deps.prisma.callRecording.findFirst({ where: { id: p.r, organizationId: p.o } });
    if (!r) throw new DomainError(404, 'NOT_FOUND', 'Recording not found.');
    if (r.isSimulated) return sendFile(res, 'demo-recording.wav', 'audio/wav', calls.demoWav(), true);
    if (r.storageKey) return sendFile(res, 'recording', r.mime, await deps.storage.get(r.storageKey), true);
    // Not archived yet (or archiving is off): stream it from the provider.
    return sendFile(res, 'recording.mp3', r.mime, await calls.fetchProviderRecording(deps, r.externalUrl!), true);
  }
}
@ApiTags('Follow-ups')
@Controller('follow-ups')
export class FollowUpsController {
  @Get() list(@C() c: Ctx, @ZQuery(followUpQuery) q: O<typeof followUpQuery>) { return followUps.list(c, q); }
  @Post() create(@C() c: Ctx, @ZBody(followUpInput) b: O<typeof followUpInput>) { return followUps.create(c, b); }
  @Get(':id') detail(@C() c: Ctx, @Param('id') id: string) { return followUps.detail(c, id); }
  @Post(':id/reschedule') reschedule(@C() c: Ctx, @Param('id') id: string, @ZBody(rescheduleInput) b: O<typeof rescheduleInput>) { return followUps.reschedule(c, id, b); }
  @Post(':id/snooze') snooze(@C() c: Ctx, @Param('id') id: string, @ZBody(snoozeInput) b: { minutes: number }) { return followUps.snooze(c, id, b.minutes); }
  @Post(':id/complete') complete(@C() c: Ctx, @Param('id') id: string, @ZBody(completeInput) b: z.output<typeof completeInput>) { return followUps.complete(c, id, b); }
  @Post(':id/cancel') cancel(@C() c: Ctx, @Param('id') id: string, @ZBody(completeInput) b: { remarks?: string }) { return followUps.finish(c, id, 'CANCELLED', b.remarks); }
  @Post(':id/reassign') reassign(@C() c: Ctx, @Param('id') id: string, @ZBody(reassignInput) b: { userId: string }) { return followUps.reassign(c, id, b.userId); }
}
@ApiTags('Calendar')
@Controller('calendar')
export class CalendarController { @Get() events(@C() c: Ctx, @ZQuery(calendarQuery) q: O<typeof calendarQuery>) { return followUps.calendar(c, q); } }
@ApiTags('Meetings')
@Controller('meetings')
export class MeetingsController {
  @Get() list(@C() c: Ctx, @Query('from') from?: string, @Query('to') to?: string) { return meetings.list(c, { from: from ? new Date(from) : undefined, to: to ? new Date(to) : undefined }); }
  @Post() create(@C() c: Ctx, @ZBody(meetingInput) b: O<typeof meetingInput>) { return meetings.create(c, b); }
  @Patch(':id') update(@C() c: Ctx, @Param('id') id: string, @ZBody(meetingUpdate) b: O<typeof meetingUpdate>) { return meetings.update(c, id, b); }
}
