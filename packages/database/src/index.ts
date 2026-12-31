import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '@prisma/client';

export * from '@prisma/client';

/**
 * One pool per process. DATABASE_POOL_MAX sets its size (default 15). The API and the worker each have a pool, so keep
 * (API pool + worker pool) well under PostgreSQL max_connections (100 by default). See docs/06-PERFORMANCE-REPORT.md.
 */
export function createPrisma(url: string, max = Number(process.env.DATABASE_POOL_MAX) || 15) {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: url, max }) });
}

/** Models with no organization_id column. Everything else is tenant data. */
const GLOBAL_MODELS = new Set(['Organization', 'Permission', 'RolePermission']);

/**
 * Tenant isolation. Returns a client whose every query is limited to one organization: reads, updates and deletes get an
 * organization filter, and creates are stamped with the organization. Services only ever receive this client, so a
 * forgotten filter cannot leak another company's data.
 */
export function forOrganization(prisma: PrismaClient, organizationId: string) {
  return prisma.$extends({
    name: 'tenant-isolation',
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (GLOBAL_MODELS.has(model)) return query(args);
          const a = { ...(args as Record<string, unknown>) };
          const stamp = (d: unknown) => ({ ...(d as object), organizationId });
          if (operation === 'create') a.data = stamp(a.data);
          else if (operation === 'createMany' || operation === 'createManyAndReturn') a.data = Array.isArray(a.data) ? a.data.map(stamp) : stamp(a.data);
          else {
            a.where = { ...(a.where as object | undefined), organizationId };
            if (operation === 'upsert') a.create = stamp(a.create);
          }
          return query(a as typeof args);
        },
      },
    },
  });
}

export type Db = ReturnType<typeof forOrganization>;
export type Tx = Omit<Db, '$transaction' | '$extends' | '$connect' | '$disconnect' | '$on' | '$use'>;
export const isUniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';
