export type IntelligenceReportKey =
  | "analytics"
  | "insights"
  | "brand"
  | "search_terms"
  | "when_where";

export type IntelligenceKpi = {
  label: string;
  value: number;
  format: "number" | "percent" | "currency";
  change?: number | null;
};

export type IntelligenceTable = {
  title: string;
  columns: string[];
  rows: Array<Array<string | number>>;
};

export type IntelligenceReport = {
  title: string;
  notice?: string;
  warning?: string;
  generatedAt: string;
  stale: boolean;
  kpis: IntelligenceKpi[];
  series?: Array<Record<string, string | number>>;
  tables: IntelligenceTable[];
  insights?: Array<{
    title: string;
    description: string;
    tone: "positive" | "warning";
    source: string;
  }>;
};
export type IntelligenceConnection = {
  isAdmin: boolean;
  status: "disconnected" | "connected" | "reauthorization_required" | "configuration_required";
  providerEmail: string | null;
  connectedAt: string | null;
  gaPropertyId: string | null;
  gaPropertyName: string | null;
  adsCustomerId: string | null;
  adsCustomerName: string | null;
  adsCurrencyCode: string | null;
  adsTimeZone: string | null;
  brandTerms: string[];
  // Google Ads lead-form → bucket Leads sync (every 10 minutes).
  leadFormSyncedAt: string | null;
  leadFormSyncError: string | null;
  hasGa4: boolean;
  hasGoogleAds: boolean;
  ready: boolean;
};

export type GoogleSourceDiscovery = {
  properties: Array<{ id: string; name: string }>;
  customers: Array<{
    id: string;
    name: string;
    currencyCode?: string;
    timeZone?: string;
  }>;
  analyticsAccountCount: number;
};
