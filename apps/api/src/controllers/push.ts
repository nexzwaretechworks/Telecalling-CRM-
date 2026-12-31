import { Controller, Get, Inject, Post, Query, Req as R } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { push, type Ctx } from '@nexzware/domain';
import { z } from '@nexzware/validation';
import { C, Limit, RUNTIME, ZBody, type Req, type Runtime } from '../http';

export const pushSubscriptionInput = z.object({ endpoint: z.url().max(1000), keys: z.object({ p256dh: z.string().min(1).max(300), auth: z.string().min(1).max(100) }) });
const subscribeInput = pushSubscriptionInput.extend({ previousEndpoint: z.url().max(1000).optional() });
const endpointInput = z.object({ endpoint: z.url().max(1000).optional() });

/** Browser push for the signed-in person. Only the VAPID public key is ever returned. */
@ApiTags('Push notifications')
@Controller('push')
export class PushController {
  constructor(@Inject(RUNTIME) private readonly rt: Runtime) {}
  @Get('status') status(@C() c: Ctx, @Query('endpoint') endpoint?: string) { return push.status(c, endpoint?.slice(0, 1000)); }
  @Limit(30, 60) @Post('subscribe') subscribe(@C() c: Ctx, @ZBody(subscribeInput) b: z.output<typeof subscribeInput>, @R() r: Req) { return push.subscribe(c, { ...b, userAgent: r.headers['user-agent'] }, b.previousEndpoint); }
  @Post('unsubscribe') unsubscribe(@C() c: Ctx, @ZBody(endpointInput) b: z.output<typeof endpointInput>) { return push.unsubscribe(c, b.endpoint); }
  @Limit(10, 60) @Post('test') test(@C() c: Ctx, @ZBody(endpointInput) b: z.output<typeof endpointInput>) { return push.test(c, b.endpoint); }
}
