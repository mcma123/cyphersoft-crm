# Cyphersoft CRM Clean Architecture Review

## 1. Architecture Goal

Refactor the CRM so feature pages stop depending directly on route-local data and UI-owned business rules. The goal is to establish stable feature boundaries that can later move from local mock state to real backend adapters without rewriting domain logic or page composition.

## 2. Domain Concepts

- Accounts: customer organizations in the sales pipeline.
- Products: catalog items sold by the business.
- Statuses:
  - Products: `Active`, `Draft`, `Archived`
- Business terms:
  - `openDeals`, `touchpoints`, `totalValueZar`, `stockPolicy`

## 3. Use Cases

- `listAccountsOverview`
- `createAccount`
- `importAccounts`
- `listProductsCatalog`
- `createProduct`

## 4. Events

- `account.created`
  - Published when a user creates an account from the UI.
  - Consumers: future audit log, notifications, assignment workflows.
  - Delivery: in-memory
  - Durable: not yet
- `account.imported`
  - Published after a successful account batch import.
  - Consumers: future import audit, dedupe jobs, enrichment jobs.
  - Delivery: in-memory
  - Durable: not yet

## 5. Jobs

- None implemented yet.
- Recommended next jobs:
  - `ImportAccountsJob`
  - `EnrichAccountJob`

## 6. Coupling Analysis

- Operational coupling:
  - Risk: routes owned data and logic directly, so any future API migration would force page rewrites.
  - Remedy: route files now delegate to feature use cases and infrastructure adapters.
- Developmental coupling:
  - Risk: changing mock data shape forced edits in route markup and page calculations.
  - Remedy: repositories now shield route components from storage shape.
- Semantic coupling:
  - Risk: terms like `Organization`, `Account`, and order/payment statuses were used inconsistently.
  - Remedy: feature domain models now define canonical names and status unions.
- Functional coupling:
  - Risk: summary math and creation logic lived in UI pages.
  - Remedy: calculations moved into application use cases.
- Incidental coupling:
  - Risk: raw UI fallback strings and formatted money values behaved like source-of-truth data.
  - Remedy: infrastructure normalizes raw seed data into typed entities, and UI formatting happens in adapters.

## 7. Responsibility Split

- UI:
  - Rendering, local interaction, dialog orchestration.
- Application:
  - Use case execution, orchestration, summary calculation, event publishing.
- Domain:
  - Entity shapes, command types, event meaning.
- Agents:
  - Not implemented. Should call use-case-safe tools only.
- Automations/workers:
  - Not implemented. Should consume durable jobs/events later.
- Infrastructure:
  - In-memory repositories, seed-data mapping, in-memory message bus.

## 8. Message Contracts

- Commands:
  - `CreateAccountCommand`
  - `CreateProductCommand`
- Events:
  - Shared `DomainEvent<TData>`
  - `account.created`
  - `account.imported`
- DTO/view contracts:
  - Accounts page row DTO
  - Product catalog DTO

## 9. Refactor Plan

1. Introduce shared core contracts for events and money formatting.
2. Move account and product rules into feature folders.
3. Convert route files into thin adapters.
4. Keep `src/lib/mock-data.ts` as seed infrastructure only.
5. Extract auth and remaining sales modules into the same pattern.
6. Add durable repositories and job records when a real backend is introduced.

## 10. Folder/File Structure

```txt
src/
  core/
    domain/
    ports/
    infrastructure/
    utils/
  features/
    accounts/
      domain/
      application/
      ports/
      infrastructure/
      ui/
    products/
      domain/
      application/
      ports/
      infrastructure/
      ui/
```

## 11. Testing Strategy

- Domain rules:
  - entity creation invariants and status unions
- Use cases:
  - account creation, import mapping, and product validation
- Permissions:
  - keep existing auth checks, then move to feature-safe permission services
- Event contracts:
  - payload shape for `account.created` and `account.imported`
- Job lifecycle:
  - add once jobs exist
- Adapters:
  - repository seed mapping and UI view-model mapping

## 12. Final Recommendation

Keep each major capability as a vertical slice with inward dependencies: UI depends on application, application depends on ports/domain, and infrastructure implements ports. This reduces coupling to route files and mock data, keeps the domain portable, and gives the project a clean path toward a real backend, durable jobs, and service extraction later.
