-- New permission: delete enquiries permanently. Given to Super Admin in every organization; others can be granted it in Roles.
INSERT INTO "permissions" ("id", "key", "description", "created_at", "updated_at")
VALUES (gen_random_uuid(), 'leads.delete', 'Delete enquiries permanently', now(), now())
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "role_permissions" ("id", "role_id", "permission_id", "created_at")
SELECT gen_random_uuid(), r."id", p."id", now()
FROM "roles" r JOIN "permissions" p ON p."key" = 'leads.delete'
WHERE r."key" = 'SUPER_ADMIN'
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
