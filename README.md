# Ticket Booking API

A NestJS-based ticket booking system using PostgreSQL and TypeORM. PostgreSQL is the source of truth for inventory, reservations, bookings, and payment state.

This project focuses on transactional correctness first, followed by progressive production scalability.

---

# 1. Technology Stack

| Technology | Purpose |
|---|---|
| NestJS | Backend framework |
| TypeScript | Programming language |
| PostgreSQL | Primary transactional database |
| TypeORM | Database ORM |
| Redis | Planned caching and queue infrastructure |
| BullMQ | Planned background job processing |
| Docker Compose | Local development infrastructure |
| React | Frontend |

**Current implementation:** Redis and BullMQ are not integrated yet. They are part of the future scalability roadmap.

---

# 2. Current Implemented Features

- Event and ticket-tier read endpoints.
- Booking creation with request validation.
- Idempotency-Key support for safe client retries.
- PostgreSQL transactions.
- Pessimistic row-level locking.
- Conditional inventory updates to prevent overselling.
- Ten-minute inventory reservation during payment processing.
- Persisted payment attempts.
- Payment simulator.
- Scheduled payment recovery and retry handling.
- Booking expiration and inventory release.
- Health and readiness endpoints.
- Request validation.
- CORS and Helmet.
- In-process request throttling.

### Current Payment Architecture

Payment processing currently runs synchronously within the booking request after the inventory reservation transaction commits.

The application does not currently use BullMQ or Redis for payment processing.

---

# 3. Project Architecture

## Current Architecture

```mermaid
flowchart TD
    CLIENT[React Client]
    API[NestJS API]
    PG[(PostgreSQL)]
    PAYMENT[Payment Simulator]
    RECOVERY[Scheduled Recovery]

    CLIENT --> API
    API --> PG
    API --> PAYMENT
    PAYMENT --> API
    API --> PG
    RECOVERY --> PG
```

PostgreSQL handles transactional operations, while the payment simulator represents external payment processing.

## Future Architecture

```mermaid
flowchart TD
    CLIENT[Clients]
    EDGE[CDN / WAF / Admission Control]
    LB[Load Balancer]

    API1[NestJS API 1]
    API2[NestJS API 2]
    API3[NestJS API 3]

    CACHE[(Redis Cache)]
    PG[(PostgreSQL Primary)]

    OUTBOX[Transactional Outbox]
    DISPATCHER[Outbox Dispatcher]
    QUEUE[(BullMQ Queue)]

    WORKER1[Payment Workers]
    WORKER2[Notification Workers]

    REPLICA[(Read Replicas)]
    OBS[Monitoring and Logging]

    CLIENT --> EDGE
    EDGE --> LB

    LB --> API1
    LB --> API2
    LB --> API3

    API1 --> CACHE
    API2 --> CACHE
    API3 --> CACHE

    API1 --> PG
    API2 --> PG
    API3 --> PG

    API1 --> OUTBOX
    OUTBOX --> DISPATCHER
    DISPATCHER --> QUEUE

    QUEUE --> WORKER1
    QUEUE --> WORKER2

    WORKER1 --> PG
    WORKER1 --> PAY[Payment Provider]
    WORKER2 --> PG

    PG --> REPLICA

    API1 --> OBS
    WORKER1 --> OBS
```

The future architecture is a target, not functionality already delivered.

---

# 4. Local Development Setup

## Prerequisites

- Docker Desktop with Docker Compose.
- Node.js and npm (if running the API outside Docker).

## Step 1: Configure Environment

From the project directory, create the environment file:

```powershell
Copy-Item .env.example .env
```

The example configuration is intended for Docker Compose.

The API container connects to PostgreSQL using:

```env
DB_HOST=postgres
```

Change example credentials before using a shared or deployed environment.

Never commit `.env` to source control.

## Step 2: Start Docker Services

```powershell
docker compose up --build -d
```

## Step 3: Run Database Migrations

```powershell
docker compose exec api npm run migration:run
```

### Generate a Migration

After changing entities or database schema:

```powershell
docker compose exec api npm run migration:generate -- src/database/migrations/AddTicketRefund
```

Apply the migration:

```powershell
docker compose exec api npm run migration:run
```

### Revert the Last Migration

```powershell
docker compose exec api npm run migration:revert
```

Always review generated migrations before applying them.

## Step 4: Seed Sample Data

Seed files are stored in:

```text
src/database/seeds/
```

Run:

```powershell
docker compose exec api npm run seed
```

The command executes SQL seed files in filename order within a transaction.

Sample data is available in:

```text
src/database/seeds/seed.sql
```

