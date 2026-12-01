export type MetaIntelligenceConnection = {
  isAdmin: boolean;
  status:
    | "disconnected"
    | "connected"
    | "reauthorization_required"
    | "configuration_required"
    | "access_blocked";
  providerDisplayName: string | null;
  connectedAt: string | null;
  adAccountId: string | null;
  adAccountName: string | null;
  currencyCode: string | null;
  timeZone: string | null;
  ready: boolean;
  // Lead ad forms → bucket sync: allowed once Meta was (re)connected with leads_retrieval.
  leadFormsAllowed: boolean;
  leadFormSyncedAt: string | null;
  leadFormSyncError: string | null;
};

export type MetaMetricRow = {
  label: string;
  impressions: number;
  reach: number;
  spend: number;
  clicks: number;
  engagements: number;
  ctr: number;
  cpc: number;
  cpm: number;
  frequency: number;
};

export type MetaAdsReport = {
  generatedAt: string;
  stale: boolean;
  warning?: string;
  notice: string;
  kpis: Array<{
    label: string;
    value: number;
    format: "number" | "percent" | "currency";
    change: number | null;
  }>;
  series: MetaMetricRow[];
  recentAds: Array<Omit<MetaMetricRow, "label"> & {
    id: string;
    name: string;
    campaign: string;
    status: string;
    createdAt: string;
  }>;
  audience: MetaMetricRow[];
  placements: MetaMetricRow[];
  countries: MetaMetricRow[];
  regions: MetaMetricRow[];
};

export type MetaAdAccount = {
  id: string;
  name: string;
  businessName: string;
  currencyCode: string;
  timeZone: string;
  active: boolean;
};
