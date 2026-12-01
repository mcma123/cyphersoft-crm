import type { DomainEvent } from "@/core/domain/domain-event";

export type EventHandler<TData> = (event: DomainEvent<TData>) => void;

export interface MessageBus {
  publish<TData>(event: DomainEvent<TData>): void;
  subscribe<TData>(eventType: string, handler: EventHandler<TData>): () => void;
}