## Step 5: Verify Application Health

Readiness endpoint:

```text
http://localhost:8000/api/v1/health/ready
```

Expected healthy response includes:

```json
{
  "status": "ok",
  "database": "connected"
}
```

Liveness endpoint:

```text
http://localhost:8000/api/v1/health/live
```

## Useful Docker Commands

View API logs:

```powershell
docker compose logs -f api
```

Stop services:

```powershell
docker compose down
```

The named PostgreSQL volume preserves local database data between restarts.

To remove the database volume as well:

```powershell
docker compose down -v
```

**Warning:** This deletes the local database volume.

---

# 5. Running API Outside Docker

Start PostgreSQL:

```powershell
docker compose up -d postgres
```

Configure the host-run API:

```env
DB_HOST=localhost
```

Install dependencies:

```powershell
npm install
```

Run migrations:

```powershell
npm run migration:run
```

Seed the database:

```powershell
npm run seed
```

Start development server:

```powershell
npm run start:dev
```

The API listens on the configured `PORT`, defaulting to `8000`.

`FRONTEND_ORIGIN` is required and must be a valid URL. Update it if the frontend uses a different origin.

---

# 6. API Overview

All API routes use the following prefix:

```text
/api/v1
```

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/events` | List active events |
| GET | `/events/:eventId` | Get event details |
| GET | `/events/:eventId/ticket-tiers` | List ticket tiers and availability |
| POST | `/bookings` | Reserve inventory and attempt booking |
| GET | `/health/live` | Process liveness |
| GET | `/health/ready` | Database readiness |

## Booking API

Endpoint:

```http
POST /api/v1/bookings
```

Required header:

```http
Idempotency-Key: a-unique-client-generated-key
Content-Type: application/json
```

Request body:

```json
{
  "items": [
    {
      "ticketTierId": "22222222-2222-4222-8222-222222222223",
      "quantity": 2
    }
  ]
}
```

### Request Validation

- An `Idempotency-Key` header is mandatory.
- A booking can contain one to three ticket-tier items.
- Each `ticketTierId` must be a valid UUID.
- Quantity must be between 1 and 10.

### Idempotency Rules

- Use a new idempotency key for a new booking attempt.
- Reuse the same key when retrying the same request.
- Reusing a key with a different request must be rejected.

This protects against duplicate booking creation when clients retry requests due to network failures.

---

# 7. Booking Flow

The current booking flow is implemented using PostgreSQL transactions and payment processing outside the reservation transaction.

```mermaid
sequenceDiagram
    actor Buyer
    participant API as NestJS API
    participant DB as PostgreSQL
    participant Pay as Payment Simulator

    Buyer->>API: Submit booking + Idempotency Key

    API->>API: Validate and normalize request

    API->>DB: Begin transaction
    API->>DB: Claim idempotency key
    API->>DB: Lock ticket tiers
    API->>DB: Check availability
    API->>DB: Reserve inventory
    API->>DB: Save booking and payment attempt

    API->>DB: Commit reservation (10-minute expiry)

    API->>Pay: Process payment outside transaction
    Pay-->>API: Payment result

    API->>DB: Update booking and payment state

    API-->>Buyer: Return booking result
```

## Important Design Decisions

### 1. PostgreSQL Transactions

Booking creation and inventory reservation happen inside a database transaction.

### 2. Pessimistic Locking

Ticket-tier rows are locked to prevent concurrent requests from overselling inventory.

### 3. Idempotency

The idempotency record ensures that retries do not create duplicate booking operations.

### 4. Payment Outside the Transaction

Payment processing happens after the inventory reservation transaction commits.

This avoids holding database locks while waiting for an external payment operation.

### 5. Inventory Expiration

Inventory is reserved for ten minutes while payment is being processed.

If payment fails or the reservation expires, the booking service releases the reserved inventory according to its state-transition logic.

### 6. Payment Recovery

Payment attempts are persisted in PostgreSQL.

Scheduled recovery logic handles uncertain or incomplete payment attempts.

---

# 8. Tests and Build

Run the following commands from the server project root.

### Build

```powershell
npm run build
```

### Unit Tests

```powershell
npm test
```

### End-to-End Tests

```powershell
npm run test:e2e
```

### Lint

```powershell
npm run lint
```

---

# 9. Production Scalability Roadmap

## Important

The current implementation is a transactional foundation, not a demonstrated millions-of-concurrent-users deployment.

Scalability must be established through production-like load testing and measurements.

We will progressively introduce additional infrastructure only when the application requires it.

## Stage 1 – Transactional Foundation

**Priority: Critical**

Establish correctness before scaling.

### Implementation

- PostgreSQL transactions.
- Pessimistic locking.
- Conditional inventory updates.
- Idempotency keys.
- Payment lease management.
- Lease-token fencing.
- Payment recovery.
- Booking expiration.
- Inventory consistency.
- Database indexes.

### Expected Outcome

- Prevent ticket overselling.
- Prevent duplicate booking creation.
- Protect payment operations against duplicate execution.
- Maintain consistent inventory.
- Recover safely from payment failures.

## Stage 2 – Horizontal API Scaling

### Problem

A single NestJS instance has limited CPU, memory, and request-processing capacity.

### Solution

Run multiple NestJS instances behind a load balancer.

```mermaid
flowchart TD
    CLIENT[Clients] --> LB[Load Balancer]

    LB --> API1[NestJS Instance 1]
    LB --> API2[NestJS Instance 2]
    LB --> API3[NestJS Instance 3]

    API1 --> PG[(PostgreSQL)]
    API2 --> PG
    API3 --> PG
