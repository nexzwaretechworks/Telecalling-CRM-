/** The only place KPI ratios are defined. Dashboards, reports, exports and monitoring all call these. */
export const ratio = (part: number, whole: number): number => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);

export const KPI = {
  connectionRate: (connectedOutbound: number, outboundAttempts: number) => ratio(connectedOutbound, outboundAttempts),
  conversionRate: (converted: number, eligible: number) => ratio(converted, eligible),
  targetAchievement: (actual: number, target: number) => ratio(actual, target),
  averageTalkTime: (totalTalkSeconds: number, connected: number) => (connected > 0 ? Math.round(totalTalkSeconds / connected) : 0),
  followUpCompletion: (completedDue: number, applicableDue: number) => ratio(completedDue, applicableDue),
};

export const KPI_DEFINITIONS: Record<string, string> = {
  connectionRate: 'Connected outbound calls / total outbound attempts x 100',
  conversionRate: 'Converted leads / eligible leads x 100. Eligible excludes archived, merged, invalid-number and do-not-call leads.',
  targetAchievement: 'Actual achievement / assigned target x 100',
  averageTalkTime: 'Total connected talk time / connected calls',
  followUpCompletion: 'Completed follow-ups due in the period / follow-ups due in the period (cancelled excluded) x 100',
};
