import { Inject, type OnModuleDestroy } from '@nestjs/common';
import { type OnGatewayConnection, type OnGatewayInit, WebSocketGateway } from '@nestjs/websockets';
import { auth, EVENTS_CHANNEL, redisConnection, type RealtimeEvent } from '@nexzware/domain';
import type { Server, Socket } from 'socket.io';
import { RUNTIME, type Runtime } from './http';

/** Pushes events published by the API and the worker to the right browsers. Rooms are chosen on the server from the session. */
@WebSocketGateway({ path: '/ws' })
export class RealtimeGateway implements OnGatewayInit<Server>, OnGatewayConnection, OnModuleDestroy {
  private sub?: ReturnType<typeof redisConnection>;
  constructor(@Inject(RUNTIME) private readonly rt: Runtime) {}
  afterInit(server: Server) {
    this.sub = redisConnection(this.rt.deps.env.REDIS_URL);
    void this.sub.subscribe(EVENTS_CHANNEL);
    this.sub.on('message', (_c, raw) => {
      const e = JSON.parse(raw) as RealtimeEvent;
      if (e.to.userId) server.to(`user:${e.to.userId}`).emit(e.name, e.payload);
      if (e.to.monitor) server.to(`monitor:${e.orgId}`).emit(e.name, e.payload);
      if (e.to.all) server.to(`org:${e.orgId}`).emit(e.name, e.payload);
    });
  }
  async handleConnection(s: Socket) {
    const token = /(?:^|;\s*)nx_session=([^;]+)/.exec(s.handshake.headers.cookie ?? '')?.[1];
    const found = token ? await auth.resolveSession(this.rt.deps, decodeURIComponent(token)).catch(() => null) : null;
    if (!found) { s.disconnect(true); return; }
    const { ctx } = found;
    await s.join([`user:${ctx.user.id}`, `org:${ctx.orgId}`, ...(ctx.user.permissions.has('monitoring.view') ? [`monitor:${ctx.orgId}`] : [])]);
  }
  onModuleDestroy() { this.sub?.disconnect(); }
}