```

### Implementation

- Multiple NestJS instances.
- Load balancer.
- Graceful shutdown.
- Health checks.
- Request timeouts.
- Shared rate limiting.
- Database connection pool budgeting.
- Stateless application design.

### Expected Outcome

Handle more incoming requests by distributing traffic across API instances.

## Stage 3 – Redis Caching

### Problem

Frequently requested event information creates unnecessary PostgreSQL reads.

### Solution

Use Redis to cache frequently accessed read-heavy information.

```mermaid
flowchart TD
    CLIENT[Client] --> API[NestJS API]

    API --> CACHE{Redis Cache}

    CACHE -->|Cache Hit| RESPONSE[Return Cached Data]
    CACHE -->|Cache Miss| DB[(PostgreSQL)]

    DB --> UPDATE[Update Redis Cache]
    UPDATE --> RESPONSE
```

### What Should Be Cached?

- Event details.
- Event descriptions.
- Ticket category metadata.
- Public event information.

### What Should Not Be Trusted From Cache?

- Actual ticket availability.
- Final inventory allocation.
- Payment status.
- Booking ownership.

### Implementation

- Cache-aside pattern.
- Bounded TTL.
- Cache invalidation.
- Cache stampede protection.
- Redis failure handling.

### Expected Outcome

Reduce unnecessary database reads and improve response times.

## Stage 4 – BullMQ and Transactional Outbox

### Problem

Slow background operations can increase HTTP response times.

Additionally, a database commit can succeed while publishing a background job to Redis fails.

### Solution

Introduce a transactional outbox and BullMQ.

```mermaid
flowchart TD
    API[NestJS API] --> TX[PostgreSQL Transaction]

    TX --> BOOKING[Create Booking]
    TX --> OUTBOX[Insert Outbox Event]

    OUTBOX --> DISPATCHER[Outbox Dispatcher]
    DISPATCHER --> QUEUE[(BullMQ)]

    QUEUE --> PAYMENT[Payment Worker]
    QUEUE --> EMAIL[Email Worker]

    PAYMENT --> PG[(PostgreSQL)]
    EMAIL --> PG
```

### Transactional Outbox

The booking and outbox event must be committed in the same PostgreSQL transaction.

This prevents losing an event when the database commit succeeds but Redis publishing fails.

### BullMQ Responsibilities

- Payment reconciliation.
- Email notifications.
- Booking notifications.
- Scheduled reminders.
- Other asynchronous operations.

### Implementation

- Outbox database table.
- Outbox dispatcher.
- BullMQ queues.
- Dedicated workers.
- Retry policies.
- Exponential backoff.
- Idempotent job handlers.
- Failed-job monitoring.

### Important Considerations

- Jobs may execute more than once.
- Workers must be idempotent.
- Queue retries must not create duplicate payments.
- Failed jobs need monitoring and recovery procedures.
- Customer-facing booking and reservation states must remain explicit while background work is pending.

### Expected Outcome

Improve reliability and separate background processing from customer-facing requests.

## Stage 5 – Handling Massive Traffic

### Problem

During a popular event sale, thousands of customers may attempt to purchase tickets simultaneously.

Adding API instances does not automatically increase PostgreSQL inventory write capacity.

### Solution

Introduce admission control and a virtual waiting room.

```mermaid
flowchart TD
    CLIENT[Customers] --> EDGE[CDN / WAF]

    EDGE --> WAIT[Virtual Waiting Room]

    WAIT --> CONTROL[Admission Control]

    CONTROL --> API[NestJS API]

    API --> PG[(PostgreSQL)]
