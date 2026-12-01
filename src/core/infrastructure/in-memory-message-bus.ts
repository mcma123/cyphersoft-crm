import type { DomainEvent } from "@/core/domain/domain-event";
import type { EventHandler, MessageBus } from "@/core/ports/message-bus";

export class InMemoryMessageBus implements MessageBus {
  private handlers = new Map<string, Set<EventHandler<unknown>>>();

  publish<TData>(event: DomainEvent<TData>) {
    const handlers = this.handlers.get(event.eventType);
    if (!handlers) {
      return;
    }

    for (const handler of handlers) {
      handler(event);
    }
  }

  subscribe<TData>(eventType: string, handler: EventHandler<TData>) {
    const handlers = this.handlers.get(eventType) ?? new Set<EventHandler<unknown>>();
    handlers.add(handler as EventHandler<unknown>);
    this.handlers.set(eventType, handlers);

    return () => {
      const current = this.handlers.get(eventType);
      current?.delete(handler as EventHandler<unknown>);

      if (current && current.size === 0) {
        this.handlers.delete(eventType);
      }
    };
  }
}
