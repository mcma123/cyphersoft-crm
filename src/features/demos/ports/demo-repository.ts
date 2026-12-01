import type { Demo } from "@/features/demos/domain/demo";

export type DemoListFilters = {
  organizationId?: string;
  contactId?: string;
  salespersonName?: string;
  status?: Demo["status"];
};

export type CreateDemoRecord = {
  organizationId: string;
  contactId: string | null;
  salespersonUserId: string | null;
  salespersonName: string;
  scheduledDate: string;
  scheduledTime: string;
  type: Demo["type"];
  productLabel: string;
  attendeeLabels: string[];
  status: Demo["status"];
  outcome: Demo["outcome"];
  notes: string | null;
  nextAction: string | null;
  followUpDate: string | null;
  createdAt: string;
  updatedAt: string;
  createdByUserId: string;
  updatedByUserId: string;
};

export type UpdateDemoRecord = Omit<CreateDemoRecord, "createdAt" | "createdByUserId">;

export interface DemoRepository {
  list(filters?: DemoListFilters): Promise<Demo[]>;
  getById(demoId: string): Promise<Demo | null>;
  listByOrganizationId(organizationId: string): Promise<Demo[]>;
  create(record: CreateDemoRecord): Promise<Demo>;
  update(demoId: string, record: UpdateDemoRecord): Promise<Demo | null>;
  delete(demoId: string): Promise<boolean>;
}