```

### Implementation

- Virtual waiting room.
- Per-event admission control.
- Checkout concurrency limits.
- Request throttling.
- Backpressure.
- Queue backlog limits.
- Database connection limits.

### Expected Outcome

Protect PostgreSQL from sudden traffic spikes while maintaining controlled checkout throughput.

## Stage 6 – Read Replicas and Database Optimization

### Problem

Read-heavy traffic can consume resources needed for inventory-changing transactions.

### Solution

Introduce PostgreSQL read replicas where appropriate.

```mermaid
flowchart TD
    API[NestJS API]

    API --> PRIMARY[(PostgreSQL Primary)]
    API --> REPLICA1[(Read Replica 1)]
    API --> REPLICA2[(Read Replica 2)]

    PRIMARY --> REPLICA1
    PRIMARY --> REPLICA2
```

### Primary Database

Handle:

- Booking creation.
- Inventory updates.
- Payment state transitions.
- Transactional operations.

### Read Replicas

Handle suitable:

- Event browsing.
- Historical reports.
- Analytics queries.
- Other read-heavy operations.

### Important Considerations

- Replication lag.
- Read-after-write consistency.
- Connection pool management.
- Query performance.
- Index optimization.

Do not route queries requiring immediate consistency to a potentially lagging replica.

### Expected Outcome

Reduce read pressure on the primary database.

## Stage 7 – Advanced Database Scaling

Only introduce advanced database architecture when monitoring and load testing demonstrate that a single PostgreSQL primary is insufficient.

### Possible Solutions

- Table partitioning.
- Event-based partitioning.
- Database sharding.
- Workload isolation.
- Specialized read models.

### Important Considerations

Sharding inventory introduces significant complexity.

Before implementing it, define:

- Ticket ownership.
- Cross-event booking behavior.
- Transaction boundaries.
- Inventory consistency.
- Idempotency across shards.
- Migration and recovery strategy.

### Expected Outcome

Scale database workloads beyond the practical limits of a single primary.

---

# 10. Production Monitoring

A scalable system must be observable.

| Area | Important Metrics |
|---|---|
| API | Requests per second, latency, error rate |
| PostgreSQL | Connections, locks, slow queries, CPU |
| Redis | Cache hit ratio, memory, latency |
| BullMQ | Queue lag, failed jobs, retry count |
| Booking | Booking success and failure rate |
| Inventory | Reservation conflicts and overselling |
| Payment | Authorization latency, failures, unknown payments |
| Infrastructure | CPU, memory, network utilization |

### Recommended Observability Stack

- OpenTelemetry.
- Prometheus.
- Grafana.
- Structured application logs.
- Distributed tracing.
- Error tracking and alerting.

---

# 11. Recommended Implementation Order

| Stage | Technology / Concept | Priority |
|---|---|---|
| 1 | PostgreSQL transactions and locking | Critical |
| 2 | Horizontal NestJS scaling | High |
| 3 | Redis caching | High |
| 4 | Transactional outbox and BullMQ | High |
| 5 | Admission control and waiting room | High for major sales |
| 6 | PostgreSQL read replicas | Based on workload |
| 7 | Partitioning and sharding | Only when justified |

---

# 12. Production Engineering Principles

1. PostgreSQL remains the source of truth for inventory.
2. Redis improves read performance; it does not replace transactional guarantees.
3. Multiple API instances require distributed coordination.
4. Background jobs must be idempotent.
5. The transactional outbox prevents lost events between PostgreSQL and Redis.
6. Payment providers must support or be protected by appropriate idempotency mechanisms.
7. Database connections must be budgeted across all API and worker instances.
8. Admission control protects the database during traffic spikes.
9. Read replicas can introduce replication lag.
10. Scalability claims must be supported by load testing and production measurements.

---

# 13. Learning and Implementation Strategy

We will approach this roadmap progressively.

For each stage, we will cover:

1. The problem being solved.
2. The underlying technical concept.
3. Why the architecture requires it.
4. Production-level implementation in NestJS.
5. PostgreSQL and Redis integration where applicable.
6. Security and concurrency considerations.
7. Failure scenarios and recovery.
8. Testing and performance validation.
9. Architectural trade-offs.

We will not move to the next stage until the current stage is understood and its implementation is validated.

---

# 14. Final Architecture Goal

The long-term target is a horizontally scalable NestJS application with:

- Multiple API instances.
- PostgreSQL transactional consistency.
- Redis caching and distributed coordination.
- BullMQ background workers.
- Transactional outbox.
- Controlled checkout admission.
- PostgreSQL read replicas.
- Monitoring and automated recovery.
