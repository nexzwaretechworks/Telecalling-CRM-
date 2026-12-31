import 'reflect-metadata';
import { type DynamicModule, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AuthController } from './controllers/auth';
import { AlertsController, DataController, LeavesController } from './controllers/alerts';
import { PushController } from './controllers/push';
import { CalendarController, CallsController, DeskController, FollowUpsController, MeetingsController, RecordingsController } from './controllers/desk';
import { AttachmentsController, LeadsController } from './controllers/leads';
import { AdmissionsController, HomeController, NotesController, StudentsController } from './controllers/education';
import { AdminController, AiController, AnalyticsController, CampaignsController, MessagesController, NotificationsController, PeopleController, QualityController } from './controllers/operations';
import { HealthController, PublicController, WebhooksController } from './controllers/public';
import { CustomersController, DealsController, InvoicesController, QuotationsController, ServicesController, TasksController, TicketsController } from './controllers/sales';
import { AuthGuard, ErrorFilter, RUNTIME, type Runtime } from './http';
import { RealtimeGateway } from './realtime';

@Module({})
class AppModule {
  static with(rt: Runtime): DynamicModule {
    return {
      module: AppModule, providers: [{ provide: RUNTIME, useValue: rt }, { provide: APP_GUARD, useClass: AuthGuard }, { provide: APP_FILTER, useClass: ErrorFilter }, RealtimeGateway],
      controllers: [AuthController, PushController, AlertsController, LeavesController, DataController, LeadsController, AttachmentsController, HomeController, StudentsController, NotesController, AdmissionsController, DeskController, CallsController, RecordingsController, FollowUpsController, CalendarController, MeetingsController, DealsController, ServicesController, QuotationsController, CustomersController, TasksController, InvoicesController, TicketsController, AnalyticsController, CampaignsController, PeopleController, QualityController, MessagesController, NotificationsController, AiController, AdminController, PublicController, WebhooksController, HealthController],
    };
  }
}
export async function createApp(rt: Runtime, quiet = false) {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.with(rt), { logger: quiet ? ['error'] : ['error', 'warn'] });
  const { env } = rt.deps, own = [env.APP_URL];
  app.set('trust proxy', env.NODE_ENV === 'production' ? 1 : 'loopback');
  app.setGlobalPrefix('api/v1');
  app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: 'same-site' } }), cookieParser());
  // API answers hold one person's data: browsers and proxies must not keep them (shared office PCs, the back button after
  // signing out). Handlers that may be cached, such as the public logo, set their own Cache-Control afterwards.
  app.use((_req: unknown, res: { setHeader(k: string, v: string): void }, next: () => void) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  app.set('etag', false);
  // The website form may post from any origin, without cookies. Everything else accepts only our own app.
  app.enableCors((req: { url: string }, cb: (e: Error | null, o: object) => void) => cb(null, req.url.startsWith('/api/v1/public/') ? { origin: '*', methods: ['POST'], allowedHeaders: ['Content-Type', 'X-Site-Key'] } : { origin: own, credentials: true }));
  if (env.NODE_ENV !== 'production') SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, new DocumentBuilder().setTitle('Telecalling CRM API').setVersion('1.0').setDescription('Session cookie authentication. Send the X-CSRF-Token from GET /auth/me with every change.').addCookieAuth('nx_session').build()), { jsonDocumentUrl: 'api/openapi.json' });
  app.enableShutdownHooks();
  return app;
}
