import { Controller, Delete, Get, Inject, Param, Patch, Post, Req as R, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { auth, push as pushApi, type Ctx } from '@nexzware/domain';
import { changePasswordInput, forgotPasswordInput, loginInput, mfaCodeInput, profileInput, resetPasswordInput, z } from '@nexzware/validation';
import type { Response } from 'express';
import { C, COOKIE, Limit, Public, RUNTIME, ZBody, type Req, type Runtime } from '../http';
import { pushSubscriptionInput } from './push';

const demoInput = z.object({ userId: z.uuid() });
@ApiTags('Authentication')
@Controller('auth')
export class AuthController {
  constructor(@Inject(RUNTIME) private readonly rt: Runtime) {}
  /** Without "remember me" the cookie ends with the browser; the session itself always expires on the server. */
  private set(res: Response, s: { token: string; expiresAt: Date; remember?: boolean }) { res.cookie(COOKIE, s.token, { httpOnly: true, sameSite: 'lax', secure: this.rt.deps.env.NODE_ENV === 'production', ...(s.remember === false ? {} : { expires: s.expiresAt }), path: '/' }); return { ok: true }; }
  private meta = (r: Req) => ({ ip: r.ip, userAgent: r.headers['user-agent'] });
  @Public() @Limit(60, 60) @Post('login') async login(@ZBody(loginInput) b: z.output<typeof loginInput>, @R() r: Req, @Res({ passthrough: true }) res: Response) { return this.set(res, await auth.login(this.rt.deps, b, this.meta(r))); }
  @Public() @Limit(5, 300) @Post('forgot-password') forgot(@ZBody(forgotPasswordInput) b: { email: string }) { return auth.forgotPassword(this.rt.deps, b.email); }
  @Public() @Limit(20, 300) @Get('reset-password/:token') async checkReset(@Param('token') t: string) { const r = await auth.checkReset(this.rt.deps, t); return { name: r.user.name, expiresAt: r.expiresAt }; }
  @Public() @Limit(10, 300) @Post('reset-password') reset(@ZBody(resetPasswordInput) b: z.output<typeof resetPasswordInput>) { return auth.resetPassword(this.rt.deps, b.token, b.password); }
  @Post('reset-links/:userId') issueReset(@C() c: Ctx, @Param('userId') id: string) { return auth.issueReset(c, id); }
  @Public() @Get('demo-accounts') demo() { return auth.demoAccounts(this.rt.deps); }
  @Public() @Limit(60, 60) @Post('demo-login') async demoLogin(@ZBody(demoInput) b: { userId: string }, @R() r: Req, @Res({ passthrough: true }) res: Response) { return this.set(res, await auth.demoLogin(this.rt.deps, b.userId, this.meta(r))); }
  @Get('me') async me(@C() c: Ctx, @R() r: Req) { return { ...(await auth.me(c)), csrfToken: r.csrf!, sessionId: r.sessionId! }; }
  @Post('logout') async logout(@C() c: Ctx, @R() r: Req, @Res({ passthrough: true }) res: Response) { await auth.revokeSession(c, r.sessionId!); res.clearCookie(COOKIE, { path: '/' }); return { ok: true }; }
  @Get('sessions') sessions(@C() c: Ctx) { return auth.listSessions(c); }
  @Delete('sessions/:id') revoke(@C() c: Ctx, @Param('id') id: string) { return auth.revokeSession(c, id); }
  @Post('password') async password(@C() c: Ctx, @ZBody(changePasswordInput) b: z.output<typeof changePasswordInput>, @R() r: Req) { await auth.changePassword(c, b, r.sessionId!); return { ok: true }; }
  @Patch('profile') async profile(@C() c: Ctx, @ZBody(profileInput) b: z.output<typeof profileInput>) { await auth.updateProfile(c, b); return { ok: true }; }
  @Post('mfa/start') mfa(@C() c: Ctx) { return auth.startMfa(c); }
  @Limit(10, 60) @Post('mfa/enable') async on(@C() c: Ctx, @ZBody(mfaCodeInput) b: { code: string }) { await auth.toggleMfa(c, b.code, true); return { ok: true }; }
  @Limit(10, 60) @Post('mfa/disable') async off(@C() c: Ctx, @ZBody(mfaCodeInput) b: { code: string }) { await auth.toggleMfa(c, b.code, false); return { ok: true }; }
  /** Older clients. New ones use /push/subscribe. */
  @Limit(30, 60) @Post('push') async push(@C() c: Ctx, @ZBody(pushSubscriptionInput) b: z.output<typeof pushSubscriptionInput>, @R() r: Req) { await pushApi.subscribe(c, { ...b, userAgent: r.headers['user-agent'] }); return { ok: true }; }
}
