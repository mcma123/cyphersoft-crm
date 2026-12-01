export type Account = {
  id: string;
  name: string;
  contactName: string | null;
  dealsCount: number;
  openDeals: number;
  touchpoints: number;
  lastContactAt: string | null;
  totalValueZar: number;
  ownerName: string;
  industry: string | null;
  city: string | null;
  website: string | null;
  employeeBand: string | null;
  notes: string | null;
};

export type CreateAccountCommand = {
  name: string;
  industry?: string;
  website?: string;
  city?: string;
  employees?: string;
  owner?: string;
  notes?: string;
};
