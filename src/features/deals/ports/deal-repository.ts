import type { Deal } from "@/features/deals/domain/deal";

export interface DealRepository {
  getById(id: string): Deal | null;
  list(): Deal[];
  save(deal: Deal): void;
  delete(id: string): void;
}
