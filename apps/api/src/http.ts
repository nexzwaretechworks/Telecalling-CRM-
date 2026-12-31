import { type ArgumentsHost, Body, Catch, type CanActivate, createParamDecorator, type ExceptionFilter, type ExecutionContext, HttpException, Inject, Injectable, type PipeTransform, Query, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApiBody, ApiQuery } from '@nestjs/swagger';
import { auth, DomainError, type createDeps, type Ctx, type Deps } from '@nexzware/domain';
import { MODULES, moduleForApi } from '@nexzware/shared';
import { z } from '@nexzware/validation';
import type { Request, Response } from 'express';
import multer from 'multer';

export type Runtime = ReturnType<typeof createDeps>;
export const RUNTIME = Symbol('RUNTIME');
export const DEPS = Symbol('DEPS');
export const COOKIE = 'nx_session';
export interface Req extends Request { ctx?: Ctx; sessionId?: string; csrf?: string }

export const Public = () => SetMetadata('public', true);
export const Limit = (max: number, seconds: number) => SetMetadata('limit', { max, seconds });
/** The signed-in user's context: organization-scoped database, permissions and settings. */
export const C = createParamDecorator((_: unknown, x: ExecutionContext) => x.switchToHttp().getRequest<Req>().ctx);

class ZodPipe implements PipeTransform {
  constructor(private readonly schema: z.ZodType) {}
  transform(value: unknown) {
    const r = this.schema.safeParse(value ?? {});
    if (!r.success) throw new DomainError(422, 'VALIDATION', r.error.issues[0]?.message ?? 'Check the form.', r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
    return r.data;
  }
}
const toSchema = (s: z.ZodType) => z.toJSONSchema(s, { target: 'openapi-3.0', unrepresentable: 'any', io: 'output' }) as { properties?: Record<string, object>; required?: string[] };
/** Validates with the shared Zod schema and documents the same schema in Swagger. */
export const ZBody = (schema: z.ZodType): ParameterDecorator => (target, key, index) => {
  Body(new ZodPipe(schema))(target, key, index);
  ApiBody({ schema: toSchema(schema) as never })(target, key!, Object.getOwnPropertyDescriptor(target, key!)!);
};
export const ZQuery = (schema: z.ZodType): ParameterDecorator => (target, key, index) => {
  Query(new ZodPipe(schema))(target, key, index);
  for (const [name, s] of Object.entries(toSchema(schema).properties ?? {})) ApiQuery({ name, required: false, schema: s as never })(target, key!, Object.getOwnPropertyDescriptor(target, key!)!);
};

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(@Inject(Reflector) private readonly reflector: Reflector, @Inject(RUNTIME) private readonly rt: Runtime) {}
  async canActivate(x: ExecutionContext) {
    const req = x.switchToHttp().getRequest<Req>(), res = x.switchToHttp().getResponse<Response>(), at = [x.getHandler(), x.getClass()];
    const isPublic = this.reflector.getAllAndOverride<boolean>('public', at);
    const limit = this.reflector.getAllAndOverride<{ max: number; seconds: number }>('limit', at) ?? { max: 600, seconds: 60 };
    const custom = Boolean(this.reflector.getAllAndOverride('limit', at)), name = custom ? `${x.getClass().name}.${x.getHandler().name}` : 'all';
    const count = async (who: string, max: number) => {
      const bucket = `rl:${name}:${who}:${Math.floor(Date.now() / 1000 / limit.seconds)}`, n = await this.rt.redis.incr(bucket);
      if (n === 1) await this.rt.redis.expire(bucket, limit.seconds);
      if (n > max) { res.setHeader('Retry-After', limit.seconds); throw new DomainError(429, 'RATE_LIMITED', 'Too many requests. Please wait a moment and try again.'); }
    };
    // A whole office shares one internet address, so signed-in people are counted one by one and the address only guards against floods.
    await count(`ip:${req.ip}`, isPublic ? limit.max : 30_000);
    if (isPublic) return true;
    const token = (req.cookies as Record<string, string> | undefined)?.[COOKIE], s = token ? await auth.resolveSession(this.rt.deps, token, req.ip) : null;
    if (!s) throw new DomainError(401, 'UNAUTHENTICATED', 'Your session has ended. Sign in again.');
    await count(`user:${s.ctx.user.id}`, limit.max);
    // Cookies are sent automatically by the browser, so each change must also carry the token that only our pages can read.
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers['x-csrf-token'] !== s.csrfToken) throw new DomainError(403, 'CSRF', 'Security check failed. Reload the page and try again.');
    // A module that is switched off (or not given to this role) answers nothing, even to a hand-typed address.
    const mod = moduleForApi(req.path.replace(/^\/api\/v\d+\//, '').split('/')[0] ?? '');
    if (mod && s.ctx.user.modulesOff.includes(mod)) throw new DomainError(403, 'MODULE_OFF', `${MODULES[mod].name} is switched off for your organization or role. An administrator can turn it on in Settings → Modules.`);
    req.ctx = s.ctx; req.sessionId = s.sessionId; req.csrf = s.csrfToken;
    return true;
  }
}

@Catch()
export class ErrorFilter implements ExceptionFilter {
  catch(e: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>(), send = (status: number, code: string, message: string, details?: unknown) => res.status(status).json({ error: { code, message, details } });
    if (res.headersSent) return res.end();
    if (e instanceof DomainError) return send(e.status, e.code, e.message, e.details);
    if (e instanceof multer.MulterError) return send(413, 'FILE', 'The file is too large.');
    if (e instanceof HttpException) return send(e.getStatus(), 'HTTP', e.getStatus() === 404 ? 'This address does not exist.' : e.message);
    const code = (e as { code?: string }).code, metaCode = (e as { meta?: { code?: string } }).meta?.code;
    if (code === 'P2007' || code === 'P2023' || metaCode === '22P02' || /invalid input syntax for type uuid/i.test(String((e as Error)?.message))) return send(400, 'BAD_ID', 'The id in the address is not valid.');
    if (code === 'P2002') return send(409, 'CONFLICT', 'A record with these details already exists.');
    console.error('[api] unexpected error', e);
    return send(500, 'INTERNAL', 'Something went wrong on our side. Please try again.');
  }
}
export function sendFile(res: Response, name: string, mime: string, data: Buffer, inline = false) {
  res.setHeader('Content-Type', mime);
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${name.replace(/[^\w.\- ()]/g, '_')}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(data);
}
export const MIME = { csv: 'text/csv; charset=utf-8', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pdf: 'application/pdf' } as const;
export type { Deps };
