export const PERMISSIONS = {
  'scope.all': 'See records across the organization',
  'scope.team': 'See records of led teams',
  'leads.view': 'View enquiries', 'leads.create': 'Add enquiries', 'leads.edit': 'Edit enquiries', 'leads.assign': 'Assign and reassign enquiries',
  'leads.claim': 'Claim enquiries from the unassigned queue', 'leads.import': 'Import enquiries', 'leads.export': 'Export enquiries',
  'leads.archive': 'Archive enquiries', 'leads.delete': 'Delete enquiries permanently', 'leads.merge': 'Merge duplicate enquiries', 'leads.view_phone': 'See full phone numbers',
  'calls.make': 'Use the Call Desk', 'calls.view': 'View call history', 'recordings.listen': 'Play call recordings',
  'followups.manage': 'Create and complete follow-ups', 'followups.reassign': 'Reassign follow-ups',
  'deals.view': 'View the conversions', 'deals.manage': 'Move and edit conversions', 'meetings.manage': 'Schedule meetings',
  'quotations.view': 'View quotations', 'quotations.manage': 'Create and send quotations', 'quotations.approve': 'Approve quotations',
  'payments.view': 'View invoices and payments', 'payments.manage': 'Issue invoices and confirm payments',
  'customers.view': 'View customers', 'customers.manage': 'Edit customers',
  'tickets.view': 'View support tickets', 'tickets.manage': 'Manage support tickets',
  'campaigns.view': 'View campaigns', 'campaigns.manage': 'Create and control campaigns',
  'employees.view': 'View employees and teams', 'employees.manage': 'Add and edit employees', 'teams.manage': 'Manage teams', 'targets.manage': 'Set targets',
  'attendance.self': 'Clock in and out', 'attendance.view': 'View attendance of others', 'monitoring.view': 'Open live monitoring',
  'quality.view': 'View quality reviews', 'quality.review': 'Evaluate calls', 'quality.configure': 'Edit the scorecard',
  'messages.view': 'View communication history', 'messages.send': 'Send messages to customers', 'templates.manage': 'Edit message templates',
  'reports.view': 'View reports', 'reports.export': 'Export reports', 'ai.use': 'Use the AI assistant',
  'settings.manage': 'Change organization settings', 'integrations.manage': 'Configure integrations', 'roles.manage': 'Edit roles and permissions',
  'audit.view': 'View audit logs', 'privacy.manage': 'Handle consent, suppression and erasure requests',
} as const;
export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

export const ROLE_KEYS = ['SUPER_ADMIN', 'MANAGEMENT', 'TEAM_LEADER', 'TELECALLER', 'SALES_EXECUTIVE', 'QUALITY_ANALYST', 'CUSTOMER_SUPPORT'] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

export const ROLES: Record<RoleKey, { name: string; permissions: Permission[] }> = {
  SUPER_ADMIN: { name: 'Super Admin', permissions: ALL_PERMISSIONS },
  MANAGEMENT: {
    name: 'Management',
    permissions: ['scope.all', 'leads.view', 'leads.create', 'leads.edit', 'leads.assign', 'leads.import', 'leads.export', 'leads.archive', 'leads.merge', 'leads.view_phone', 'calls.view', 'recordings.listen',
      'followups.manage', 'followups.reassign', 'deals.view', 'deals.manage', 'meetings.manage', 'quotations.view', 'quotations.manage', 'quotations.approve', 'payments.view', 'payments.manage',
      'customers.view', 'customers.manage', 'tickets.view', 'campaigns.view', 'campaigns.manage', 'employees.view', 'targets.manage', 'attendance.self', 'attendance.view', 'monitoring.view',
      'quality.view', 'messages.view', 'messages.send', 'templates.manage', 'reports.view', 'reports.export', 'ai.use'],
  },
  TEAM_LEADER: {
    name: 'Team Leader',
    permissions: ['scope.team', 'leads.view', 'leads.create', 'leads.edit', 'leads.assign', 'leads.claim', 'leads.import', 'leads.export', 'leads.archive', 'leads.merge', 'leads.view_phone', 'calls.make', 'calls.view',
      'recordings.listen', 'followups.manage', 'followups.reassign', 'deals.view', 'meetings.manage', 'customers.view', 'campaigns.view', 'campaigns.manage', 'employees.view', 'targets.manage', 'attendance.self',
      'attendance.view', 'monitoring.view', 'quality.view', 'messages.view', 'messages.send', 'reports.view', 'reports.export', 'ai.use'],
  },
  TELECALLER: {
    name: 'Telecaller',
    permissions: ['leads.view', 'leads.create', 'leads.edit', 'leads.claim', 'calls.make', 'calls.view', 'followups.manage', 'deals.view', 'campaigns.view', 'attendance.self', 'quality.view', 'messages.view', 'messages.send', 'reports.view', 'ai.use'],
  },
  SALES_EXECUTIVE: {
    name: 'Sales Executive',
    permissions: ['leads.view', 'leads.create', 'leads.edit', 'leads.view_phone', 'calls.make', 'calls.view', 'followups.manage', 'deals.view', 'deals.manage', 'meetings.manage', 'quotations.view', 'quotations.manage',
      'payments.view', 'customers.view', 'attendance.self', 'quality.view', 'messages.view', 'messages.send', 'reports.view', 'ai.use'],
  },
  QUALITY_ANALYST: {
    name: 'Quality Analyst',
    permissions: ['scope.all', 'calls.view', 'recordings.listen', 'employees.view', 'quality.view', 'quality.review', 'attendance.self', 'reports.view'],
  },
  CUSTOMER_SUPPORT: {
    name: 'Customer Support',
    permissions: ['leads.view', 'leads.view_phone', 'calls.make', 'calls.view', 'followups.manage', 'customers.view', 'customers.manage', 'tickets.view', 'tickets.manage', 'attendance.self', 'messages.view', 'messages.send', 'reports.view', 'ai.use'],
  },
};
