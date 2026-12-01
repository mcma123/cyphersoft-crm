export type ActivityUserStatus = "active" | "invited" | "disabled";

export type ActivityUser = {
  id: string;
  fullName: string;
  username: string;
  initials: string;
  profileKey: string;
  profileLabel: string;
  status: ActivityUserStatus;
};

export type ActivityDailyLog = {
  id: string;
  userId: string;
  activityDate: string;
  callsMade: number;
  demosBooked: number;
  demosGiven: number;
  notes: string;
  createdAt: string;
  updatedAt: string;
};

export type ActivityDashboardDay = {
  activityDate: string;
  dayLabel: string;
  dateLabel: string;
  callsMade: number;
  demosBooked: number;
  demosGiven: number;
  notes: string;
  hasLog: boolean;
  updatedAt: string | null;
};

export type ActivityDashboard = {
  viewer: ActivityUser;
  subject: ActivityUser;
  canViewAllUsers: boolean;
  range: {
    dateFrom: string;
    dateTo: string;
    timeZone: string;
    today: string;
  };
  totals: {
    callsMade: number;
    demosBooked: number;
    demosGiven: number;
  };
  recordTotals: {
    quotesCreated: number;
    // Quotes this user created, counted on the day of their latest approval.
    quotesApproved: number;
    dealsCreated: number;
    // Bulk = Emails > Send / "Email selected" and Forecast campaigns; emailsSent = one-to-one.
    bulkEmailsSent: number;
    emailsSent: number;
    // WhatsApp > Send messages accepted by WhatsApp, per recipient; whatsAppSent = Responses replies/templates.
    bulkWhatsAppSent: number;
    whatsAppSent: number;
    // Completed demos by lead source: System (Meta, Google ads, Website, Email outreach) vs Rep (Cold call, Drop-off, referrals, Expo/Event).
    systemSourcedDemos: number;
    repSourcedDemos: number;
    // Calendar meetings (not demo meetings) the user created in range, excluding cancelled ones.
    meetingsBooked: number;
    // Calendar meetings the user owns that were logged afterwards or whose time has passed.
    meetingsCompleted: number;
  };
  days: ActivityDashboardDay[];
};

export type TeamActivityReportRow = ActivityUser & {
  callsMade: number;
  demosBooked: number;
  demosGiven: number;
  quotesCreated: number;
  quotesApproved: number;
  dealsCreated: number;
  bulkEmailsSent: number;
  emailsSent: number;
  bulkWhatsAppSent: number;
  whatsAppSent: number;
  systemSourcedDemos: number;
  repSourcedDemos: number;
  meetingsBooked: number;
  meetingsCompleted: number;
};

export type TeamActivityReport = {
  range: { dateFrom: string; dateTo: string; timeZone: string };
  rows: TeamActivityReportRow[];
};

export const ACTIVITY_REPORT_METRICS = [
  "calls_made",
  "demos_booked",
  "demos_given",
  "quotes_created",
  "quotes_approved",
  "deals_created",
  "bulk_emails_sent",
  "emails_sent",
  "bulk_whatsapp_sent",
  "whatsapp_sent",
  "system_sourced_demos",
  "rep_sourced_demos",
  "meetings_booked",
  "meetings_completed",
] as const;

export type ActivityReportMetric = (typeof ACTIVITY_REPORT_METRICS)[number];

export type ActivityReportRow = {
  id: string;
  recordType: "lead" | "organization" | "deal" | "contact" | "manual" | "quote" | "email" | "whatsapp" | "meeting";
  activityDate: string;
  occurredAt: string;
  primaryLabel: string;
  secondaryLabel: string;
  /** Set on rows for an existing lead; the report opens its notes. */
  leadId?: string;
  count: number;
  detail?: string;
  status?: string;
  stage?: string;
  valueZar?: number;
};

export type ActivityMetricReport = {
  metric: ActivityReportMetric;
  subject: ActivityUser;
  range: { dateFrom: string; dateTo: string; timeZone: string };
  summary: {
    recordedTotal: number;
    identifiedTotal: number;
    unspecifiedTotal: number;
    identifiedOverage: number;
    totalValueZar: number | null;
    breakdown: Array<{ name: string; value: number }>;
  };
  page: {
    rows: ActivityReportRow[];
    continueCursor: string | null;
    isDone: boolean;
  };
};

export type ActivityUserDirectory = {
  totalUsers: number;
  statusCounts: Record<ActivityUserStatus, number>;
  users: ActivityUser[];
};

export type ActivityLogFormValues = {
  activityDate: string;
  callsMade: number;
  demosBooked: number;
  demosGiven: number;
  notes: string;
};
