export type DomainActor = {
  type: "user" | "system";
  id: string;
};

export type DomainEvent<TData> = {
  eventId: string;
  eventType: string;
  version: number;
  aggregateId: string;
  aggregateType: string;
  occurredAt: string;
  actor: DomainActor;
  data: TData;
  metadata?: {
    correlationId?: string;
    causationId?: string;
  };
};
