import { Body, Controller, Get, Headers, HttpCode, Inject, Param, Post, Query, Req as R, Res } from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import { branding, calls, DomainError, website } from '@nexzware/domain';
import type { Response } from 'express';
import { publicLeadInput, type z } from '@nexzware/validation';
import { Limit, Public, RUNTIME, ZBody, type Req, type Runtime } from '../http';

@ApiTags('Website integration')
@Controller('public')
export class PublicController {
  constructor(@Inject(RUNTIME) private readonly rt: Runtime) {}
  /** Called from the website's "Talk to Our Experts" form. The site key only identifies the organization: it is not a secret. */
  @ApiHeader({ name: 'X-Site-Key', required: true }) @Public() @Limit(8, 600) @HttpCode(202) @Post('leads')
  submit(@Headers('x-site-key') key: string | undefined, @ZBody(publicLeadInput) b: z.output<typeof publicLeadInput>, @R() r: Req) { return website.submitWebsiteLead(this.rt.deps, key ?? '', b, { ip: r.ip }); }
  /** Company name, contacts and colours for the sign-in page. Nothing private. */
  @Public() @Limit(120, 60) @Get('brand') brand() { return branding.publicBrand(this.rt.deps); }
  /** Logo and favicon. The URL carries the upload stamp, so it can be cached for long. */
  @Public() @Limit(240, 60) @Get('brand/:kind') async asset(@Param('kind') kind: string, @Res() res: Response) {
    const a = await branding.readAsset(this.rt.deps, kind);
    if (!a) throw new DomainError(404, 'NOT_FOUND', 'No image has been uploaded.');
    res.setHeader('Content-Type', a.mime); res.setHeader('Cache-Control', 'public, max-age=86400'); res.setHeader('X-Content-Type-Options', 'nosniff'); res.send(a.data);
  }
}
@ApiTags('Provider webhooks')
@Controller('webhooks')
export class WebhooksController {
  constructor(@Inject(RUNTIME) private readonly rt: Runtime) {}
  /** Stores each event once, then applies it. Replays and late events are answered with 200 and change nothing. */
  @Public() @Limit(600, 60) @HttpCode(200) @Post('telephony/exotel')
  async exotel(@Query('token') token: string | undefined, @Body() body: Record<string, unknown>) {
    const { deps } = this.rt, t = deps.telephony;
    if (t.name !== 'exotel' || !t.verifyWebhook(token)) throw new DomainError(401, 'BAD_SIGNATURE', 'Webhook could not be verified.');
    const ev = t.parseWebhook(body ?? {});
    if (!ev) return { status: 'ignored' };
    const call = await deps.prisma.callLog.findFirst({ where: { OR: [{ provider: 'exotel', providerCallId: ev.providerCallId }, ...(ev.correlationId && /^[0-9a-f-]{36}$/.test(ev.correlationId) ? [{ id: ev.correlationId, provider: 'exotel' }] : [])] } });
    if (!call) return { status: 'unknown-call' };
    const { count } = await deps.prisma.webhookEvent.createMany({ data: [{ organizationId: call.organizationId, provider: 'exotel', eventId: ev.eventId, payload: JSON.parse(JSON.stringify(body)) as object }], skipDuplicates: true });
    const where = { provider_eventId: { provider: 'exotel', eventId: ev.eventId } };
    if (!count && (await deps.prisma.webhookEvent.findUnique({ where }))?.status === 'PROCESSED') return { status: 'duplicate' };
    try {
      const status = await calls.applyEvent(deps, call.organizationId, { ...ev, callId: call.id, payload: body });
      await deps.prisma.webhookEvent.update({ where, data: { status: 'PROCESSED', processedAt: deps.now(), error: status === 'applied' ? null : status } });
      return { status };
    } catch (e) { await deps.prisma.webhookEvent.update({ where, data: { status: 'FAILED', error: String(e).slice(0, 500) } }); throw e; }
  }
}
@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(@Inject(RUNTIME) private readonly rt: Runtime) {}
  @Public() @Get() live() { return { status: 'ok' }; }
  @Public() @Get('ready') async ready() { await Promise.all([this.rt.deps.prisma.$queryRaw`SELECT 1`, this.rt.redis.ping()]); return { status: 'ready' }; }
}
