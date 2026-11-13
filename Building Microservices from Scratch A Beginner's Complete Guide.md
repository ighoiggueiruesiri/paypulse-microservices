# Building Microservices from Scratch: A Beginner's Complete Guide

Nov 13, 2026 · @reff

This guide teaches you how to build a real microservices system from zero. No assumptions — every concept is explained before you use it. By the end, you will have built four independent services that talk to each other through an API Gateway and Apache Kafka. You will also learn the habits that keep money safe (idempotency, atomic updates, retries), how to watch Kafka live, and how to fix the most common problems. Stuck at any point? Part 15 is the troubleshooting playbook, and Part 16 lists what was tested and what to verify yourself.

## Part 1: What Are Microservices?

Imagine you are building an application — say, a digital wallet where people can add money, send money to each other, and get notifications. The simplest way to build this is to put everything into one big application. Your user registration code, your payment code, your wallet code, and your notification code all live together in one folder, share one database, and run as one program. This is called a **monolith**.

A monolith works fine when your application is small. But as it grows, problems appear:

- **One bug can crash everything.** If your notification code has a memory leak, your entire application goes down — including payments and user login.
- **You cannot scale parts independently.** If your payment processing needs more computing power, you have to scale the entire application, not just the payment part.
- **Deployments are scary.** Every time you change one small feature, you redeploy the entire application. A tiny mistake in the notification code can break the payment flow.
- **Teams step on each other.** If five developers all work on the same codebase, they constantly create merge conflicts and accidentally break each other's code.

**Microservices** solve these problems by splitting your application into small, independent programs. Each program (called a "service") does one thing well, has its own database, and runs as its own separate process. The services talk to each other over the network — usually through HTTP requests or message queues.

Here is what that looks like for our project:

- **Authentication Service** — handles user registration, login, and password management. It has its own database that stores user information.
- **Payment Collection Service** — handles collecting money from customers through payment gateways like Paystack. It has its own database that stores payment transaction records.
- **Wallet Service** — holds user balances, records every transaction in an immutable ledger, and handles transfers between users and withdrawals. It has its own database.
- **Notification Service** — sends emails and SMS messages. It listens for events from the other services and notifies users when things happen (payment received, money transferred, etc.). It has its own database for contact information.

Each of these services runs on its own port (like its own address on the computer), can be started and stopped independently, and can be deployed without touching the others.

### How Do Microservices Talk to Each Other?

Since each service is a separate program, they need a way to communicate. There are two main ways:

1. **Synchronous communication (HTTP requests)** — Service A sends an HTTP request to Service B and waits for a response. This is like making a phone call — you ask a question and wait for the answer. Use this when you need an immediate response. Example: when the Payment Service needs to debit a wallet, it calls the Wallet Service directly because it needs to know right now whether the wallet has enough money.
2. **Asynchronous communication (message queues like Kafka)** — Service A publishes a message to a shared message queue, and Service B picks it up whenever it is ready. This is like sending a letter — you drop it in the mailbox and continue with your day. Use this when you do not need an immediate response. Example: when a payment succeeds, the Payment Service publishes a "payment succeeded" event. The Wallet Service picks it up and credits the user's balance. The Notification Service also picks it up and sends the user a confirmation email.

The rule of thumb: **Use HTTP when you need an answer right now. Use Kafka when you just need to tell other services that something happened.**

## Part 2: What Is an API Gateway?

You now have four services, each running on its own port. Your Authentication Service runs on port 4001, your Payment Service on port 4002, your Wallet Service on port 4003, and your Notification Service on port 4004. If a user's browser or mobile app wanted to talk to these services directly, it would need to know all four addresses. That is messy and creates several problems:

- The user's app has to keep track of multiple URLs.
- Every service needs its own login-checking code (JWT verification).
- There is no single place to control who can access what.
- If you move a service to a different server or port, every client app breaks.

An **API Gateway** solves this by acting as a single front door for all your services. It runs on one port (port 4000 in our project), and all requests from the outside world go through it. The gateway then forwards each request to the correct service based on the URL path.

Here is what the gateway does:

1. **Routing** — When a request comes in for `/api/auth/login`, the gateway forwards it to the Authentication Service. When a request comes in for `/api/payments/initialize`, it forwards it to the Payment Service. The client only ever talks to one address.
2. **JWT verification at the edge** — Instead of every service checking whether the user is logged in, the gateway does it once. It reads the JWT token from the request header, verifies it is valid, and then forwards the request along with the user's identity (user ID, email, role) as special headers (`x-user-id`, `x-user-email`, `x-user-role`). The downstream services trust these headers because they only accept requests from the gateway.
3. **Rate limiting** — The gateway can limit how many requests a single user can make in a given time period. This protects your services from being overwhelmed.
4. **Health checks** — The gateway can check whether each service is alive and respond to monitoring tools.

Some routes do not need JWT verification. For example, the login and registration endpoints must be accessible to users who are not logged in yet. And webhook endpoints (where payment gateways like Paystack send notifications) must be accessible without a JWT because Paystack does not have one — it uses its own security mechanism (HMAC signature verification, which we will cover in the Payment Service section).

Think of the API Gateway as a hotel reception desk. Guests (client apps) walk up to one desk. The receptionist (gateway) checks their room key (JWT), then directs them to the right department (service). The departments never deal with checking keys themselves — they trust that if someone made it past the reception desk, they are a legitimate guest.

## Part 3: What Is Apache Kafka?

In Part 1, we said services can communicate asynchronously using a message queue. Apache Kafka is the message queue we will use. Let us break down every concept you need to understand.

### The Problem Kafka Solves

Imagine your Payment Service just confirmed that a customer paid 5,000 naira. Now several things need to happen: the Wallet Service needs to credit the user's balance, and the Notification Service needs to send a confirmation email. Without Kafka, the Payment Service would have to call each of these services directly, one by one. If the Notification Service is temporarily down, the Payment Service has to decide what to do — retry? Wait? Give up? This makes the Payment Service complicated because it has to know about and manage communication with every other service.

With Kafka, the Payment Service simply publishes a message saying "payment succeeded" and walks away. Kafka stores that message. The Wallet Service and Notification Service each independently read that message at their own pace. If the Notification Service is down for 10 minutes, no problem — when it comes back up, the message is still there waiting.

### Core Concepts

**Topics** — A topic is like a named channel or category. You create topics like `payment-events`, `auth-events`, `wallet-events`. When a service wants to announce something, it sends a message to a specific topic. When a service wants to listen for announcements, it subscribes to a topic. A topic is just a name — it does not care about the format of the message.

**Producers** — A producer is any service that sends messages to a topic. In our project, the Payment Service is a producer because it sends "payment.succeeded" messages to the `payment-events` topic. The Auth Service is a producer because it sends "user.registered" messages to the `auth-events` topic.

**Consumers** — A consumer is any service that reads messages from a topic. The Wallet Service is a consumer because it reads from the `payment-events` topic to know when to credit a balance. The Notification Service is also a consumer of that same topic because it needs to send a confirmation email.

**Consumer Groups** — This is a critical concept. When two services (like Wallet and Notification) both consume from the same topic, you want both of them to receive every message. But if you had two instances of the same service (say, two copies of the Notification Service running for load balancing), you want each message to be processed by only one of the two copies, not both. Consumer groups solve this. Each service uses a different group ID. Kafka delivers every message to every group, but within a group, each message goes to only one member.

In practice: the Wallet Service might use group ID `wallet-service-payments` and the Notification Service uses `notification-service-payments`. Both get every message. But if you run two instances of the Notification Service (both in the `notification-service-payments`), Kafka splits the messages between them — message 1 goes to instance A, message 2 goes to instance B.

**Partitions** — A topic can be split into partitions. Think of partitions as parallel lanes. If your `payment-events` topic has 3 partitions, three consumers in the same group can each read from one partition simultaneously, which makes processing faster. For our beginner project, we will use 1 partition per topic, which is plenty.

**Offsets** — Every message in a partition gets a number, starting from 0. This number is called the offset. Kafka remembers which offset each consumer group has read up to. If a consumer crashes and restarts, it picks up from where it left off, not from the beginning. This is why messages are not lost even if a consumer goes down temporarily.

### KRaft Mode — No Zookeeper Needed

Older versions of Kafka required a separate program called Zookeeper to manage the Kafka cluster. This made setup complicated — you had to run and configure two programs instead of one. Starting from Kafka 3.3, Kafka can manage itself using a built-in system called KRaft (Kafka Raft). In our project, we will use KRaft mode, which means we only need to run one Kafka container. Much simpler.

### What a Kafka Message Looks Like

A Kafka message in our project is a JSON object with a standard structure:

```json
{
  "event": "payment.succeeded",
  "data": {
    "userId": "abc123",
    "amount": 500000,
    "reference": "PAY-1699999999999",
    "purpose": "wallet_funding"
  },
  "timestamp": "2026-11-13T10:30:00.000Z"
}
```

The `event` field tells consumers what happened. The `data` field contains the details. The `timestamp` tells when it happened. Every service that produces events follows this same format, which makes it easy for consumers to parse.

## Part 4: Project Overview — PayPulse Architecture

We are building **PayPulse**, a digital wallet platform. Users can register, fund their wallet through Paystack (a payment gateway), transfer money to other users, request withdrawals, and receive notifications about everything that happens. Here is the complete architecture.

### The Five Components

| Component | Port | Database | Responsibility |
| --- | --- | --- | --- |
| API Gateway | 4000 | None | One front door: routing, JWT check, rate limiting, timeouts, circuit breaking, load balancing, health, merged API docs |
| Auth Service | 4001 | paypulse-auth | User registration, login, JWT tokens, OTP verification |
| Payment Service | 4002 | paypulse-payments | Collects money via Paystack, tracks payment transactions, pays from wallet balance |
| Wallet Service | 4003 | paypulse-wallet | Holds balances, immutable ledger, transfers, withdrawal requests |
| Notification Service | 4004 | paypulse-notification | Listens to events, sends emails, stores contact info, deduplicates |

Each service has its own MongoDB database. This is a core microservices rule: **no service reads from or writes to another service's database.** If the Payment Service needs wallet information, it asks the Wallet Service over HTTP or Kafka — it never connects to the wallet database directly.

Every service also serves its own Swagger page at `/docs`, and the gateway merges them into one page at `http://localhost:4000/docs` (Part 12).

&#91;embedded content: architecture · gateway, 4 services, Kafka\]

Read the picture from the top. A client only ever talks to the gateway. The gateway checks who you are and passes the request to one service. The services never call each other to announce things; they publish events to Kafka and listen for the ones they care about. The single direct call, drawn dashed, is Payment asking Wallet "is there enough money?" when you pay from your balance, because that answer is needed immediately.

### How Money Flows

This is the most important flow to understand, and it is the reason Payment and Wallet are separate services.

**Funding a wallet (adding money):**

1. User chooses to add ₦5,000 in the app.
2. The app sends `POST /api/payments/initialize` to the API Gateway.
3. The Gateway verifies the JWT and forwards the request to the **Payment Service**.
4. The Payment Service creates a payment record (status: "pending") in its own database and calls the Paystack API to get a checkout URL.
5. The Payment Service returns the checkout URL to the user.
6. The user opens the checkout URL, enters their card details on Paystack's page, and pays.
7. Paystack does two things: it sends the customer's browser back to our **callback URL** (`GET /api/payments/callback`), and it sends a **webhook** (a background HTTP POST) to `POST /api/payments/webhook/paystack`.
8. For the webhook, the Payment Service first checks the signature (HMAC-SHA512 over the raw body) to be sure it really came from Paystack. For the callback, it simply asks Paystack for the truth.
9. Either way, the Payment Service verifies the payment with Paystack's API, marks the record "success" (only one of the two paths wins), and publishes `payment.succeeded` to Kafka.
10. The **Wallet Service** receives `payment.succeeded`, sees the purpose is `wallet_funding`, and credits the balance with an immutable ledger entry.
11. The **Notification Service** also receives it and emails the user: "Wallet funded: ₦5,000.00".

**Transferring money to another user:**

1. User A sends ₦2,000 to User B with `POST /api/wallet/transfer`.
2. The Wallet Service debits User A with an atomic balance check (it cannot go below zero), then credits User B. If the credit fails, User A is refunded.
3. The Wallet Service publishes `wallet.debited` and `wallet.credited` events.
4. The Notification Service emails both users.

**Withdrawing money (manual payout for now):**

1. User requests a withdrawal of ₦3,000 with their bank details: `POST /api/wallet/withdraw`.
2. The Wallet Service **holds the money immediately** by debiting the wallet (so it cannot be spent twice) and saves a withdrawal record with status `pending_manual`.
3. The response contains a `manualPayment` block telling the operations team exactly what to pay and to whom. Automated bank payout is not integrated yet.
4. An admin pays the money from a bank app, then calls `PATCH /api/wallet/withdrawals/{reference}/complete`. If the payout cannot be made, the admin calls `.../reject` and the money returns to the wallet.
5. Each step publishes a `withdrawal.*` event and the user is emailed.

### Event Catalog

These are all the events that flow through Kafka in our system:

| Event Name | Produced By | Consumed By | Kafka Topic | What It Means |
| --- | --- | --- | --- | --- |
| user.registered | Auth Service | Wallet Service, Notification Service | auth-events | A new user signed up |
| otp.requested | Auth Service | Notification Service | auth-events | User needs an OTP code emailed |
| payment.succeeded | Payment Service | Wallet Service (wallet\_funding only), Notification Service | payment-events | Money was collected successfully |
| wallet.credited | Wallet Service | Notification Service (transfers only) | wallet-events | Money was added to a wallet |
| wallet.debited | Wallet Service | Notification Service (transfers only) | wallet-events | Money was removed from a wallet |
| withdrawal.requested | Wallet Service | Notification Service | wallet-events | A withdrawal is waiting for manual payout |
| withdrawal.completed | Wallet Service | Notification Service | wallet-events | An admin paid the withdrawal out |
| withdrawal.rejected | Wallet Service | Notification Service | wallet-events | Withdrawal refused, money returned |

Notice the pattern: each service only publishes events about things it owns. No service publishes events on behalf of another service. Also notice that some events are deliberately ignored by some consumers. The Notification Service skips `wallet.credited` when the money came from funding, because `payment.succeeded` already produced an email for it.

### Synchronous vs. Asynchronous Calls

Most communication in our system uses Kafka (asynchronous), but there is one case where we use a direct HTTP call (synchronous): when the Payment Service needs to debit a wallet for a direct wallet payment (paying for something using wallet balance instead of a card). The Payment Service calls the Wallet Service over HTTP because it needs an immediate answer — does the wallet have enough money? If not, the payment must fail right away.

The Wallet Service exposes internal-only endpoints (`/api/wallet/internal/debit` and `/api/wallet/internal/reverse`) that are protected by a shared secret (the `x-internal-secret` header) **and** blocked by the API Gateway, so they can never be reached from the outside.

### Money in Kobo — and in Naira

Throughout our system, all monetary amounts are stored and moved in **kobo** (the smallest unit of Nigerian Naira). 1 Naira = 100 kobo, so ₦5,000 is stored as 500000. Whole numbers avoid floating-point rounding errors, and Paystack also expects kobo.

Humans think in naira, though, so **every API response shows both**: the exact kobo value and its naira equivalent in a field with the same name plus `Naira`:

```json
{
  "balance": 1250050,
  "balanceNaira": 12500.5,
  "currency": "NGN"
}
```

The helpers live in `shared/money.js` (Part 5): `toNaira`, `formatNaira` (for emails: "₦12,500.50"), `money` (a self-describing `{ kobo, naira, formatted, currency }` object) and `withNaira` (copies an object and adds the `...Naira` fields). Requests still send kobo, so there is never any doubt about what was meant.

## Part 5: Setting Up Your Development Environment

Before writing any code, you need to install the tools we will use and create the project folder structure.

### What You Need to Install

**Node.js (version 18 or higher)** — This is the runtime that executes our JavaScript code on the server. Download it from nodejs.org. After installing, open your terminal and run `node --version` to confirm it is installed. You should see `v18.17.0` or higher. (The gateway uses the built-in `fetch`, which needs Node 18+.)

**npm** — This comes bundled with Node.js. It is the package manager we use to install libraries (other people's code that we reuse). Confirm it is installed by running `npm --version`.

**MongoDB** — This is our database. Each service will have its own MongoDB database. You can either install MongoDB locally from mongodb.com, or use MongoDB Atlas (a free cloud-hosted version). Either way, you will end up with a connection URL like `mongodb://localhost:27017` (local) or `mongodb+srv://user:pass@cluster.mongodb.net` (Atlas). A plain local MongoDB is enough: we deliberately avoid features that need a replica set.

**Docker and Docker Compose** — We use Docker to run Kafka. Docker lets you run software in isolated containers without installing it directly on your computer. Download Docker Desktop from docker.com. After installing, run `docker --version` and `docker compose version` to confirm.

**A code editor** — Visual Studio Code (VS Code) is recommended. It is free and has excellent support for JavaScript/Node.js.

**A browser** — Every service and the gateway serve a Swagger page, so you can test the whole system by clicking buttons. `curl`.exe works too.

### Project Folder Structure

Create a root folder called `paypulse` and set up this structure:

```
paypulse/
├── docker-compose.yml            # Runs Kafka
├── shared/                       # Code every service imports
│   ├── package.json              # shared/ has its OWN dependencies (kafkajs)
│   ├── eventBus.js               # Kafka producer/consumer helper
│   ├── topics.js                 # All topic names in one place
│   ├── money.js                  # kobo <-> naira helpers
│   ├── requestLogger.js          # One log line per request, with the request id
│   └── openapi.js                # Helpers for writing Swagger/OpenAPI specs
├── gateway/
│   ├── package.json
│   └── src/
│       ├── index.js              # Wires everything together
│       ├── health.js                 # Aggregated /health
│       ├── docs.js                   # Merged Swagger spec
│       ├── config/env.js
│       ├── lib/
│       │   ├── circuitBreaker.js
│       │   └── balancer.js
│       └── middleware/
│           ├── requestId.js
│           ├── security.js       # CORS, helmet, header stripping, internal-path block
│           ├── rateLimit.js
│           ├── auth.js           # JWT check
│           └── proxy.js          # Forwarding, timeouts, circuit breaker
├── services/
│   ├── auth-service/
│   │   ├── package.json
│   │   └── src/
│   │       ├── index.js
│   │       ├── config/env.js
│   │       ├── docs/openapi.js
│   │       ├── models/user.model.js
│   │       ├── routes/auth.routes.js
│   │       ├── services/auth.service.js
│   │       └── middleware/validate.js
│   ├── payment-service/
│   │   ├── package.json
│   │   └── src/
│   │       ├── index.js
│   │       ├── config/env.js
│   │       ├── docs/openapi.js
│   │       ├── models/paymentTransaction.model.js
│   │       ├── routes/payment.routes.js
│   │       ├── services/payment.service.js
│   │       ├── utils/paystack.provider.js
│   │       ├── utils/walletClient.js
│   │       ├── middleware/webhookVerify.js
│   │       ├── middleware/validate.js
│   │       └── consumers/payment.consumers.js
│   ├── wallet-service/
│   │   ├── package.json
│   │   └── src/
│   │       ├── index.js
│   │       ├── config/env.js
│   │       ├── docs/openapi.js
│   │       ├── models/wallet.model.js
│   │       ├── models/ledgerEntry.model.js
│   │       ├── models/withdrawal.model.js
│   │       ├── middleware/guards.js
│   │       ├── routes/wallet.routes.js
│   │       ├── services/wallet.service.js
│   │       ├── services/withdrawal.service.js
│   │       └── consumers/wallet.consumers.js
│   └── notification-service/
│       ├── package.json
│       └── src/
│           ├── index.js
│           ├── config/env.js
│           ├── docs/openapi.js
│           ├── models/contact.model.js
│           ├── models/notification.model.js
│           ├── services/notification.service.js
│           ├── utils/emailClient.js
│           └── consumers/notification.consumers.js
```

Each service is completely independent with its own `package.json`, its own `src/` folder, and its own `node_modules` (installed separately). The only shared code is the `shared/` folder at the root.

### Running Kafka with Docker Compose

Create a `docker-compose.yml` file at the root of your project with this content:

```yaml
services:
  kafka:
    image: apache/kafka:3.7.0
    container_name: paypulse-kafka
    ports:
      - "9092:9092"
    environment:
      KAFKA_NODE_ID: 1
      KAFKA_PROCESS_ROLES: broker,controller
      # Two doors into Kafka:
      #   PLAINTEXT (9092) = for your Node services running on your computer
      #   DOCKER    (29092) = for other containers (the Kafka UI below)
      KAFKA_LISTENERS: PLAINTEXT://0.0.0.0:9092,DOCKER://0.0.0.0:29092,CONTROLLER://0.0.0.0:9093
      KAFKA_ADVERTISED_LISTENERS: PLAINTEXT://localhost:9092,DOCKER://kafka:29092
      KAFKA_LISTENER_SECURITY_PROTOCOL_MAP: CONTROLLER:PLAINTEXT,PLAINTEXT:PLAINTEXT,DOCKER:PLAINTEXT
      KAFKA_INTER_BROKER_LISTENER_NAME: PLAINTEXT
      KAFKA_CONTROLLER_LISTENER_NAMES: CONTROLLER
      KAFKA_CONTROLLER_QUORUM_VOTERS: 1@localhost:9093
      KAFKA_OFFSETS_TOPIC_REPLICATION_FACTOR: 1
      KAFKA_TRANSACTION_STATE_LOG_REPLICATION_FACTOR: 1
      KAFKA_TRANSACTION_STATE_LOG_MIN_ISR: 1
      KAFKA_LOG_DIRS: /tmp/kraft-combined-logs
      CLUSTER_ID: MkU3OEVBNTcwNTJENDM2Qk

  # Web page to WATCH Kafka live: http://localhost:8080
  #   Topics         -> open a topic -> Messages (shows each event as it arrives)
  #   Consumers      -> each service's group and its "lag" (events not yet processed)
  kafka-ui:
    image: provectuslabs/kafka-ui:latest
    container_name: paypulse-kafka-ui
    depends_on:
      - kafka
    ports:
      - "8080:8080"
    environment:
      KAFKA_CLUSTERS_0_NAME: paypulse
      KAFKA_CLUSTERS_0_BOOTSTRAPSERVERS: kafka:29092
```

Let us break down what each setting does:

- `image: apache/kafka:3.7.0` — We use the official Apache Kafka Docker image.
- `KAFKA_PROCESS_ROLES: broker,controller` — This tells Kafka to run in KRaft mode as both the broker (handles messages) and the controller (manages the cluster), all in one container.
- `KAFKA_LISTENERS` and `KAFKA_ADVERTISED_LISTENERS` — A *listener* is a door into Kafka. We open three. Port 9092 (`PLAINTEXT`) is the door for your Node services running on your computer. Port 29092 (`DOCKER`) is a second door for other containers, used by the Kafka UI below, because inside Docker `localhost` means "this container", not your computer. Port 9093 is Kafka's private door for managing itself.
- `KAFKA_OFFSETS_TOPIC_REPLICATION_FACTOR: 1` — Since we only have one Kafka instance (not a cluster), replication factor is 1.
- `CLUSTER_ID` — A unique identifier for your Kafka cluster. This can be any base64 string.
- `kafka-ui` — A second container that gives Kafka a web page at `http://localhost:8080`. It is not part of the system; it exists only so you can *see* what is happening. It reaches Kafka through the `DOCKER` door (`kafka:29092`).

To start Kafka, open your terminal in the project root and run:

```bash
docker compose up -d
```

The `-d` flag runs it in the background. To check if Kafka is running:

```bash
docker compose ps
```

You should see `paypulse-kafka` with status "Up". To stop Kafka later:

```bash
docker compose down
```

### Watching Kafka Live with Kafka UI

Kafka normally feels like a black box: you publish an event and hope somebody got it. Kafka UI opens the box. With the containers running, browse to **http://localhost:8080**. You will see a cluster called `paypulse`.

- **Topics** — click `auth-events`, `payment-events` or `wallet-events`, then **Messages**. Every event appears here the moment a service publishes it, with its partition, offset and the full JSON. This is the easiest way to see an OTP code or a payment event with your own eyes.
- **Consumers** — each service shows up as a *consumer group* (for example `wallet-service-payments`). The column to watch is **lag**: the number of events published but not yet processed by that group. Lag `0` means the service is keeping up. If you stop the Notification service, register a user, and look again, you will see lag climb to `1` on the notification groups. Start the service and watch it fall back to `0`. That one experiment teaches more about Kafka than a page of explanation.
- **Your terminals** — every service also prints one line per event it publishes (`-> Published user.registered to auth-events`) or receives (`[notification-service] <- user.registered from auth-events (group ..., partition 0, offset 3)`). Keep the Kafka UI in a browser tab beside the terminals and you can follow one request across the whole system.

If the Kafka UI page is empty or says the cluster is offline, give Kafka ten seconds to start, then refresh. If it stays offline, run `docker compose logs kafka-ui`.

### The Shared Folder

Every file in `shared/` is plain JavaScript that all services `require(...)` with a relative path. Create these files one by one.

#### shared/package.json — why a shared folder needs its own install

When Node runs `require('kafkajs')`, it looks for a `node_modules` folder starting from **the folder of the file that contains the `require`**, then walks up the parents. `shared/eventBus.js` lives in `shared/`, so Node looks in `paypulse/shared/node_modules` and `paypulse/node_modules`. It does **not** look inside `services/auth-service/node_modules`, even though the Auth Service is the one importing the helper. So `shared/` needs its own `package.json` and its own `npm install`:

```json
{
  "name": "paypulse-shared",
  "version": "1.0.0",
  "description": "Code shared by every PayPulse service (Kafka helper, topic names, money helpers)",
  "private": true,
  "dependencies": {
    "kafkajs": "^2.2.4"
  }
}
```

The setup order is therefore: `cd shared; npm install` first, then one `npm install` inside each service and the gateway. (This is why the services' own `package.json` files do not list `kafkajs`.)

#### shared/topics.js

This file defines all topic names in one place so every service uses the same names:

```javascript
// shared/topics.js
const TOPICS = {
  AUTH: 'auth-events',
  PAYMENTS: 'payment-events',
  WALLET: 'wallet-events',
};

module.exports = { TOPICS };
```

#### shared/eventBus.js

This is the Kafka helper that every service uses to produce and consume messages:

```javascript
// shared/eventBus.js
// The only file that talks to Kafka. Every service uses these functions.

// kafkajs v2 prints a long warning about its partitioner on every producer. Silence it.
process.env.KAFKAJS_NO_PARTITIONER_WARNING = process.env.KAFKAJS_NO_PARTITIONER_WARNING || '1';

const { Kafka, logLevel } = require('kafkajs');
const { TOPICS } = require('./topics');

let producer = null;
const consumers = [];

function makeKafka(clientId) {
  return new Kafka({
    clientId,
    brokers: [process.env.KAFKA_BROKER || 'localhost:9092'],
    logLevel: logLevel.WARN, // hide the chatty INFO lines; keep warnings and errors
    retry: { retries: 10 },
  });
}

// Kafka creates a topic lazily, the first time someone PUBLISHES to it. A service that only
// LISTENS (Wallet, Notification) would ask for a topic that doesn't exist yet and crash with
// "This server does not host this topic-partition". So every service first makes sure all our
// topics exist. Creating a topic that already exists is harmless, so this is safe to repeat.
async function ensureTopics(kafka) {
  const admin = kafka.admin();
  await admin.connect();
  try {
    await admin.createTopics({
      waitForLeaders: true, // don't return until the topics are really ready to use
      topics: Object.values(TOPICS).map((topic) => ({ topic, numPartitions: 1, replicationFactor: 1 })),
    });
  } finally {
    await admin.disconnect();
  }
}

async function connectProducer(clientId) {
  const kafka = makeKafka(clientId);
  await ensureTopics(kafka);
  producer = kafka.producer();
  await producer.connect();
  console.log(`[${clientId}] Kafka producer connected`);
  return producer;
}

async function publishEvent(topic, event, data) {
  if (!producer) throw new Error('Producer not connected');
  const message = {
    event,
    data,
    timestamp: new Date().toISOString(),
  };
  await producer.send({
    topic,
    messages: [{ value: JSON.stringify(message) }],
  });
  console.log(`-> Published ${event} to ${topic}`);
}

async function subscribe(clientId, groupId, topic, handler) {
  const kafka = makeKafka(clientId);
  await ensureTopics(kafka);
  const consumer = kafka.consumer({ groupId });
  await consumer.connect();
  await consumer.subscribe({ topic, fromBeginning: false });
  await consumer.run({
    eachMessage: async ({ partition, message }) => {
      try {
        const parsed = JSON.parse(message.value.toString());
        // One line per event received, so you can watch events arrive in each service's terminal
        console.log(`[${clientId}] <- ${parsed.event} from ${topic} (group ${groupId}, partition ${partition}, offset ${message.offset})`);
        await handler(parsed);
      } catch (err) {
        console.error(`Error processing message from ${topic}:`, err.message);
      }
    },
  });
  consumers.push(consumer);
  console.log(`[${clientId}] Subscribed to ${topic} as ${groupId}`);
}

async function disconnect() {
  if (producer) await producer.disconnect();
  for (const c of consumers) await c.disconnect();
}

module.exports = { connectProducer, publishEvent, subscribe, disconnect };
```

This helper gives every service three simple functions (plus `ensureTopics`, explained just below, which they use behind the scenes):

- `connectProducer(clientId)` connects once at startup so the service can publish.
- `publishEvent(topic, event, data)` wraps your data in the standard `{ event, data, timestamp }` message and sends it.
- `subscribe(clientId, groupId, topic, handler)` listens to one topic. Your `handler` receives the parsed message, so inside it you read `message.event` and `message.data`. Each call creates its own consumer, so **we give every subscription its own `groupId`** (for example `wallet-service-auth` and `wallet-service-payments`). Note the safety net: if your handler throws, the helper logs the error and moves on, so the message is not redelivered. We will add retries in the Wallet Service for that reason.

**Why `ensureTopics` exists — a real bug, and a good lesson.** When we first ran the system, the Wallet, Notification and Payment services all crashed at startup with `This server does not host this topic-partition`. The cause: Kafka creates a topic only when somebody first *publishes* to it. The Wallet Service only *listens* to `auth-events`, so if the Auth Service had not published anything yet, the topic did not exist and the Wallet's subscribe failed. Nothing was wrong with the code logic; it was a *startup order* problem, and those are common in microservices, because services start in any order.

The fix is one rule: **every service makes sure the topics exist before it connects.** `ensureTopics` asks Kafka to create all three topics from `shared/topics.js`. If a topic already exists, Kafka ignores the request, so running it from five services at once is safe. `waitForLeaders: true` makes the call wait until each topic is genuinely ready, which is what removes the race. Remember this pattern: whenever a program depends on something another program creates, make it create-if-missing instead of hoping about the order.

#### shared/money.js

The kobo/naira helpers from Part 4:

```javascript
// shared/money.js
// The system stores and moves money in KOBO (integers) so there are never
// floating-point rounding bugs. Humans think in NAIRA, so every API response
// shows both: `amount` (kobo, exact) and `amountNaira` (human friendly).

// 150000 kobo -> 1500   (a number with at most 2 decimal places)
function toNaira(kobo) {
  return Math.round(Number(kobo)) / 100;
}

// 150000 kobo -> "₦1,500.00"  (for emails and messages)
function formatNaira(kobo) {
  return '₦' + toNaira(kobo).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

// 1500 naira -> 150000 kobo
function nairaToKobo(naira) {
  return Math.round(Number(naira) * 100);
}

// A self-describing money object: { kobo, naira, formatted, currency }
function money(kobo) {
  return { kobo, naira: toNaira(kobo), formatted: formatNaira(kobo), currency: 'NGN' };
}

// Copy an object (or Mongoose document) and add a "<field>Naira" next to each
// kobo field:  withNaira({ amount: 150000 }, ['amount'])
//          ->  { amount: 150000, amountNaira: 1500 }
function withNaira(obj, fields) {
  const plain = obj && typeof obj.toObject === 'function' ? obj.toObject() : { ...obj };
  for (const field of fields) {
    if (typeof plain[field] === 'number') {
      plain[`${field}Naira`] = toNaira(plain[field]);
    }
  }
  return plain;
}

module.exports = { toNaira, formatNaira, nairaToKobo, money, withNaira };
```

#### shared/requestLogger.js

One log line per request, tagged with the request id that the API Gateway creates (Part 10). When something fails, search all your terminals for that id and you see the request's whole journey across services:

```javascript
// shared/requestLogger.js
// Logs one line per request, including the x-request-id the API Gateway attached.
// Searching your terminals for that id shows one request's whole journey.
module.exports = function requestLogger(serviceName) {
  return (req, res, next) => {
    const id = req.headers['x-request-id'] || '-';
    const start = Date.now();
    res.on('finish', () => {
      console.log(`[${serviceName}] ${id} ${req.method} ${req.originalUrl} -> ${res.statusCode} (${Date.now() - start}ms)`);
    });
    next();
  };
};
```

#### shared/openapi.js

Small helpers for describing APIs in Swagger. We explain it fully in Part 12; create the file now so every service can import it:

```javascript
// shared/openapi.js
// Small helpers so each service can describe its API (OpenAPI 3) without repeating boilerplate.
// Each service serves its spec at /openapi.json and a Swagger UI page at /docs.
// The gateway reads every service's /openapi.json and merges them into ONE page.

// When you call a service DIRECTLY (port 400x) there is no gateway to log you in,
// so Swagger lets you type the identity headers yourself via the "Authorize" button.
const headerSecuritySchemes = {
  UserIdHeader:    { type: 'apiKey', in: 'header', name: 'x-user-id',    description: 'Any user id, e.g. 665f1c2e9b1d8a0012345678 (direct service testing only)' },
  UserEmailHeader: { type: 'apiKey', in: 'header', name: 'x-user-email', description: 'The user email (direct service testing only)' },
  UserRoleHeader:  { type: 'apiKey', in: 'header', name: 'x-user-role',  description: '"user" or "admin" (direct service testing only)' },
};

const asUser = [{ UserIdHeader: [], UserEmailHeader: [] }];
const asAdmin = [{ UserIdHeader: [], UserRoleHeader: [] }];
const publicRoute = []; // no login needed

const json = (schema, example) => ({
  required: true,
  content: { 'application/json': { schema, example } },
});

const reply = (description, example) => ({
  description,
  content: { 'application/json': { example } },
});

const obj = (properties, required) => ({ type: 'object', properties, required });
const str = (example, description) => ({ type: 'string', example, description });
const int = (example, description) => ({ type: 'integer', example, description });

const standardErrors = {
  400: reply('Bad request / validation failed', { success: false, message: 'Validation failed' }),
  401: reply('Missing or invalid identity', { success: false, message: 'Missing user identity' }),
};

module.exports = {
  headerSecuritySchemes, asUser, asAdmin, publicRoute, json, reply, obj, str, int, standardErrors,
};
```

Install the shared dependency now:

```bash
cd shared
npm install
```

### Environment Variables

Each service has its own `config/env.js` file that reads environment variables. We use a `.env` file in each service folder (copy the `.env.example` that ships with each service). Here is the pattern every service follows, shown for the Auth Service:

```javascript
// services/auth-service/src/config/env.js
require('dotenv').config();

module.exports = {
  PORT: process.env.PORT || 4001,
  MONGO_URI: process.env.MONGO_URI || 'mongodb://localhost:27017/paypulse-auth',
  JWT_SECRET: process.env.JWT_SECRET || 'your-secret-key-change-in-production',
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '15m',
  REFRESH_SECRET: process.env.REFRESH_SECRET || 'your-refresh-secret',
  REFRESH_EXPIRES_IN: process.env.REFRESH_EXPIRES_IN || '7d',
  KAFKA_BROKER: process.env.KAFKA_BROKER || 'localhost:9092',
};
```

The `dotenv` package reads the `.env` file and makes those values available through `process.env`. The `||` operator provides default values for development. In every service the database setting is called `MONGO_URI`. Two values must be identical in more than one place: `JWT_SECRET` (Auth Service and API Gateway) and `INTERNAL_SERVICE_SECRET` (Payment and Wallet).

## Part 6: Building the Auth Service

The Auth Service answers one question for the whole platform: **"who is this person?"** It registers users, checks passwords, hands out JWT tokens (the digital ID cards from Part 2), and verifies email addresses with a 6-digit code. It announces what happened (`user.registered`, `otp.requested`) on Kafka but never calls another service directly.

It runs on port **4001** and has its own database, `paypulse-auth`.

### Step 1: package.json

Inside `services/auth-service/`, create `package.json`:

```json
{
  "name": "paypulse-auth-service",
  "version": "1.0.0",
  "description": "PayPulse Authentication Service",
  "main": "src/index.js",
  "scripts": {
    "start": "node src/index.js",
    "dev": "nodemon src/index.js"
  },
  "dependencies": {
    "bcryptjs": "^2.4.3",
    "cors": "^2.8.5",
    "dotenv": "^16.3.1",
    "express": "^4.18.2",
    "joi": "^17.11.0",
    "jsonwebtoken": "^9.0.2",
    "mongoose": "^8.0.3",
    "swagger-ui-express": "^5.0.1"
  },
  "devDependencies": {
    "nodemon": "^3.0.2"
  }
}
```

Then run `npm install` inside the folder. What each library is for:

- `express` — the web framework that receives requests and sends responses.
- `mongoose` — talks to MongoDB using JavaScript objects.
- `bcryptjs` — scrambles (hashes) passwords so we never store the real one.
- `jsonwebtoken` — creates and checks JWT tokens.
- `joi` — checks that incoming data has the right shape.
- `cors` — lets a browser on another address (such as the Swagger page) call the service.
- `swagger-ui-express` — serves the interactive API page (Part 12).
- `dotenv` — loads the `.env` file.
- `nodemon` — restarts the server when you save a file (development only).

### Step 2: Configuration

The `.env.example` file (copy it to `.env`):

```bash
PORT=4001
MONGO_URI=mongodb://localhost:27017/paypulse-auth
JWT_SECRET=your-secret-key-change-in-production
JWT_EXPIRES_IN=15m
REFRESH_SECRET=your-refresh-secret
REFRESH_EXPIRES_IN=7d
KAFKA_BROKER=localhost:9092
```

And `src/config/env.js`, which reads those values:

```javascript
require('dotenv').config();

module.exports = {
  PORT: process.env.PORT || 4001,
  MONGO_URI: process.env.MONGO_URI || 'mongodb://localhost:27017/paypulse-auth',
  JWT_SECRET: process.env.JWT_SECRET || 'your-secret-key-change-in-production',
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '15m',
  REFRESH_SECRET: process.env.REFRESH_SECRET || 'your-refresh-secret',
  REFRESH_EXPIRES_IN: process.env.REFRESH_EXPIRES_IN || '7d',
  KAFKA_BROKER: process.env.KAFKA_BROKER || 'localhost:9092',
};
```

The access token lives 15 minutes (short, because a stolen token is dangerous); the refresh token lives 7 days and is only used to get a new access token. `JWT_SECRET` must be **exactly the same** in the API Gateway's `.env`, because the gateway uses it to check tokens this service signs.

### Step 3: The User model

`src/models/user.model.js` describes what a user looks like in MongoDB:

```javascript
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
  firstName: { type: String, required: true, trim: true },
  lastName:  { type: String, required: true, trim: true },
  email:     { type: String, required: true, unique: true, lowercase: true, trim: true },
  phone:     { type: String, default: null },
  password:  { type: String, required: true, minlength: 8 },
  role:      { type: String, enum: ['user', 'admin'], default: 'user' },
  isVerified: { type: Boolean, default: false },
  otp:       { type: String, default: null },
  otpExpiresAt: { type: Date, default: null },
}, { timestamps: true });

// Before saving, hash the password if it was changed
userSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  this.password = await bcrypt.hash(this.password, 12);
  next();
});

// Method to compare passwords during login
userSchema.methods.comparePassword = async function (candidatePassword) {
  return bcrypt.compare(candidatePassword, this.password);
};

module.exports = mongoose.model('User', userSchema);
```

The important idea: the `pre('save')` hook runs just before a user is stored and replaces the plain password with a bcrypt hash. `role` is `user` by default; making someone an `admin` is done by hand in the database (Part 11), never through a public endpoint.

### Step 4: The validation middleware

A **middleware** is a function that runs before your route handler and can stop the request. This one checks the request body against a Joi schema. Create `src/middleware/validate.js`:

```javascript
// Validates req.body against a Joi schema.
// On success it REPLACES req.body with the cleaned value, so defaults
// (like provider = "paystack") are applied and unknown fields are dropped.
function validate(schema) {
  return (req, res, next) => {
    const { error, value } = schema.validate(req.body, { abortEarly: false, stripUnknown: true });
    if (error) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: error.details.map((d) => d.message),
      });
    }
    req.body = value;
    next();
  };
}

module.exports = { validate };
```

Notice the line `req.body = value;`. Joi returns a *cleaned copy* of the data (with defaults filled in and unknown fields removed). If you forget to put that copy back on `req`, your handlers see the raw, unchecked body and every default you wrote in a schema is silently ignored. This was a real bug in an earlier version of this very project, which is why the comment is there.

### Step 5: The Auth business logic

`src/services/auth.service.js` holds the real work. Routes stay thin; this file does the thinking:

```javascript
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const User = require('../models/user.model');
const { publishEvent } = require('../../../../shared/eventBus');
const { TOPICS } = require('../../../../shared/topics');
const env = require('../config/env');

function generateTokens(user) {
  const payload = { id: user._id, email: user.email, role: user.role };
  const accessToken = jwt.sign(payload, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRES_IN });
  const refreshToken = jwt.sign(payload, env.REFRESH_SECRET, { expiresIn: env.REFRESH_EXPIRES_IN });
  return { accessToken, refreshToken };
}

async function register({ firstName, lastName, email, phone, password }) {
  const existing = await User.findOne({ email });
  if (existing) throw new Error('Email already registered');

  const user = await User.create({ firstName, lastName, email, phone, password });

  // Generate OTP for email verification
  const otp = crypto.randomInt(100000, 999999).toString();
  user.otp = otp;
  user.otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes
  await user.save();

  // Publish events to Kafka
  await publishEvent(TOPICS.AUTH, 'user.registered', {
    userId: user._id.toString(),
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    phone: user.phone,
  });

  await publishEvent(TOPICS.AUTH, 'otp.requested', {
    userId: user._id.toString(),
    email: user.email,
    firstName: user.firstName,
    otp,
    purpose: 'email_verification',
  });

  const tokens = generateTokens(user);
  return {
    user: { id: user._id, email: user.email, firstName: user.firstName },
    tokens,
  };
}

async function login({ email, password }) {
  const user = await User.findOne({ email });
  if (!user) throw new Error('Invalid email or password');

  const isMatch = await user.comparePassword(password);
  if (!isMatch) throw new Error('Invalid email or password');

  const tokens = generateTokens(user);
  return {
    user: { id: user._id, email: user.email, firstName: user.firstName, role: user.role },
    tokens,
  };
}

async function verifyOtp({ email, otp }) {
  const user = await User.findOne({ email });
  if (!user) throw new Error('User not found');
  if (user.otp !== otp) throw new Error('Invalid OTP');
  if (user.otpExpiresAt < new Date()) throw new Error('OTP has expired');

  user.isVerified = true;
  user.otp = null;
  user.otpExpiresAt = null;
  await user.save();

  return { message: 'Email verified successfully' };
}

async function refreshToken(token) {
  try {
    const decoded = jwt.verify(token, env.REFRESH_SECRET);
    const user = await User.findById(decoded.id);
    if (!user) throw new Error('User not found');
    const tokens = generateTokens(user);
    return tokens;
  } catch (err) {
    throw new Error('Invalid or expired refresh token');
  }
}

module.exports = { register, login, verifyOtp, refreshToken };
```

Things worth understanding here:

- **The token payload is `{ id, email, role }`.** The API Gateway reads `decoded.id` from it (not `userId`), so this field name is a contract between the two services.
- **Login errors are deliberately vague** ("Invalid email or password" for both a wrong email and a wrong password) so attackers cannot discover which emails exist.
- **Registration publishes two events.** `user.registered` lets the Notification Service remember the user's email address; `otp.requested` carries the verification code so the Notification Service can email it. The Auth Service never sends email itself.
- **The `require('../../../../shared/eventBus')` path** climbs four folders (`services/auth-service/src/services/` to `paypulse/`) and then into `shared/`. That is why `shared/` needs its own `npm install` (Part 5).

### Step 6: The routes

`src/routes/auth.routes.js` connects URLs to the logic and validates input with Joi:

```javascript
const express = require('express');
const router = express.Router();
const authService = require('../services/auth.service');
const { validate } = require('../middleware/validate');
const Joi = require('joi');

const registerSchema = Joi.object({
  firstName: Joi.string().min(2).max(50).required(),
  lastName: Joi.string().min(2).max(50).required(),
  email: Joi.string().email().required(),
  phone: Joi.string().allow(null, ''),
  password: Joi.string().min(8).required(),
});

const loginSchema = Joi.object({
  email: Joi.string().email().required(),
  password: Joi.string().required(),
});

const otpSchema = Joi.object({
  email: Joi.string().email().required(),
  otp: Joi.string().length(6).required(),
});

const refreshSchema = Joi.object({ refreshToken: Joi.string().required() });

router.post('/register', validate(registerSchema), async (req, res) => {
  try {
    const result = await authService.register(req.body);
    res.status(201).json({ success: true, data: result });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.post('/login', validate(loginSchema), async (req, res) => {
  try {
    const result = await authService.login(req.body);
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(401).json({ success: false, message: err.message });
  }
});

router.post('/verify-otp', validate(otpSchema), async (req, res) => {
  try {
    const result = await authService.verifyOtp(req.body);
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.post('/refresh-token', validate(refreshSchema), async (req, res) => {
  try {
    const { refreshToken } = req.body;
    const tokens = await authService.refreshToken(refreshToken);
    res.json({ success: true, data: tokens });
  } catch (err) {
    res.status(401).json({ success: false, message: err.message });
  }
});

module.exports = router;
```

Every response has the same envelope: `{ success: true, data: ... }` or `{ success: false, message: ... }`. Consistency like this makes life easier for whoever calls your API.

### Step 6b: Let Users Ask for a New Code

Here is a lesson from real testing. A tester registered, got distracted for half an hour, came back, typed the code, and got `{ "success": false, "message": "OTP has expired" }`. The code was working exactly as designed (it lives for 10 minutes), but the user had **no way out**: no endpoint to ask for a new code. Any feature that expires something needs a way to renew it. Add this function to `src/services/auth.service.js`, just above `refreshToken`:

```javascript
// Send a fresh code (the old one lasts 10 minutes). The reply is the same whether or not the
// account exists, so this endpoint can't be used to discover which emails are registered.
async function resendOtp({ email }) {
  const user = await User.findOne({ email });
  if (user && !user.isVerified) {
    const otp = crypto.randomInt(100000, 999999).toString();
    user.otp = otp;
    user.otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000);
    await user.save();

    await publishEvent(TOPICS.AUTH, 'otp.requested', {
      userId: user._id.toString(),
      email: user.email,
      firstName: user.firstName,
      otp,
      purpose: 'email_verification',
    });
  }
  return { message: 'If that account exists and is not verified yet, a new code has been sent' };
}
```

Add `resendOtp` to the `module.exports` line at the bottom of that file. Then in `src/routes/auth.routes.js` add a schema next to the others and a route next to `verify-otp`:

```javascript
const resendSchema = Joi.object({ email: Joi.string().email().required() });

router.post('/resend-otp', validate(resendSchema), async (req, res) => {
  try {
    const result = await authService.resendOtp(req.body);
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});
```

Two design choices worth understanding:

- **It publishes the same `otp.requested` event as registration.** The Auth Service does not send emails; it only announces "this person needs a code". The Notification Service already knows what to do with that event, so resending needed *no change* in the Notification Service. This is the payoff of event-driven design: new behaviour, no new wiring.
- **It always answers the same way.** If the endpoint said "no such account" for unknown emails, anybody could test a list of emails to learn who uses your product (called *account enumeration*). So the reply is identical whether or not the account exists, and a verified account simply gets no new code.

The gateway must also know about this route: it is public (no token yet) and rate limited. That is two one-line additions in Part 10 (Steps 7 and 12), already included in the code shown there.

**Where do I read the code?** The user never sees the code in the API response, on purpose. In development you have three places, from easiest to hardest: (1) the **Notification Service terminal**, which prints the whole email when it cannot reach a mail server (Part 9, Step 3); (2) **Kafka UI** at `http://localhost:8080`, topic `auth-events`, the latest `otp.requested` message, field `data.otp`; (3) the `otp` field of the user in MongoDB Atlas.

### Step 7: The server entry point

`src/index.js` starts everything:

```javascript
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const swaggerUi = require('swagger-ui-express');
const env = require('./config/env');
const authRoutes = require('./routes/auth.routes');
const openapi = require('./docs/openapi');
const requestLogger = require('../../../shared/requestLogger');
const { connectProducer } = require('../../../shared/eventBus');

const app = express();

app.use(cors());
app.use(express.json());
app.use(requestLogger('auth-service'));

// Health check endpoint
app.get('/health', (req, res) => res.json({ status: 'ok', service: 'auth-service' }));

app.get('/openapi.json', (req, res) => res.json(openapi));
app.use('/docs', swaggerUi.serve, swaggerUi.setup(openapi, { swaggerOptions: { persistAuthorization: true } }));

// Mount auth routes
app.use('/api/auth', authRoutes);

async function start() {
  try {
    await mongoose.connect(env.MONGO_URI);
    console.log('Auth Service connected to MongoDB');

    await connectProducer('auth-service');
    console.log('Auth Service connected to Kafka');

    app.listen(env.PORT, () => {
      console.log(`Auth Service running on port ${env.PORT}  (docs: http://localhost:${env.PORT}/docs)`);
    });
  } catch (err) {
    console.error('Failed to start Auth Service:', err.message);
    process.exit(1);
  }
}

if (require.main === module) start();

module.exports = app;
```

Two small details that matter:

- `/health` is how the gateway (and you) can ask "are you alive?".
- `if (require.main === module) start();` means "only start the server when this file is run directly (`node src/index.js`)". When another file merely `require`s it (for example an automated test), nothing starts, and `module.exports = app` hands over the Express app so a test can call it without opening a real port.

### Step 8: The Swagger description

`src/docs/openapi.js` describes the API for the Swagger page. Part 12 explains the format; here it is in full:

```javascript
const { json, reply, obj, str, publicRoute, standardErrors } = require('../../../../shared/openapi');

const tokens = {
  accessToken: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
  refreshToken: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
};

module.exports = {
  openapi: '3.0.3',
  info: { title: 'PayPulse Auth Service', version: '1.0.0', description: 'Sign up, log in, verify email, refresh tokens.' },
  servers: [{ url: 'http://localhost:4001' }],
  tags: [{ name: 'Auth' }],
  paths: {
    '/api/auth/register': {
      post: {
        tags: ['Auth'], summary: 'Create an account', security: publicRoute,
        description: 'Creates the user, emails a 6-digit OTP (via Kafka -> Notification Service) and returns tokens.',
        requestBody: json(
          obj({ firstName: str('Ada'), lastName: str('Obi'), email: str('ada@example.com'), phone: str('08012345678'), password: str('Secret123!', 'min 8 characters') }, ['firstName', 'lastName', 'email', 'password']),
          { firstName: 'Ada', lastName: 'Obi', email: 'ada@example.com', phone: '08012345678', password: 'Secret123!' }
        ),
        responses: {
          201: reply('Account created', { success: true, data: { user: { id: '665f1c2e9b1d8a0012345678', email: 'ada@example.com', firstName: 'Ada' }, tokens } }),
          400: standardErrors[400],
        },
      },
    },
    '/api/auth/login': {
      post: {
        tags: ['Auth'], summary: 'Log in and get tokens', security: publicRoute,
        description: 'Copy `data.tokens.accessToken`, press **Authorize** at the top of this page and paste it to call protected endpoints.',
        requestBody: json(obj({ email: str('ada@example.com'), password: str('Secret123!') }, ['email', 'password']), { email: 'ada@example.com', password: 'Secret123!' }),
        responses: {
          200: reply('Logged in', { success: true, data: { user: { id: '665f1c2e9b1d8a0012345678', email: 'ada@example.com', firstName: 'Ada', role: 'user' }, tokens } }),
          401: reply('Wrong email or password', { success: false, message: 'Invalid email or password' }),
        },
      },
    },
    '/api/auth/verify-otp': {
      post: {
        tags: ['Auth'], summary: 'Verify email with the 6-digit code', security: publicRoute,
        requestBody: json(obj({ email: str('ada@example.com'), otp: str('123456') }, ['email', 'otp']), { email: 'ada@example.com', otp: '123456' }),
        responses: {
          200: reply('Verified', { success: true, data: { message: 'Email verified successfully' } }),
          400: reply('Wrong or expired code', { success: false, message: 'Invalid OTP' }),
        },
      },
    },
    '/api/auth/refresh-token': {
      post: {
        tags: ['Auth'], summary: 'Swap a refresh token for new tokens', security: publicRoute,
        requestBody: json(obj({ refreshToken: str('eyJhbGciOi...') }, ['refreshToken']), { refreshToken: tokens.refreshToken }),
        responses: {
          200: reply('New tokens', { success: true, data: tokens }),
          401: reply('Invalid refresh token', { success: false, message: 'Invalid or expired refresh token' }),
        },
      },
    },
  },
};
```

### Step 9: Run and try it

Make sure MongoDB and Kafka are running, then from `services/auth-service/`:

```bash
npm run dev
```

You should see `Auth Service connected to MongoDB`, `Auth Service connected to Kafka` and `Auth Service running on port 4001`. Open **http://localhost:4001/docs**, expand `POST /api/auth/register`, press **Try it out** and **Execute**. A `201` response with tokens means the Auth Service works. Check the terminal: you will also see `Published user.registered to auth-events` and `Published otp.requested to auth-events`. Nobody is listening to those events yet; that comes in Part 9.

### What You Learned in This Part

- A service has the same layers every time: config, model, business logic, routes, server entry.
- Validation middleware should hand the *cleaned* body to your handlers.
- Events are announcements (`user.registered`), not commands; the Auth Service neither knows nor cares who listens.

## Part 7: Building the Payment Collection Service

The Payment Service **collects money from customers**. It talks to Paystack (the payment company), keeps a record of every payment attempt, and announces `payment.succeeded` on Kafka when money has really arrived. It does **not** hold anyone's balance; that is the Wallet Service's job. Port **4002**, database `paypulse-payments`.

There are two ways a customer can pay:

1. **Paystack checkout** (card, bank transfer, USSD): we ask Paystack for a checkout link, the customer pays there, we confirm with Paystack, and then announce success.
2. **Wallet balance**: we ask the Wallet Service (a direct HTTP call, because we need the answer immediately) to take the money out of the customer's wallet.

### Step 1: package.json and .env.example

```json
{
  "name": "paypulse-payment-service",
  "version": "1.0.0",
  "description": "PayPulse Payment Collection Service",
  "main": "src/index.js",
  "scripts": {
    "start": "node src/index.js",
    "dev": "nodemon src/index.js"
  },
  "dependencies": {
    "axios": "^1.6.2",
    "cors": "^2.8.5",
    "dotenv": "^16.3.1",
    "express": "^4.18.2",
    "joi": "^17.11.0",
    "mongoose": "^8.0.3",
    "swagger-ui-express": "^5.0.1"
  },
  "devDependencies": {
    "nodemon": "^3.0.2"
  }
}
```

`axios` is the library we use to make HTTP calls to Paystack and to the Wallet Service. Run `npm install`. Then copy this to `.env` (Part 13 shows where to get the Paystack key):

```bash
PORT=4002
MONGO_URI=mongodb://localhost:27017/paypulse-payments
KAFKA_BROKER=localhost:9092

# --- Paystack (TEST mode) ---
# Dashboard -> switch to "Test mode" -> Settings -> API Keys & Webhooks -> copy the Test Secret Key
PAYSTACK_SECRET_KEY=sk_test_replace_me
# Paystack sends the customer back here after paying (the gateway port, 4000)
PAYSTACK_CALLBACK_URL=http://localhost:4000/api/payments/callback

WALLET_SERVICE_URL=http://localhost:4003
# Must be identical in the Payment Service and Wallet Service
INTERNAL_SERVICE_SECRET=internal-secret-change-me
```

### Step 2: Configuration

`src/config/env.js`:

```javascript
require('dotenv').config();

module.exports = {
  PORT: process.env.PORT || 4002,
  MONGO_URI: process.env.MONGO_URI || 'mongodb://localhost:27017/paypulse-payments',
  // Paystack TEST secret key (starts with sk_test_). Dashboard > Settings > API Keys & Webhooks
  PAYSTACK_SECRET_KEY: process.env.PAYSTACK_SECRET_KEY || 'sk_test_xxxxx',
  // Where Paystack sends the customer's browser after they pay
  PAYSTACK_CALLBACK_URL: process.env.PAYSTACK_CALLBACK_URL || 'http://localhost:4000/api/payments/callback',
  WALLET_SERVICE_URL: process.env.WALLET_SERVICE_URL || 'http://localhost:4003',
  INTERNAL_SERVICE_SECRET: process.env.INTERNAL_SERVICE_SECRET || 'internal-secret-change-me',
  KAFKA_BROKER: process.env.KAFKA_BROKER || 'localhost:9092',
};
```

### Step 3: The payment record

Every attempt, successful or not, is saved. `src/models/paymentTransaction.model.js`:

```javascript
const mongoose = require('mongoose');

const paymentTransactionSchema = new mongoose.Schema({
  userId:           { type: String, required: true, index: true },
  reference:        { type: String, required: true, unique: true },
  gatewayReference: { type: String, default: null },
  provider:         { type: String, enum: ['paystack', 'monnify', 'wallet'], required: true },
  purpose:          { type: String, enum: ['wallet_funding', 'order_payment'], required: true },
  amount:           { type: Number, required: true }, // in kobo
  currency:         { type: String, default: 'NGN' },
  status:           { type: String, enum: ['pending', 'success', 'failed', 'abandoned', 'reversed'], default: 'pending' },
  channel:          { type: String, default: null }, // card, bank, ussd, etc.
  customerEmail:    { type: String, required: true },
  failureReason:    { type: String, default: null },
  needsReview:      { type: Boolean, default: false },
  gatewayResponse:  { type: mongoose.Schema.Types.Mixed, default: null },
  metadata:         { type: mongoose.Schema.Types.Mixed, default: {} },
}, { timestamps: true });

module.exports = mongoose.model('PaymentTransaction', paymentTransactionSchema);
```

- `reference` is **our** unique id for the payment (`PAY-...`). Paystack echoes it back, so it is how we match Paystack's answer to our record. Because it is `unique`, the database itself prevents duplicates.
- `purpose` says what the money is for. **Only `wallet_funding` payments are credited to the wallet** (Part 8); `order_payment` is for things that are bought *from* the wallet.
- `amount` is in **kobo**.
- `needsReview` flags a payment whose amount looked wrong, for a human to check.

### Step 4: The Paystack provider

This file is the *only* place that knows how to talk to Paystack. If you ever add Monnify or Flutterwave, you add a sibling file. `src/utils/paystack.provider.js`:

```javascript
const axios = require('axios');
const env = require('../config/env');

const paystackAPI = axios.create({
  baseURL: 'https://api.paystack.co',
  timeout: 15000,
  headers: {
    Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}`,
    'Content-Type': 'application/json',
  },
});

// Paystack puts its own error text in response.data.message. Surface it.
function explain(err) {
  const message = err.response?.data?.message || err.message;
  return new Error(`Paystack: ${message}`);
}

async function initializeTransaction({ email, amount, reference, metadata }) {
  try {
    const response = await paystackAPI.post('/transaction/initialize', {
      email,
      amount, // Paystack expects kobo
      reference,
      metadata,
      callback_url: env.PAYSTACK_CALLBACK_URL,
    });
    return response.data.data; // { authorization_url, reference, access_code }
  } catch (err) {
    throw explain(err);
  }
}

async function verifyTransaction(reference) {
  try {
    const response = await paystackAPI.get(`/transaction/verify/${encodeURIComponent(reference)}`);
    return response.data.data; // { status, amount, reference, channel, ... }
  } catch (err) {
    throw explain(err);
  }
}

module.exports = { initializeTransaction, verifyTransaction };
```

Key points: Paystack authenticates us with `Authorization: Bearer <secret key>`; amounts are in kobo (which is why the whole system uses kobo); `callback_url` is where Paystack sends the customer's browser after they pay; and `explain()` copies Paystack's own error text (for example "Invalid key") into ours, so a wrong key gives you a useful message instead of a mystery.

### Step 5: The Wallet client

To pay from a wallet, the Payment Service makes a direct HTTP call to the Wallet Service. `src/utils/walletClient.js`:

```javascript
const axios = require('axios');
const env = require('../config/env');

const walletAPI = axios.create({
  baseURL: env.WALLET_SERVICE_URL || 'http://localhost:4003',
  timeout: 10000, // never wait forever on the wallet
  headers: {
    'x-internal-secret': env.INTERNAL_SERVICE_SECRET,
    'Content-Type': 'application/json',
  },
});

async function debitForOrder({ userId, amount, reference, description }) {
  const response = await walletAPI.post('/api/wallet/internal/debit', {
    userId,
    amount,
    reference,
    source: 'purchase',
    description,
  });
  return response.data;
}

async function reverse({ userId, amount, originalReference, description }) {
  const response = await walletAPI.post('/api/wallet/internal/reverse', {
    userId,
    amount,
    originalReference,
    description,
  });
  return response.data;
}

module.exports = { debitForOrder, reverse };
```

These are **internal** endpoints: they live under `/api/wallet/internal/...`, require the shared `x-internal-secret` header, and the API Gateway refuses to forward anything containing `/internal` from the outside world (Part 10). Only a service that knows the secret can reach them.

Two details matter here. First, the `reference` we send is the idempotency anchor: the wallet refuses to process the same `reference` twice, so if this call is accidentally sent again (a retry, a double click upstream) the wallet debits only once. Second, `timeout: 10000` means we never wait forever. A call that times out is the most dangerous kind, because we do **not know** whether the wallet took the money before the reply was lost; Step 8 shows how `payWithWallet` handles exactly that.

### Step 6: Checking Paystack's webhook signature

A **webhook** is Paystack calling *us* to say "this payment succeeded". Anyone on the internet could also call that URL and pretend to be Paystack, so we check a signature. Paystack computes a fingerprint (HMAC-SHA512) of the request body using your secret key and sends it in the `x-paystack-signature` header. We compute the same fingerprint and compare. `src/middleware/webhookVerify.js`:

```javascript
const crypto = require('crypto');
const env = require('../config/env');

// Paystack signs the EXACT bytes it sends (HMAC-SHA512, keyed with your secret key).
// So we must hash the raw body. Re-creating it with JSON.stringify(req.body) can
// produce different bytes and a false "invalid signature".
// index.js saves the raw bytes on req.rawBody (see express.json({ verify })).
function verifyPaystackWebhook(req, res, next) {
  const signature = req.headers['x-paystack-signature'];
  if (!signature) {
    return res.status(401).json({ message: 'No signature provided' });
  }
  if (!req.rawBody) {
    return res.status(400).json({ message: 'Raw body unavailable' });
  }

  const hash = crypto
    .createHmac('sha512', env.PAYSTACK_SECRET_KEY)
    .update(req.rawBody)
    .digest('hex');

  // Timing-safe comparison so an attacker can't learn the hash byte by byte.
  const expected = Buffer.from(hash);
  const received = Buffer.from(String(signature));

  if (expected.length !== received.length || !crypto.timingSafeEqual(expected, received)) {
    return res.status(401).json({ message: 'Invalid signature' });
  }

  next();
}

module.exports = { verifyPaystackWebhook };
```

**Why the raw body?** A fingerprint depends on the exact bytes. By the time Express has parsed the JSON, the original spacing, key order and special characters are gone; `JSON.stringify(req.body)` produces *similar* text but not necessarily identical bytes, and one different byte gives a completely different fingerprint. So a perfectly genuine webhook would be rejected as forged. The fix is in `index.js` (Step 10): `express.json({ verify })` gives us the untouched bytes as `req.rawBody` before parsing, and we hash those.

### Step 7: The validation middleware

`src/middleware/validate.js` is identical to the one in the Auth Service (Part 6, Step 4), including the `req.body = value;` line. Copy it over unchanged. Here it matters even more: the `initialize` schema below defaults `provider` to `paystack`, and without that line the default would never be applied.

### Step 8: The business logic

`src/services/payment.service.js` is the heart of the service. We will read it in pieces afterwards; first the whole file:

```javascript
const crypto = require('crypto');
const PaymentTransaction = require('../models/paymentTransaction.model');
const paystack = require('../utils/paystack.provider');
const walletClient = require('../utils/walletClient');
const { publishEvent } = require('../../../../shared/eventBus');
const { TOPICS } = require('../../../../shared/topics');
const { withNaira } = require('../../../../shared/money');

function generateReference() {
  return `PAY-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
}

// What we show to API callers: no raw gateway blob, and amounts in naira too.
function present(txn) {
  const plain = withNaira(txn, ['amount']);
  delete plain.gatewayResponse;
  delete plain.__v;
  return plain;
}

async function initialize({ userId, email, amount, provider, purpose, metadata }) {
  const reference = generateReference();

  // Save a pending record first, so we always know about every attempt.
  const txn = await PaymentTransaction.create({
    userId, reference, provider, purpose, amount, customerEmail: email, metadata,
  });

  // Ask Paystack for a checkout page.
  let result;
  try {
    result = await paystack.initializeTransaction({
      email, amount, reference, metadata: { userId, purpose, ...metadata },
    });
  } catch (err) {
    txn.status = 'failed';
    txn.failureReason = err.message;
    await txn.save();
    throw err;
  }

  txn.gatewayReference = result.reference;
  await txn.save();

  return withNaira({
    reference: txn.reference,
    amount: txn.amount,
    authorizationUrl: result.authorization_url,
    accessCode: result.access_code,
  }, ['amount']);
}

/**
 * Ask Paystack what really happened, then update our record.
 * Safe to call any number of times (from the callback, the webhook, or by hand).
 *   success  -> final. Published exactly once.
 *   pending  -> customer hasn't finished paying yet. We do NOT mark it failed.
 *   failed   -> Paystack says it failed. A retry on the same checkout can still succeed later.
 */
async function verify(reference, { userId } = {}) {
  const txn = await PaymentTransaction.findOne({ reference });
  // Hide other people's transactions: same message as "doesn't exist".
  if (!txn || (userId && txn.userId !== userId)) throw new Error('Transaction not found');

  if (txn.status === 'success') {
    return { status: 'success', message: 'Payment already verified', transaction: present(txn) };
  }
  if (txn.provider === 'wallet') {
    return { status: txn.status, message: 'Wallet payment', transaction: present(txn) };
  }

  const data = await paystack.verifyTransaction(reference);

  if (data.status === 'success') {
    // Security check: did they pay what we asked for?
    if (data.amount !== txn.amount) {
      txn.needsReview = true;
      txn.failureReason = `Amount mismatch: expected ${txn.amount}, Paystack reports ${data.amount}`;
      txn.gatewayResponse = data;
      await txn.save();
      return { status: 'review', message: 'Amount mismatch. Flagged for manual review, wallet not credited.', transaction: present(txn) };
    }

    // Claim it atomically: if the webhook and the callback arrive together,
    // only ONE of them wins and publishes the event.
    const claimed = await PaymentTransaction.findOneAndUpdate(
      { reference, status: { $ne: 'success' } },
      { $set: { status: 'success', channel: data.channel, gatewayResponse: data, failureReason: null } },
      { new: true }
    );

    if (claimed) {
      await publishEvent(TOPICS.PAYMENTS, 'payment.succeeded', {
        userId: claimed.userId,
        amount: claimed.amount,
        reference: claimed.reference,
        purpose: claimed.purpose,
        provider: claimed.provider,
        channel: claimed.channel,
      });
    }
    const fresh = claimed || (await PaymentTransaction.findOne({ reference }));
    return { status: 'success', message: 'Payment verified', transaction: present(fresh) };
  }

  if (data.status === 'failed' || data.status === 'reversed') {
    txn.status = data.status === 'reversed' ? 'reversed' : 'failed';
    txn.failureReason = data.gateway_response || 'Payment not successful';
    txn.gatewayResponse = data;
    await txn.save();
    return { status: 'failed', message: txn.failureReason, transaction: present(txn) };
  }

  // 'abandoned' / 'ongoing' / 'pending': the customer isn't done. Leave it pending.
  return { status: 'pending', message: `Payment not completed yet (Paystack status: ${data.status})`, transaction: present(txn) };
}

async function handlePaystackWebhook(eventData) {
  if (eventData.event !== 'charge.success') return;

  const reference = eventData.data && eventData.data.reference;
  const txn = await PaymentTransaction.findOne({ reference });
  if (!txn || txn.status === 'success') return;

  // Never trust the webhook body alone: confirm with Paystack's API.
  await verify(reference);
}

class PaymentError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

/**
 * Pay from the wallet balance. Needs an idempotency key (one per user action), so a double
 * click or a retry can never charge twice:
 *   - same user + same key  = same payment (the reference is built from them)
 *   - the wallet's own ledger refuses a reference it has already processed
 *   - only ONE request can flip the record pending -> success, so the event is published once
 */
async function payWithWallet({ userId, email, amount, relatedEntity, idempotencyKey }) {
  const reference = `PAY-${userId}-${idempotencyKey}`;

  let txn;
  let created = true;
  try {
    txn = await PaymentTransaction.create({
      userId, reference, provider: 'wallet', purpose: 'order_payment', amount,
      customerEmail: email || 'unknown@paypulse.local', metadata: { relatedEntity },
    });
  } catch (err) {
    if (err.code !== 11000) throw err;
    // We have seen this key before.
    created = false;
    txn = await PaymentTransaction.findOne({ reference });
    if (txn.amount !== amount || (txn.metadata && txn.metadata.relatedEntity !== relatedEntity)) {
      throw new PaymentError('This Idempotency-Key was already used for a different payment. Use a new key.', 409);
    }
    if (txn.status === 'success') return { status: 'success', replay: true, transaction: present(txn) };
    if (txn.status === 'failed') {
      throw new PaymentError(`${txn.failureReason || 'Payment failed'} (this key already failed; use a new Idempotency-Key to try again)`, 400);
    }
    // still pending: the first request may have died half way. Fall through and finish it.
  }

  try {
    // Synchronous call: we need the answer NOW (is there enough money?).
    // Safe to repeat: the wallet skips a reference it has already processed.
    await walletClient.debitForOrder({
      userId, amount, reference, description: `Payment for ${relatedEntity}`,
    });
  } catch (err) {
    if (!err.response) {
      // Timeout or network error: we do NOT know if the wallet took the money. Don't say "failed".
      throw new PaymentError('Could not confirm the payment with the wallet. Do not pay again: retry the SAME request with the SAME Idempotency-Key.', 502);
    }
    const reason = err.response.data?.message || err.message;
    if (!created) throw new PaymentError('This payment is still being processed. Retry shortly with the same Idempotency-Key.', 409);
    await PaymentTransaction.updateOne({ reference, status: 'pending' }, { status: 'failed', failureReason: reason });
    throw new PaymentError(reason, 400);
  }

  // Only the request that wins this switch publishes the event.
  const won = await PaymentTransaction.findOneAndUpdate({ reference, status: 'pending' }, { status: 'success' }, { new: true });
  if (won) {
    await publishEvent(TOPICS.PAYMENTS, 'payment.succeeded', {
      userId, amount, reference, purpose: won.purpose, provider: 'wallet',
    });
  }
  const finalTxn = won || (await PaymentTransaction.findOne({ reference }));
  return { status: 'success', replay: !created, transaction: present(finalTxn) };
}

async function getMyTransactions(userId, page = 1, limit = 20) {
  const skip = (page - 1) * limit;
  const [items, total] = await Promise.all([
    PaymentTransaction.find({ userId }).sort({ createdAt: -1 }).skip(skip).limit(limit),
    PaymentTransaction.countDocuments({ userId }),
  ]);
  return { transactions: items.map(present), total, page, pages: Math.ceil(total / limit) };
}

module.exports = { initialize, verify, handlePaystackWebhook, payWithWallet, getMyTransactions, PaymentError };
```

The ideas to take from it:

- **Record first, then call Paystack.** The pending record is saved *before* we contact Paystack, so even if Paystack or our network fails, we have a trace of the attempt (it is then marked `failed`).
- **`present()` shapes what callers see.** It adds `amountNaira` next to `amount` (Part 4) and removes the bulky raw Paystack response.
- **`verify()` is the single source of truth.** The callback page, the webhook and a manual check all end up here, and it always asks Paystack directly, so a forged request cannot mark a payment as paid. It is safe to call many times.
- **Pending is not failed.** If a customer opens the checkout and closes the tab, Paystack reports `abandoned`. We leave the record `pending`, because the customer may come back and pay.
- **Amount check.** If Paystack says it received a different amount than we asked for, we flag the record for review and do not announce success.
- **Claim exactly once.** `findOneAndUpdate({ status: { $ne: 'success' } })` changes the status and tells us whether *we* were the one who changed it. If the webhook and the callback arrive at the same moment, only one of them gets a non-null result and publishes `payment.succeeded`, so the wallet is credited once.
- **Owner-only.** When a user calls `verify`, a transaction belonging to somebody else answers "Transaction not found", the same as one that does not exist, so nobody can probe other people's payments.
- **Wallet payments are synchronous, and safe to repeat.** `payWithWallet` calls the Wallet Service and waits, because "is there enough money?" must be answered now. If the wallet says no, the payment is recorded as `failed` and the wallet's message (for example "Insufficient balance") is returned. Three protections sit around that call: the reference comes from the caller's `Idempotency-Key`; a repeated key replays the saved result instead of charging again; and a *timeout* (no answer at all) is reported as `502 retry with the same key` and **not** as failed, because the wallet may already have taken the money. The retry then finishes the job safely (Part 14).

### Step 9: The routes

`src/routes/payment.routes.js`:

```javascript
const express = require('express');
const Joi = require('joi');
const router = express.Router();
const paymentService = require('../services/payment.service');
const { verifyPaystackWebhook } = require('../middleware/webhookVerify');
const { validate } = require('../middleware/validate');
const { formatNaira } = require('../../../../shared/money');

const initializeSchema = Joi.object({
  amount: Joi.number().integer().min(10000).required(), // kobo. minimum ₦100
  provider: Joi.string().valid('paystack').default('paystack'),
  purpose: Joi.string().valid('wallet_funding', 'order_payment').required(),
  email: Joi.string().email().optional(),
  metadata: Joi.object().optional(),
});

const walletPaySchema = Joi.object({
  amount: Joi.number().integer().min(1).required(), // kobo
  relatedEntity: Joi.string().max(100).required(),
});

// Money-moving requests carry an Idempotency-Key: one unique value per user action.
function requireIdempotencyKey(req, res, next) {
  const key = req.headers['idempotency-key'];
  if (!key || !/^[A-Za-z0-9_-]{8,64}$/.test(key)) {
    return res.status(400).json({
      success: false,
      message: 'Idempotency-Key header is required: 8-64 characters (letters, digits, - or _). Use a new unique value for each new payment, and reuse it only when retrying the same one.',
    });
  }
  req.idempotencyKey = key;
  next();
}

function requireUser(req, res, next) {
  if (!req.headers['x-user-id']) {
    return res.status(401).json({ success: false, message: 'Missing user identity' });
  }
  next();
}

// ─── Start a payment (needs a logged-in user) ───
router.post('/initialize', requireUser, validate(initializeSchema), async (req, res) => {
  try {
    const result = await paymentService.initialize({
      userId: req.headers['x-user-id'],
      email: req.body.email || req.headers['x-user-email'],
      amount: req.body.amount,
      provider: req.body.provider,
      purpose: req.body.purpose,
      metadata: req.body.metadata,
    });
    res.status(201).json({ success: true, data: result });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// ─── Check a payment (owner only) ───
router.get('/verify/:reference', requireUser, async (req, res) => {
  try {
    const result = await paymentService.verify(req.params.reference, { userId: req.headers['x-user-id'] });
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// ─── Paystack sends the customer's BROWSER here after paying (public, no JWT) ───
// Safe to be public: it only asks Paystack for the truth and returns the outcome.
router.get('/callback', async (req, res) => {
  const reference = req.query.reference || req.query.trxref;
  if (!reference) return res.status(400).json({ success: false, message: 'reference is required' });

  try {
    const result = await paymentService.verify(String(reference));
    const txn = result.transaction;

    if (req.accepts(['html', 'json']) === 'html') {
      const ok = result.status === 'success';
      return res.status(200).send(
        `<!doctype html><meta charset="utf-8"><title>Payment ${result.status}</title>
         <body style="font-family:system-ui;max-width:420px;margin:12vh auto;text-align:center">
         <h1>${ok ? '✅ Payment successful' : result.status === 'pending' ? '⏳ Payment not completed' : '❌ Payment ' + result.status}</h1>
         <p>${formatNaira(txn.amount)}</p><p><code>${txn.reference}</code></p>
         <p>${ok ? 'Your wallet will be credited in a moment. You can close this page.' : result.message}</p></body>`
      );
    }
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// ─── Paystack webhook (no JWT: protected by the HMAC signature instead) ───
router.post('/webhook/paystack', verifyPaystackWebhook, async (req, res) => {
  try {
    await paymentService.handlePaystackWebhook(req.body);
  } catch (err) {
    console.error('Webhook processing error:', err.message);
  }
  // Always answer 200 to a correctly signed webhook, otherwise Paystack keeps retrying.
  res.sendStatus(200);
});

// ─── Pay with wallet balance ───
router.post('/wallet-pay', requireUser, requireIdempotencyKey, validate(walletPaySchema), async (req, res) => {
  try {
    const result = await paymentService.payWithWallet({
      userId: req.headers['x-user-id'],
      email: req.headers['x-user-email'],
      amount: req.body.amount,
      relatedEntity: req.body.relatedEntity,
      idempotencyKey: req.idempotencyKey,
    });
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(err.status || 400).json({ success: false, message: err.message });
  }
});

// ─── My payment history ───
router.get('/my-transactions', requireUser, async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 20, 1), 100);
    res.json({ success: true, data: await paymentService.getMyTransactions(req.headers['x-user-id'], page, limit) });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

module.exports = router;
```

Notes on the routes:

- **`requireUser`** rejects requests with no `x-user-id` header. That header is stamped on by the API Gateway after it verifies the JWT; the service trusts it because only the gateway can reach it in production.
- **The amount is in kobo and the minimum is 10000 (₦100).** Our API accepts kobo; the response includes `amountNaira` so a human can check it.
- **The callback route is public.** After paying, Paystack redirects the customer's *browser* to `callback_url`, and a browser carries no JWT. This is safe because the route accepts no instructions from the caller: it takes a reference, asks Paystack what really happened, and shows the result. A browser gets a small HTML page; an API client sending `Accept: application/json` gets JSON. Because this route and the webhook must be reachable without logging in, the gateway lists them as public routes (Part 10).
- **The webhook always answers 200** once the signature is valid, even if our processing hit an error. Otherwise Paystack would keep retrying, and `verify()` is safe to repeat anyway.
- **`wallet-pay` validates its body and requires an `Idempotency-Key`.** `walletPaySchema` stops a missing or negative amount from reaching the wallet, and `requireIdempotencyKey` stops a request that could be a double click. The route answers with `err.status`, so a duplicate-key mistake is `409` and a wallet timeout is `502`, not a generic 400. `/initialize` deliberately has no key: it moves no money, it only opens a Paystack checkout, and every checkout that is actually paid credits the wallet exactly once.

### Step 10: The server entry point

`src/index.js`:

```javascript
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const swaggerUi = require('swagger-ui-express');
const env = require('./config/env');
const paymentRoutes = require('./routes/payment.routes');
const openapi = require('./docs/openapi');
const requestLogger = require('../../../shared/requestLogger');
const { connectProducer } = require('../../../shared/eventBus');

const app = express();

app.use(cors());
// `verify` keeps the untouched request bytes on req.rawBody.
// Paystack's webhook signature is computed over those exact bytes.
app.use(express.json({ verify: (req, res, buf) => { req.rawBody = buf; } }));
app.use(requestLogger('payment-service'));

app.get('/health', (req, res) => res.json({ status: 'ok', service: 'payment-service' }));
app.get('/openapi.json', (req, res) => res.json(openapi));
app.use('/docs', swaggerUi.serve, swaggerUi.setup(openapi, { swaggerOptions: { persistAuthorization: true } }));
app.use('/api/payments', paymentRoutes);

async function start() {
  try {
    await mongoose.connect(env.MONGO_URI);
    console.log('Payment Service connected to MongoDB');

    await connectProducer('payment-service');

    app.listen(env.PORT, () => {
      console.log(`Payment Service running on port ${env.PORT}  (docs: http://localhost:${env.PORT}/docs)`);
    });
  } catch (err) {
    console.error('Failed to start Payment Service:', err.message);
    process.exit(1);
  }
}

if (require.main === module) start();

module.exports = app;
```

The Payment Service only **publishes** events, so it connects a producer and subscribes to nothing. (The project contains a placeholder `src/consumers/payment.consumers.js` for future use, such as reacting to cancelled orders; nothing imports it, and you can leave it out.)

The Swagger description `src/docs/openapi.js` follows exactly the pattern from Part 6 (Step 8); you will find it in the project, and Part 12 explains how to write one.

### Step 11: Run and try it

With the Auth Service already running, start this one with `npm run dev` from `services/payment-service/`. You should see `Payment Service connected to MongoDB` and `Payment Service running on port 4002`. Open **http://localhost:4002/docs**. Paying with Paystack for real needs your test key and is the subject of Part 13; for now you can confirm the service is alive at `/health`.

### What You Learned in This Part

- A payment is a *process* with states (`pending`, `success`, `failed`, ...), and you save every attempt.
- Never trust a message because it claims to be from the payment company: check the signature over the **raw bytes**, then confirm with their API.
- Make "mark as paid and announce" an **atomic claim** so concurrent confirmations cannot double-announce.
- Use synchronous calls only when you need the answer now (wallet balance check); use events for everything else.

## Part 8: Building the Wallet Service

The Wallet Service **holds and moves money inside the platform**. Each user has one wallet with a balance. It can be topped up (when a Paystack payment succeeds), spent (by the Payment Service), sent to another user (transfer), or taken out to a bank account (withdrawal). Port **4003**, database `paypulse-wallet`.

It is the most delicate service, because it deals with balances. Three rules shape everything in it:

1. **Never keep just a number.** Every change is also written to a **ledger**: a permanent list of entries saying "credited ₦1,000, balance went from X to Y". Entries are never edited or deleted.
2. **Never spend the same money twice.** Balance changes are single atomic database operations that refuse to go below zero.
3. **Never process the same request twice.** Every movement carries a unique `reference`; seeing a reference again means "already done".

### Step 1: package.json, .env.example and config

```json
{
  "name": "paypulse-wallet-service",
  "version": "1.0.0",
  "description": "PayPulse Wallet Service",
  "main": "src/index.js",
  "scripts": {
    "start": "node src/index.js",
    "dev": "nodemon src/index.js"
  },
  "dependencies": {
    "dotenv": "^16.3.1",
    "express": "^4.18.2",
    "joi": "^17.11.0",
    "mongoose": "^8.0.3",
    "swagger-ui-express": "^5.0.1"
  },
  "devDependencies": {
    "nodemon": "^3.0.2"
  }
}
```

Run `npm install`, then create `.env`:

```bash
PORT=4003
MONGO_URI=mongodb://localhost:27017/paypulse-wallet
KAFKA_BROKER=localhost:9092
# Must be identical in the Payment Service and Wallet Service
INTERNAL_SERVICE_SECRET=internal-secret-change-me
```

`src/config/env.js`:

```javascript
require('dotenv').config();

module.exports = {
  PORT: process.env.PORT || 4003,
  MONGO_URI: process.env.MONGO_URI || 'mongodb://localhost:27017/paypulse-wallet',
  INTERNAL_SERVICE_SECRET: process.env.INTERNAL_SERVICE_SECRET || 'internal-secret-change-me',
  KAFKA_BROKER: process.env.KAFKA_BROKER || 'localhost:9092',
};
```

### Step 2: The three models

**The wallet** — `src/models/wallet.model.js`. One per user; `balance` is in kobo:

```javascript
const mongoose = require('mongoose');

const walletSchema = new mongoose.Schema({
  userId:   { type: String, required: true, unique: true, index: true },
  balance:  { type: Number, default: 0 }, // in kobo
  currency: { type: String, default: 'NGN' },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });

module.exports = mongoose.model('Wallet', walletSchema);
```

**The ledger entry** — `src/models/ledgerEntry.model.js`. One row per movement of money:

```javascript
const mongoose = require('mongoose');

const ledgerEntrySchema = new mongoose.Schema({
  walletId:        { type: mongoose.Schema.Types.ObjectId, ref: 'Wallet', required: true, index: true },
  userId:          { type: String, required: true, index: true },
  type:            { type: String, enum: ['credit', 'debit'], required: true },
  amount:          { type: Number, required: true }, // in kobo, always positive
  balanceBefore:   { type: Number, required: true },
  balanceAfter:    { type: Number, required: true },
  currency:        { type: String, default: 'NGN' },
  reference:       { type: String, required: true, unique: true },
  transferGroupId: { type: String, default: null },
  source:          { type: String, enum: ['funding', 'purchase', 'refund', 'transfer', 'reversal', 'withdrawal'], required: true },
  description:     { type: String, default: '' },
  metadata:        { type: mongoose.Schema.Types.Mixed, default: {} },
}, { timestamps: true });

module.exports = mongoose.model('LedgerEntry', ledgerEntrySchema);
```

- `reference` is `unique`: the database itself rejects a second entry with the same reference. That is our idempotency guarantee.
- `source` says *why* money moved. The allowed values are `funding` (a top-up), `purchase` (paid for something), `refund`, `transfer`, `reversal` (undoing an earlier movement) and `withdrawal`. Be careful with this list: saving an entry with any other value fails validation. (`wallet_funding` is a payment *purpose* in the Payment Service, not a ledger source; the ledger calls the same thing `funding`.)

**The withdrawal request** — `src/models/withdrawal.model.js`:

```javascript
const mongoose = require('mongoose');

// A withdrawal request. Automated payout (bank transfer API) is NOT integrated yet,
// so every request starts as "pending_manual": the money is already taken out of the
// user's wallet (held), and an operator pays it out by hand, then marks it paid.
const withdrawalSchema = new mongoose.Schema({
  userId:    { type: String, required: true, index: true },
  reference: { type: String, required: true, unique: true },
  amount:    { type: Number, required: true }, // kobo
  currency:  { type: String, default: 'NGN' },
  status:    { type: String, enum: ['pending_manual', 'paid', 'rejected'], default: 'pending_manual', index: true },
  bank: {
    bankName:      { type: String, required: true },
    accountNumber: { type: String, required: true },
    accountName:   { type: String, required: true },
  },
  narration:       { type: String, default: '' },
  processedBy:     { type: String, default: null }, // admin user id
  processedAt:     { type: Date, default: null },
  payoutReference: { type: String, default: null }, // bank transfer ref the operator used
  note:            { type: String, default: null },
}, { timestamps: true });

module.exports = mongoose.model('Withdrawal', withdrawalSchema);
```

### Step 3: The guards

Four small helpers decide who may call what. `src/middleware/guards.js`:

```javascript
const crypto = require('crypto');
const Joi = require('joi');
const env = require('../config/env');

// The gateway puts the verified user id in x-user-id. No id = not called via the gateway.
function requireUser(req, res, next) {
  if (!req.headers['x-user-id']) {
    return res.status(401).json({ success: false, message: 'Missing user identity' });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (req.headers['x-user-role'] !== 'admin') {
    return res.status(403).json({ success: false, message: 'Admin only' });
  }
  next();
}

// Only other services (holding the shared secret) may call internal routes.
function internalOnly(req, res, next) {
  const given = Buffer.from(String(req.headers['x-internal-secret'] || ''));
  const expected = Buffer.from(env.INTERNAL_SERVICE_SECRET);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
    return res.status(403).json({ success: false, message: 'Forbidden: internal only' });
  }
  next();
}

function validate(schema) {
  return (req, res, next) => {
    const { error, value } = schema.validate(req.body, { abortEarly: false, stripUnknown: true });
    if (error) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: error.details.map((d) => d.message),
      });
    }
    req.body = value;
    next();
  };
}

module.exports = { requireUser, requireAdmin, internalOnly, validate, Joi };
```

Three *levels* of caller are now in play: an ordinary user (`requireUser`, a header the gateway sets after checking the JWT), an admin (`requireAdmin`, the gateway also forwards the role from the token), and another service (`internalOnly`, a secret the two services share). The same validation middleware from Part 6 is included here.

One more guard lives in the same file, `requireIdempotencyKey`. Add it above `module.exports` and export it. It refuses any money-moving request that does not carry an `Idempotency-Key` header (8 to 64 letters, digits, `-` or `_`), and stores the key on `req.idempotencyKey` for the handler:

```javascript
function requireIdempotencyKey(req, res, next) {
  const key = req.headers['idempotency-key'];
  if (!key || !/^[A-Za-z0-9_-]{8,64}$/.test(key)) {
    return res.status(400).json({
      success: false,
      message: 'Idempotency-Key header is required: 8-64 characters (letters, digits, - or _). Use a new unique value for each new transfer or withdrawal, and reuse it only when retrying the same one.',
    });
  }
  req.idempotencyKey = key;
  next();
}

module.exports = { requireUser, requireAdmin, internalOnly, requireIdempotencyKey, validate, Joi };
```

### Step 4: The wallet logic

`src/services/wallet.service.js` is the core. Read the comments carefully; they explain the design:

```javascript
const crypto = require('crypto');
const Wallet = require('../models/wallet.model');
const LedgerEntry = require('../models/ledgerEntry.model');
const { publishEvent } = require('../../../../shared/eventBus');
const { TOPICS } = require('../../../../shared/topics');
const { withNaira } = require('../../../../shared/money');

// An error that carries an HTTP status so routes can reply correctly.
class WalletError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function randomId() {
  return crypto.randomBytes(4).toString('hex');
}

// Create the wallet if it doesn't exist. upsert is atomic, so two parallel
// calls can never create two wallets for the same user.
async function ensureWallet(userId) {
  return Wallet.findOneAndUpdate(
    { userId },
    { $setOnInsert: { userId, balance: 0, currency: 'NGN' } },
    { upsert: true, new: true }
  );
}

// Has this reference been processed before? (idempotency)
function findReplay(reference) {
  return LedgerEntry.findOne({ reference });
}

// Publishing must never break a money movement that already succeeded.
async function safePublish(event, data) {
  try {
    await publishEvent(TOPICS.WALLET, event, data);
  } catch (err) {
    console.error(`[Wallet] Could not publish ${event}:`, err.message);
  }
}

/**
 * The one function that changes a balance.
 *
 * 1. Replay check: same `reference` twice = same result, money moves once.
 * 2. ONE atomic database update changes the balance. For debits the filter
 *    includes `balance >= amount`, so two simultaneous requests can never spend
 *    the same money (the second finds no matching wallet and fails).
 * 3. Write the immutable ledger entry. If that fails, undo step 2.
 *
 * (We avoid multi-document transactions on purpose: they need a MongoDB replica
 * set, which a beginner's local MongoDB isn't. The atomic filter + undo gives
 * the same safety for this case.)
 */
async function applyMovement({ userId, type, amount, source, reference, description, transferGroupId, metadata, silent = false }) {
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new WalletError('Amount must be a positive whole number of kobo');
  }

  const replay = await findReplay(reference);
  if (replay) return { replay: true, entry: replay, balance: replay.balanceAfter };

  await ensureWallet(userId);

  const delta = type === 'debit' ? -amount : amount;
  const filter = type === 'debit'
    ? { userId, isActive: true, balance: { $gte: amount } }
    : { userId };

  const wallet = await Wallet.findOneAndUpdate(filter, { $inc: { balance: delta } }, { new: true });

  if (!wallet) {
    const current = await Wallet.findOne({ userId });
    if (current && !current.isActive) throw new WalletError('Wallet is inactive', 403);
    throw new WalletError('Insufficient balance', 400);
  }

  let entry;
  try {
    entry = await LedgerEntry.create({
      walletId: wallet._id,
      userId,
      type,
      amount,
      balanceBefore: wallet.balance - delta,
      balanceAfter: wallet.balance,
      reference,
      transferGroupId: transferGroupId || null,
      source,
      description: description || '',
      metadata: metadata || {},
    });
  } catch (err) {
    // Ledger write failed: put the balance back so the books stay correct.
    await Wallet.updateOne({ userId }, { $inc: { balance: -delta } });
    if (err.code === 11000) {
      // Someone else processed the same reference at the same moment: that's a replay.
      const existing = await findReplay(reference);
      return { replay: true, entry: existing, balance: existing.balanceAfter };
    }
    throw err;
  }

  if (!silent) {
    await safePublish(type === 'credit' ? 'wallet.credited' : 'wallet.debited', {
      userId, amount, balance: wallet.balance, reference, source,
    });
  }

  return { replay: false, entry, balance: wallet.balance };
}

const credit = (args) => applyMovement({ ...args, type: 'credit' });
const debit = (args) => applyMovement({ ...args, type: 'debit' });

// Send money from one wallet to another: debit sender, credit receiver.
// If the credit fails, the sender is refunded.
async function transfer({ fromUserId, toUserId, amount, description, idempotencyKey }) {
  if (fromUserId === toUserId) throw new WalletError('You cannot transfer to yourself');

  const receiver = await Wallet.findOne({ userId: toUserId });
  if (!receiver) throw new WalletError('Recipient wallet not found', 404);

  // Same user + same key = same transfer. A double click or a retry lands on the same references.
  const transferGroupId = `TRF-${fromUserId}-${idempotencyKey}`;

  const sent = await debit({
    userId: fromUserId, amount, source: 'transfer',
    reference: `${transferGroupId}-D`, transferGroupId,
    description: description || `Transfer to ${toUserId}`,
    metadata: { toUserId },
  });

  if (sent.replay) {
    // The key was used before. It must be for the very same transfer, otherwise it's a client mistake.
    if (sent.entry.amount !== amount || (sent.entry.metadata && sent.entry.metadata.toUserId !== toUserId)) {
      throw new WalletError('This Idempotency-Key was already used for a different transfer. Use a new key.', 409);
    }
    // The first attempt was already undone, so don't pay the receiver now.
    if (await findReplay(`${transferGroupId}-R`)) {
      throw new WalletError('Transfer failed and was reversed', 500);
    }
  }

  try {
    // Safe to run again on a replay: a reference that already exists is skipped.
    await credit({
      userId: toUserId, amount, source: 'transfer',
      reference: `${transferGroupId}-C`, transferGroupId,
      description: description || `Transfer from ${fromUserId}`,
    });
  } catch (err) {
    await credit({
      userId: fromUserId, amount, source: 'reversal',
      reference: `${transferGroupId}-R`, transferGroupId,
      description: 'Transfer failed, amount returned',
    });
    throw new WalletError('Transfer failed and was reversed', 500);
  }

  return { transferGroupId, senderBalance: sent.balance, replay: sent.replay };
}

// Undo an earlier debit (used by the Payment Service if an order fails after paying).
async function reverseDebit({ originalReference, description }) {
  const original = await LedgerEntry.findOne({ reference: originalReference, type: 'debit' });
  if (!original) throw new WalletError('Original debit not found', 404);

  return credit({
    userId: original.userId,
    amount: original.amount,
    source: 'reversal',
    reference: `${originalReference}-REV`,
    description: description || `Reversal of ${originalReference}`,
  });
}

async function getBalance(userId) {
  const wallet = await ensureWallet(userId);
  return withNaira({ balance: wallet.balance, currency: wallet.currency }, ['balance']);
}

async function getHistory(userId, page = 1, limit = 20) {
  const skip = (page - 1) * limit;
  const [entries, total] = await Promise.all([
    LedgerEntry.find({ userId }).sort({ createdAt: -1 }).skip(skip).limit(limit),
    LedgerEntry.countDocuments({ userId }),
  ]);
  return {
    entries: entries.map((e) => withNaira(e, ['amount', 'balanceBefore', 'balanceAfter'])),
    total, page, pages: Math.ceil(total / limit),
  };
}

module.exports = {
  WalletError, ensureWallet, credit, debit, transfer, reverseDebit, getBalance, getHistory, safePublish,
};
```

Why `applyMovement` is built this way:

- **A naive version reads, calculates, writes**: "read balance (₦5,000), subtract ₦4,000, write ₦1,000". If two requests for ₦4,000 arrive at the same instant, both read ₦5,000, both write ₦1,000, and ₦8,000 was spent from ₦5,000. Instead, we ask the database to do the subtraction **itself**, in one operation: `$inc` changes the balance, and the filter `balance: { $gte: amount }` means "only if there is enough". The database handles one at a time; the second request finds no wallet matching the filter and fails with "Insufficient balance".
- **No database transactions.** Mongo's multi-step transactions require a *replica set*, which a plain local MongoDB is not, so code using them crashes on a beginner's machine. The atomic filter plus an *undo* (if the ledger write fails, add the amount back) gives the safety we need here.
- **Idempotency.** If the same `reference` shows up twice, we return the earlier result without moving money again. If two copies race, the `unique` index on `reference` makes the second ledger write fail with error code `11000` (MongoDB's "duplicate key"); we put the balance back and report it as a replay.
- **`silent`.** Normally each movement publishes `wallet.credited` / `wallet.debited`. Withdrawals pass `silent: true` because they publish their own, more specific events.
- **`safePublish`.** Once money has moved, a failure to announce it must not make the request look like it failed.
- **Transfer** is two movements with linked references (`TRF-<userId>-<key>-D`, `-C`, `-R`). The reference is built from the **Idempotency-Key** the caller sends, not from the clock, so a double click or a retry produces the *same* references and the ledger refuses to move the money twice (the full story is in Part 14). If crediting the receiver fails, the sender is refunded with a `reversal`; and a retry never pays the receiver after a reversal.
- **`WalletError`** carries an HTTP status (400, 403, 404...) so the routes can answer correctly.

### Step 5: Withdrawals (manual payout for now)

A withdrawal means sending money from the platform to a real bank account. Automating that needs a payout API and a business account, which we are deliberately **not integrating yet**. So the service does the next best thing: it **holds the money immediately**, records the request, and returns a payload that tells a human exactly what to pay. An admin pays by hand, then marks it done.

`src/services/withdrawal.service.js`:

```javascript
const Withdrawal = require('../models/withdrawal.model');
const walletService = require('./wallet.service');
const { WalletError, safePublish, getBalance } = walletService;
const { money, formatNaira, withNaira } = require('../../../../shared/money');

const MIN_WITHDRAWAL_KOBO = 10000; // ₦100

function present(w) {
  return withNaira(w, ['amount']);
}

/**
 * User asks to withdraw. Automated bank payout is not integrated yet, so:
 *   1. the money is taken out of the wallet right away (so it can't be spent twice),
 *   2. a withdrawal record is saved with status "pending_manual",
 *   3. the response tells the caller a MANUAL payment is required.
 */
async function requestWithdrawal({ userId, amount, bank, narration, idempotencyKey }) {
  if (amount < MIN_WITHDRAWAL_KOBO) {
    throw new WalletError(`Minimum withdrawal is ${formatNaira(MIN_WITHDRAWAL_KOBO)}`);
  }

  // Same user + same key = same withdrawal, so a double click can't hold the money twice.
  const reference = `WDR-${userId}-${idempotencyKey}`;

  // Step 1: hold the money. Throws "Insufficient balance" if there isn't enough.
  const held = await walletService.debit({
    userId, amount, source: 'withdrawal', reference,
    description: `Withdrawal ${reference}`, silent: true,
  });

  if (held.replay) {
    if (held.entry.amount !== amount) {
      throw new WalletError('This Idempotency-Key was already used for a different withdrawal. Use a new key.', 409);
    }
    const existing = await Withdrawal.findOne({ reference });
    // The first request has taken the money but hasn't saved the record yet.
    if (!existing) throw new WalletError('This withdrawal is still being processed. Retry in a moment with the same key.', 409);
    return buildResponse(existing, await getBalance(userId), true);
  }

  // Step 2: record the request. If this fails, give the money back.
  let withdrawal;
  try {
    withdrawal = await Withdrawal.create({ userId, reference, amount, bank, narration });
  } catch (err) {
    await walletService.credit({
      userId, amount, source: 'reversal', reference: `${reference}-REV`,
      description: 'Withdrawal could not be recorded', silent: true,
    });
    throw err;
  }

  await safePublish('withdrawal.requested', {
    userId, reference, amount, bankName: bank.bankName, accountLast4: bank.accountNumber.slice(-4),
  });

  // Step 3: tell the caller what happens next.
  return buildResponse(withdrawal, await getBalance(userId), false);
}

// The same payload for a first request and for a repeated one (read back from the saved record).
function buildResponse(withdrawal, balance, replay) {
  const { reference, amount, bank, narration } = withdrawal;
  return {
    replay,
    withdrawal: present(withdrawal),
    manualPayment: {
      required: true,
      status: 'pending_manual',
      instruction: `Automated payout is not enabled yet. Operations must manually pay ${formatNaira(amount)} to the account below, then mark this withdrawal as paid.`,
      payTo: bank,
      amount: money(amount),
      paymentReference: reference,
      narration: narration || `PayPulse withdrawal ${reference}`,
      nextSteps: [
        `Pay ${formatNaira(amount)} to ${bank.accountName} (${bank.bankName}, ${bank.accountNumber}) using your bank app.`,
        `Then an admin calls PATCH /api/wallet/withdrawals/${reference}/complete with the bank's transfer reference.`,
        `If the payout cannot be made, an admin calls PATCH /api/wallet/withdrawals/${reference}/reject and the money returns to the wallet.`,
      ],
    },
    wallet: balance,
  };
}

async function listMyWithdrawals(userId, page = 1, limit = 20) {
  const skip = (page - 1) * limit;
  const [items, total] = await Promise.all([
    Withdrawal.find({ userId }).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Withdrawal.countDocuments({ userId }),
  ]);
  return { withdrawals: items.map(present), total, page, pages: Math.ceil(total / limit) };
}

// Admin: filter by status (default: everything waiting for a manual payout)
async function listForAdmin(status = 'pending_manual', page = 1, limit = 50) {
  const skip = (page - 1) * limit;
  const filter = status === 'all' ? {} : { status };
  const [items, total] = await Promise.all([
    Withdrawal.find(filter).sort({ createdAt: 1 }).skip(skip).limit(limit),
    Withdrawal.countDocuments(filter),
  ]);
  return { withdrawals: items.map(present), total, page, pages: Math.ceil(total / limit) };
}

// Admin: the manual payout was made.
async function markPaid({ reference, adminId, payoutReference, note }) {
  const w = await Withdrawal.findOneAndUpdate(
    { reference, status: 'pending_manual' },
    { status: 'paid', processedBy: adminId, processedAt: new Date(), payoutReference, note },
    { new: true }
  );
  if (!w) throw new WalletError('No pending withdrawal with that reference', 404);

  await safePublish('withdrawal.completed', {
    userId: w.userId, reference, amount: w.amount, payoutReference,
  });
  return present(w);
}

// Admin: the payout can't be made. Claim the request first (so "paid" and
// "rejected" can't both happen), then return the money.
async function reject({ reference, adminId, note }) {
  const w = await Withdrawal.findOneAndUpdate(
    { reference, status: 'pending_manual' },
    { status: 'rejected', processedBy: adminId, processedAt: new Date(), note },
    { new: true }
  );
  if (!w) throw new WalletError('No pending withdrawal with that reference', 404);

  try {
    await walletService.credit({
      userId: w.userId, amount: w.amount, source: 'reversal', reference: `${reference}-REV`,
      description: `Withdrawal ${reference} rejected`, silent: true,
    });
  } catch (err) {
    // Money was not returned: reopen the request so an admin can retry.
    await Withdrawal.updateOne({ reference }, { status: 'pending_manual', processedBy: null, processedAt: null });
    throw err;
  }

  await safePublish('withdrawal.rejected', {
    userId: w.userId, reference, amount: w.amount, note: note || '',
  });
  return present(w);
}

module.exports = { requestWithdrawal, listMyWithdrawals, listForAdmin, markPaid, reject, MIN_WITHDRAWAL_KOBO };
```

The lifecycle of a withdrawal:

1. **Request.** The money is debited *immediately* (so the user cannot spend it while waiting), a `Withdrawal` record is saved with status `pending_manual`, and `withdrawal.requested` is published. The response contains a `manualPayment` object: who to pay (`payTo`), how much (`amount` in kobo and naira via `money()`), a `paymentReference`, and plain-English `nextSteps`.
2. **Operator pays by hand** using a bank app.
3. **Admin marks it paid** (`complete`) with the bank's transfer reference, or **rejects** it, in which case the money goes back to the wallet.

Both admin actions *claim* the request first with `findOneAndUpdate({ status: 'pending_manual' })`. That way "paid" and "rejected" can never both happen, and clicking the button twice does nothing the second time (it answers "No pending withdrawal"). If a reject cannot return the money, the request is reopened so an admin can try again.

**Requesting is protected against double clicks too.** The withdrawal `reference` is `WDR-<userId>-<key>`, where the key is the `Idempotency-Key` header. Click twice with the same key and the second call finds the money already held, reads the saved record back, and returns the same payload with `"replay": true`. One request, one hold, one record. If the same key arrives with a *different* amount, that is a client bug, so it is refused with `409` rather than guessed at.

When you later integrate a payout API (for example Paystack Transfers), only the middle step changes: instead of an operator, the service calls the API. The record, the hold and the events stay the same.

### Step 6: The routes

`src/routes/wallet.routes.js`:

```javascript
const express = require('express');
const walletService = require('../services/wallet.service');
const withdrawalService = require('../services/withdrawal.service');
const { requireUser, requireAdmin, internalOnly, requireIdempotencyKey, validate, Joi } = require('../middleware/guards');
const { withNaira } = require('../../../../shared/money');

const router = express.Router();

// Turn any error into a JSON response with the right status code.
function fail(res, err) {
  const status = err.status || 500;
  if (status === 500) console.error('[Wallet] Unexpected error:', err);
  res.status(status).json({ success: false, message: status === 500 ? 'Internal error' : err.message });
}

const kobo = Joi.number().integer().min(1).required();

const transferSchema = Joi.object({
  toUserId: Joi.string().required(),
  amount: kobo,
  description: Joi.string().max(200).allow(''),
});

const withdrawSchema = Joi.object({
  amount: kobo,
  bankName: Joi.string().min(2).max(100).required(),
  accountNumber: Joi.string().pattern(/^\d{10}$/).required().messages({
    'string.pattern.base': 'accountNumber must be a 10-digit NUBAN',
  }),
  accountName: Joi.string().min(2).max(100).required(),
  narration: Joi.string().max(140).allow(''),
});

const internalDebitSchema = Joi.object({
  userId: Joi.string().required(),
  amount: kobo,
  reference: Joi.string().required(),
  source: Joi.string().valid('purchase').default('purchase'),
  description: Joi.string().max(200).allow(''),
});

const internalReverseSchema = Joi.object({
  originalReference: Joi.string().required(),
  description: Joi.string().max(200).allow(''),
}).unknown(true);

const processSchema = Joi.object({
  payoutReference: Joi.string().max(100).allow('', null),
  note: Joi.string().max(300).allow('', null),
});

// ─────────── User routes (gateway supplies x-user-id) ───────────

router.get('/balance', requireUser, async (req, res) => {
  try {
    res.json({ success: true, data: await walletService.getBalance(req.headers['x-user-id']) });
  } catch (err) { fail(res, err); }
});

router.get('/history', requireUser, async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 20, 1), 100);
    res.json({ success: true, data: await walletService.getHistory(req.headers['x-user-id'], page, limit) });
  } catch (err) { fail(res, err); }
});

router.post('/transfer', requireUser, requireIdempotencyKey, validate(transferSchema), async (req, res) => {
  try {
    const { toUserId, amount, description } = req.body;
    const result = await walletService.transfer({
      fromUserId: req.headers['x-user-id'], toUserId, amount, description, idempotencyKey: req.idempotencyKey,
    });
    res.json({
      success: true,
      message: result.replay ? 'Transfer already processed (duplicate request ignored)' : 'Transfer successful',
      data: withNaira(
        { transferGroupId: result.transferGroupId, amount, newBalance: result.senderBalance, replay: result.replay },
        ['amount', 'newBalance']
      ),
    });
  } catch (err) { fail(res, err); }
});

// Withdrawal: manual payout for now (see withdrawal.service.js)
router.post('/withdraw', requireUser, requireIdempotencyKey, validate(withdrawSchema), async (req, res) => {
  try {
    const { amount, bankName, accountNumber, accountName, narration } = req.body;
    const data = await withdrawalService.requestWithdrawal({
      userId: req.headers['x-user-id'],
      amount,
      bank: { bankName, accountNumber, accountName },
      narration,
      idempotencyKey: req.idempotencyKey,
    });
    res.status(202).json({
      success: true,
      message: 'Withdrawal request received. Automated payout is not enabled yet, so it will be paid out manually.',
      data,
    });
  } catch (err) { fail(res, err); }
});

router.get('/withdrawals', requireUser, async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 20, 1), 100);
    res.json({ success: true, data: await withdrawalService.listMyWithdrawals(req.headers['x-user-id'], page, limit) });
  } catch (err) { fail(res, err); }
});

// ─────────── Admin routes (role must be "admin") ───────────

router.get('/admin/withdrawals', requireUser, requireAdmin, async (req, res) => {
  try {
    const status = ['pending_manual', 'paid', 'rejected', 'all'].includes(req.query.status) ? req.query.status : 'pending_manual';
    res.json({ success: true, data: await withdrawalService.listForAdmin(status, parseInt(req.query.page) || 1) });
  } catch (err) { fail(res, err); }
});

router.patch('/withdrawals/:reference/complete', requireUser, requireAdmin, validate(processSchema), async (req, res) => {
  try {
    const data = await withdrawalService.markPaid({
      reference: req.params.reference, adminId: req.headers['x-user-id'], ...req.body,
    });
    res.json({ success: true, message: 'Withdrawal marked as paid', data });
  } catch (err) { fail(res, err); }
});

router.patch('/withdrawals/:reference/reject', requireUser, requireAdmin, validate(processSchema), async (req, res) => {
  try {
    const data = await withdrawalService.reject({
      reference: req.params.reference, adminId: req.headers['x-user-id'], note: req.body.note,
    });
    res.json({ success: true, message: 'Withdrawal rejected and the money returned to the wallet', data });
  } catch (err) { fail(res, err); }
});

// ─────────── Internal routes (service-to-service, never exposed by the gateway) ───────────

router.post('/internal/debit', internalOnly, validate(internalDebitSchema), async (req, res) => {
  try {
    const { userId, amount, reference, source, description } = req.body;
    const result = await walletService.debit({ userId, amount, source, reference, description });
    res.json({
      success: true,
      message: result.replay ? 'Already processed (idempotent replay)' : 'Debit successful',
      data: withNaira({ reference, amount, balance: result.balance, replay: result.replay }, ['amount', 'balance']),
    });
  } catch (err) { fail(res, err); }
});

router.post('/internal/reverse', internalOnly, validate(internalReverseSchema), async (req, res) => {
  try {
    const result = await walletService.reverseDebit(req.body);
    res.json({
      success: true,
      message: result.replay ? 'Already reversed (idempotent replay)' : 'Reversal successful',
      data: withNaira({ balance: result.balance, replay: result.replay }, ['balance']),
    });
  } catch (err) { fail(res, err); }
});

module.exports = router;
```

The wallet's routes at a glance:

| Route | Who | What it does |
| --- | --- | --- |
| `GET /api/wallet/balance` | user | Balance in kobo and naira (creates the wallet if missing) |
| `GET /api/wallet/history` | user | Ledger entries, newest first, paginated |
| `POST /api/wallet/transfer` | user | Send money to another user's wallet |
| `POST /api/wallet/withdraw` | user | Request a withdrawal; returns the `manualPayment` payload (HTTP 202) |
| `GET /api/wallet/withdrawals` | user | My withdrawal requests |
| `GET /api/wallet/admin/withdrawals` | admin | Requests by status (default `pending_manual`) |
| `PATCH /api/wallet/withdrawals/:reference/complete` | admin | Mark paid, with the bank's transfer reference |
| `PATCH /api/wallet/withdrawals/:reference/reject` | admin | Reject; money returns to the wallet |
| `POST /api/wallet/internal/debit` | other services | Take money for a purchase (idempotent) |
| `POST /api/wallet/internal/reverse` | other services | Undo an earlier debit |

The withdrawal is answered with HTTP **202 Accepted**, which means "received, not finished": exactly the truth for a payout that still needs a human. The account number is validated as a 10-digit NUBAN (the standard Nigerian bank account number). Note that the two admin `PATCH` routes live under `/withdrawals/...` (no `/admin` in their path) but still require `requireAdmin`.

### Step 7: The Kafka consumers

The wallet *listens* to two topics. `src/consumers/wallet.consumers.js`:

```javascript
const { subscribe } = require('../../../../shared/eventBus');
const { TOPICS } = require('../../../../shared/topics');
const walletService = require('../services/wallet.service');

// Kafka messages are handled "at least once", and eventBus drops a message whose
// handler throws. So we retry a few times before giving up. The ledger's unique
// `reference` makes retries safe: money can never be credited twice.
async function withRetry(label, fn, attempts = 4) {
  for (let i = 1; i <= attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      console.error(`[Wallet Consumer] ${label} failed (attempt ${i}/${attempts}): ${err.message}`);
      if (i === attempts) {
        // A real system would publish to a "dead letter" topic and alert someone.
        console.error(`[Wallet Consumer] GIVING UP on ${label}. Needs manual reconciliation.`);
        return;
      }
      await new Promise((r) => setTimeout(r, 500 * i));
    }
  }
}

async function startConsumers() {
  // A new user signed up -> give them a wallet.
  // (Each subscription gets its own group id: one consumer group per topic.)
  await subscribe('wallet-service', 'wallet-service-auth', TOPICS.AUTH, async ({ event, data }) => {
    if (event !== 'user.registered') return;
    await withRetry(`create wallet for ${data.userId}`, () => walletService.ensureWallet(data.userId));
    console.log(`[Wallet Consumer] Wallet ready for user ${data.userId}`);
  });

  // A payment succeeded -> if it was a wallet top-up, credit the wallet.
  // Wallet-paid orders also publish payment.succeeded; those must NOT be credited.
  await subscribe('wallet-service', 'wallet-service-payments', TOPICS.PAYMENTS, async ({ event, data }) => {
    if (event !== 'payment.succeeded' || data.purpose !== 'wallet_funding') return;

    await withRetry(`credit funding ${data.reference}`, async () => {
      const result = await walletService.credit({
        userId: data.userId,
        amount: data.amount,
        source: 'funding',
        reference: `FUND-${data.reference}`,
        description: 'Wallet funding',
        metadata: { paymentReference: data.reference, channel: data.channel },
      });
      console.log(result.replay
        ? `[Wallet Consumer] ${data.reference} already credited, skipped`
        : `[Wallet Consumer] Credited ${data.amount} kobo to ${data.userId}. Balance: ${result.balance}`);
    });
  });

  console.log('[Wallet Consumer] Subscribed to auth-events and payment-events');
}

module.exports = { startConsumers };
```

Pay attention to three details:

- **The handler signature.** `subscribe` (Part 5) calls your handler with the parsed message `{ event, data, timestamp }`, so we destructure `({ event, data })`. The data fields come from the *publisher*: `payment.succeeded` carries `userId`, `amount`, `reference`, `purpose`...
- **Only `wallet_funding` is credited.** A payment made *from* the wallet also publishes `payment.succeeded` (so the Notification Service can tell the user). If the wallet credited those too, paying ₦2,000 from your wallet would give you ₦2,000 back. The `data.purpose !== 'wallet_funding'` check prevents that.
- **`withRetry`.** Because the helper swallows handler errors, a temporary failure (say MongoDB hiccups) would silently lose the top-up. We retry up to 4 times with growing delays. Retrying is safe because the credit uses `FUND-<payment reference>` as its ledger `reference`: if a retry (or a duplicate Kafka delivery) happens after the credit already went through, the ledger recognizes the reference and moves no money. After the final failure we log loudly; a production system would also publish to a "dead letter" topic and raise an alert.

### Step 8: The server entry point

`src/index.js`:

```javascript
const express = require('express');
const mongoose = require('mongoose');
const swaggerUi = require('swagger-ui-express');
const env = require('./config/env');
const walletRoutes = require('./routes/wallet.routes');
const openapi = require('./docs/openapi');
const requestLogger = require('../../../shared/requestLogger');
const { connectProducer } = require('../../../shared/eventBus');
const { startConsumers } = require('./consumers/wallet.consumers');

const app = express();
app.use(express.json());
app.use(requestLogger('wallet-service'));

app.get('/health', (req, res) => res.json({ status: 'ok', service: 'wallet-service' }));
app.get('/openapi.json', (req, res) => res.json(openapi));
app.use('/docs', swaggerUi.serve, swaggerUi.setup(openapi, { swaggerOptions: { persistAuthorization: true } }));
app.use('/api/wallet', walletRoutes);

async function start() {
  try {
    await mongoose.connect(env.MONGO_URI);
    console.log('Wallet Service connected to MongoDB');

    await connectProducer('wallet-service');
    await startConsumers();

    app.listen(env.PORT, () => {
      console.log(`Wallet Service running on port ${env.PORT}  (docs: http://localhost:${env.PORT}/docs)`);
    });
  } catch (err) {
    console.error('Failed to start Wallet Service:', err.message);
    process.exit(1);
  }
}

if (require.main === module) start();

module.exports = app;
```

The Swagger description `src/docs/openapi.js` follows the same pattern as the Auth Service (it is in the project; Part 12 explains how to write it). Run the service with `npm run dev`. You should see `Wallet Service connected to MongoDB`, `Subscribed to auth-events` / `payment-events` lines and `Wallet Service running on port 4003`.

### What You Learned in This Part

- **Let the database do the check-and-change** in one atomic operation, instead of read-then-write.
- **A ledger plus unique references** gives you history and safe retries (idempotency).
- **Hold first, pay later** for anything that cannot be automated yet: debit immediately, keep a record, expose admin actions.
- **Consumers must be defensive**: filter on the event *and* its details, retry, and make the work repeatable.

## Part 9: Building the Notification Service

The Notification Service **tells users what happened**: a welcome email, the verification code, "your wallet was funded", "you received ₦5,000", "your withdrawal was paid". It is almost purely **event-driven**: it listens to the three Kafka topics and sends emails. Nobody calls it to send mail, and it never calls another service. Port **4004**, database `paypulse-notification`.

This is the service that shows the benefit of Kafka most clearly. The Auth Service has no idea email exists; it just announces `otp.requested`. You could add an SMS service tomorrow that also listens to `otp.requested`, without changing a single line in Auth.

### Step 1: package.json, .env.example and config

```json
{
  "name": "paypulse-notification-service",
  "version": "1.0.0",
  "description": "PayPulse Notification Service",
  "main": "src/index.js",
  "scripts": {
    "start": "node src/index.js",
    "dev": "nodemon src/index.js"
  },
  "dependencies": {
    "dotenv": "^16.3.1",
    "express": "^4.18.2",
    "mongoose": "^8.0.3",
    "nodemailer": "^6.9.7",
    "swagger-ui-express": "^5.0.1"
  },
  "devDependencies": {
    "nodemon": "^3.0.2"
  }
}
```

`nodemailer` is the library that sends email. Run `npm install` and create `.env`:

```bash
PORT=4004
MONGO_URI=mongodb://localhost:27017/paypulse-notification
KAFKA_BROKER=localhost:9092
# Leave these empty in development (an Ethereal test inbox is created for you)
SMTP_HOST=smtp.ethereal.email
SMTP_PORT=587
SMTP_USER=
SMTP_PASS=
EMAIL_FROM=PayPulse <noreply@paypulse.test>
```

`src/config/env.js`:

```javascript
require('dotenv').config();

module.exports = {
  PORT: process.env.PORT || 4004,
  MONGO_URI: process.env.MONGO_URI || 'mongodb://localhost:27017/paypulse-notification',
  KAFKA_BROKER: process.env.KAFKA_BROKER || 'localhost:9092',

  // Leave SMTP_USER / SMTP_PASS empty in development: an Ethereal test inbox is
  // created automatically and a preview link for every email is printed in this terminal.
  SMTP_HOST: process.env.SMTP_HOST || 'smtp.ethereal.email',
  SMTP_PORT: parseInt(process.env.SMTP_PORT) || 587,
  SMTP_USER: process.env.SMTP_USER || '',
  SMTP_PASS: process.env.SMTP_PASS || '',
  EMAIL_FROM: process.env.EMAIL_FROM || 'PayPulse <noreply@paypulse.test>',
};
```

### Step 2: The two models

**Contact** — a local copy of the few user details this service needs. `src/models/contact.model.js`:

```javascript
const mongoose = require('mongoose');

// Contact is a "read model": a local copy of the user details this service needs.
// It never calls the Auth Service. It learns about users from Kafka (user.registered).
const contactSchema = new mongoose.Schema({
  userId:    { type: String, required: true, unique: true },
  email:     { type: String, required: true },
  firstName: { type: String, default: '' },
  lastName:  { type: String, default: '' },
  phone:     { type: String, default: '' },
}, { timestamps: true });

module.exports = mongoose.model('Contact', contactSchema);
```

This is the **database-per-service** rule from Part 1 in action. To email a user, we need their email address, but it lives in the Auth Service's database, which we may not read. So whenever Auth announces `user.registered`, we keep our own small copy (a **read model**). No call to Auth is ever needed, and if Auth is down, emails still go out.

**Notification** — a log of what we sent. `src/models/notification.model.js`:

```javascript
const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema({
  userId:    { type: String, required: true, index: true },
  channel:   { type: String, enum: ['email', 'sms', 'push'], default: 'email' },
  subject:   { type: String, default: '' },
  body:      { type: String, required: true },
  status:    { type: String, enum: ['pending', 'sent', 'failed'], default: 'pending' },
  dedupeKey: { type: String, unique: true, sparse: true },
  // dedupeKey prevents the same notification from being sent twice.
  // Example: "wallet.credited-PAY-ref123" — if this key already exists,
  // the notification is skipped (idempotent).
  errorMessage: { type: String },
  sentAt:    { type: Date },
}, { timestamps: true });

module.exports = mongoose.model('Notification', notificationSchema);
```

`dedupeKey` is the same idempotency idea as the wallet's `reference`: Kafka may deliver an event twice, but the unique key means the second delivery creates no second email.

### Step 3: The email client

`src/utils/emailClient.js` hides how email is actually sent:

```javascript
const nodemailer = require('nodemailer');
const env = require('../config/env');

let transporters = null; // list of transporters to try, in order
let smtpDownUntil = 0;   // after a total failure, skip SMTP for a while so emails don't each wait ~16s

// Turn the HTML body into readable text for the terminal
function toText(html) {
  return String(html).replace(/<\/(p|h\d|div|li)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/\n{2,}/g, '\n').trim();
}

// In development there is no real mail server, so we use Ethereal: a fake inbox that
// catches emails (nothing is delivered). Some networks block its SMTP port 587, so we
// try 587 first and then 465. If neither works, sendEmail() prints the email in the terminal.
async function getTransporters() {
  if (transporters) return transporters;

  const timeouts = { connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 15000 };

  // Production / your own SMTP server
  if (env.SMTP_USER && env.SMTP_PASS) {
    transporters = [nodemailer.createTransport({
      host: env.SMTP_HOST, port: env.SMTP_PORT, secure: env.SMTP_PORT === 465,
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASS }, ...timeouts,
    })];
    return transporters;
  }

  console.log('[Email Client] No SMTP credentials set: creating an Ethereal test inbox...');
  const account = await nodemailer.createTestAccount();
  console.log(`[Email Client] Ethereal inbox: ${account.user}  (view mail at https://ethereal.email/login)`);
  const auth = { user: account.user, pass: account.pass };
  transporters = [
    nodemailer.createTransport({ host: 'smtp.ethereal.email', port: 587, secure: false, auth, ...timeouts }),
    nodemailer.createTransport({ host: 'smtp.ethereal.email', port: 465, secure: true, auth, ...timeouts }),
  ];
  return transporters;
}

async function sendEmail({ to, subject, body }) {
  const developmentMode = !(env.SMTP_USER && env.SMTP_PASS);
  let lastError;

  try {
    if (developmentMode && Date.now() < smtpDownUntil) throw new Error('SMTP skipped (recent failure)');
    for (const mailer of await getTransporters()) {
      try {
        const info = await mailer.sendMail({ from: env.EMAIL_FROM, to, subject, html: body });
        const preview = nodemailer.getTestMessageUrl(info);
        if (preview) console.log(`[Email Client] Preview URL: ${preview}`);
        return info;
      } catch (err) {
        lastError = err;
        console.error(`[Email Client] SMTP attempt failed: ${err.message}`);
      }
    }
  } catch (err) {
    lastError = err; // could not even create the Ethereal inbox (no internet?)
    transporters = null; // try again next time
    console.error(`[Email Client] ${err.message}`);
  }

  if (developmentMode) {
    if (Date.now() >= smtpDownUntil) smtpDownUntil = Date.now() + 5 * 60 * 1000;
    // Dev fallback: show the email right here so you can still read OTPs and amounts.
    console.log('\n[Email Client] Could not reach any mail server, so here is the email instead:');
    console.log('------------------------------------------------------------');
    console.log(`To:      ${to}\nSubject: ${subject}\n\n${toText(body)}`);
    console.log('------------------------------------------------------------\n');
    return { printedToConsole: true };
  }
  throw lastError;
}

module.exports = { sendEmail };
```

**Ethereal** is a free fake mail server for developers. With no SMTP settings, the service creates a throwaway Ethereal account by itself (this needs internet access) and, for every email, prints a **Preview URL** in the terminal. Open it in your browser to read the email as the user would. Nothing is delivered to a real inbox, which is exactly what you want while developing. In production you fill in `SMTP_USER` / `SMTP_PASS` for a real provider.

**When Ethereal is unreachable.** Many networks (offices, some home and mobile connections) block outgoing SMTP on port 587, and then every email fails with `connect ETIMEDOUT` after a long wait. The code above handles this in three layers, which is a good pattern for any unreliable outside service: (1) it tries a second port (465); (2) if both fail, in development mode it **prints the whole email in the terminal**, so you can still read the OTP code or the amount and keep testing; (3) after a total failure it skips SMTP for five minutes (`smtpDownUntil`), so the next emails appear instantly instead of each waiting 16 seconds. In production (real `SMTP_USER` set) the fallback is switched off on purpose: a failure throws, the notification is marked `failed`, and you find out, instead of silently losing a customer's email.

### Step 4: The notification logic

`src/services/notification.service.js`:

```javascript
const Notification = require('../models/notification.model');
const Contact = require('../models/contact.model');
const { sendEmail } = require('../utils/emailClient');

async function upsertContact({ userId, email, firstName, lastName, phone }) {
  const fields = { email };
  if (firstName !== undefined) fields.firstName = firstName;
  if (lastName !== undefined) fields.lastName = lastName;
  if (phone !== undefined && phone !== null) fields.phone = phone;
  return Contact.findOneAndUpdate({ userId }, { $set: fields }, { upsert: true, new: true });
}

async function getContact(userId) {
  return Contact.findOne({ userId });
}

// Create + send one notification. `dedupeKey` makes it idempotent: the same event
// delivered twice produces ONE email.
async function notify({ userId, channel = 'email', subject, body, dedupeKey }) {
  let notification;
  try {
    notification = await Notification.create({ userId, channel, subject, body, dedupeKey, status: 'pending' });
  } catch (err) {
    if (err.code === 11000) {
      console.log(`[Notification] Duplicate skipped: ${dedupeKey}`);
      return null;
    }
    throw err;
  }

  try {
    if (channel === 'email') {
      const contact = await getContact(userId);
      if (!contact) throw new Error(`No contact stored for user ${userId}`);
      await sendEmail({ to: contact.email, subject, body });
    }
    notification.status = 'sent';
    notification.sentAt = new Date();
    await notification.save();
    console.log(`[Notification] Sent ${channel} to ${userId}: ${subject}`);
  } catch (err) {
    notification.status = 'failed';
    notification.errorMessage = err.message;
    await notification.save();
    console.error(`[Notification] Failed for ${userId}: ${err.message}`);
  }
  return notification;
}

async function listForUser(userId, page = 1, limit = 20) {
  const skip = (page - 1) * limit;
  const [items, total] = await Promise.all([
    Notification.find({ userId }).select('-body').sort({ createdAt: -1 }).skip(skip).limit(limit),
    Notification.countDocuments({ userId }),
  ]);
  return { notifications: items, total, page, pages: Math.ceil(total / limit) };
}

module.exports = { upsertContact, getContact, notify, listForUser };
```

What `notify` does, in order: (1) save a `pending` record, using the `dedupeKey`: if that key already exists, MongoDB raises duplicate-key error `11000` and we stop, so a duplicate event sends no second email; (2) look up the user's email in our `Contact` copy; (3) send; (4) mark `sent` or `failed` (with the error). A failed email never throws, so one bad address cannot block the other events. One consequence worth knowing: **a user who registered before this service was running has no contact record**, so mails for them are logged as failed with "No contact stored". Start the Notification Service before you register test users.

### Step 5: The consumers

`src/consumers/notification.consumers.js` maps events to emails:

```javascript
const { subscribe } = require('../../../../shared/eventBus');
const { TOPICS } = require('../../../../shared/topics');
const { formatNaira } = require('../../../../shared/money');
const { upsertContact, notify } = require('../services/notification.service');

async function startConsumers() {
  // ── auth-events: remember the user's email, send welcome mail + OTP ──
  await subscribe('notification-service', 'notification-service-auth', TOPICS.AUTH, async ({ event, data }) => {
    if (event === 'user.registered') {
      await upsertContact(data);
      await notify({
        userId: data.userId,
        subject: 'Welcome to PayPulse!',
        body: `<h2>Welcome, ${data.firstName || 'there'}!</h2>
               <p>Your account is ready. Fund your wallet to start sending money.</p>`,
        dedupeKey: `welcome-${data.userId}`,
      });
    }

    if (event === 'otp.requested') {
      await upsertContact({ userId: data.userId, email: data.email, firstName: data.firstName });
      await notify({
        userId: data.userId,
        subject: 'Your PayPulse verification code',
        body: `<h2>Verification code</h2>
               <p>Your code is <strong style="font-size:24px">${data.otp}</strong></p>
               <p>It expires in 10 minutes.</p>`,
        dedupeKey: `otp-${data.userId}-${data.otp}`,
      });
    }
  });

  // ── payment-events: confirm money received ──
  await subscribe('notification-service', 'notification-service-payments', TOPICS.PAYMENTS, async ({ event, data }) => {
    if (event !== 'payment.succeeded') return;
    const amount = formatNaira(data.amount);
    const funding = data.purpose === 'wallet_funding';

    await notify({
      userId: data.userId,
      subject: funding ? `Wallet funded: ${amount}` : `Payment successful: ${amount}`,
      body: `<h2>${funding ? 'Your wallet has been funded' : 'Payment successful'}</h2>
             <p>Amount: <strong>${amount}</strong></p>
             <p>Reference: ${data.reference}</p>`,
      dedupeKey: `payment-${data.reference}`,
    });
  });

  // ── wallet-events: transfers and withdrawals ──
  await subscribe('notification-service', 'notification-service-wallet', TOPICS.WALLET, async ({ event, data }) => {
    const amount = data.amount !== undefined ? formatNaira(data.amount) : '';

    // Funding is already covered by payment.succeeded, so skip it here.
    if (event === 'wallet.credited' && data.source === 'transfer') {
      await notify({
        userId: data.userId,
        subject: `You received ${amount}`,
        body: `<h2>Money received</h2><p>${amount} was added to your wallet.</p>
               <p>New balance: ${formatNaira(data.balance)}</p>`,
        dedupeKey: `credit-${data.reference}`,
      });
    }

    if (event === 'wallet.debited' && data.source === 'transfer') {
      await notify({
        userId: data.userId,
        subject: `You sent ${amount}`,
        body: `<h2>Transfer sent</h2><p>${amount} left your wallet.</p>
               <p>New balance: ${formatNaira(data.balance)}</p>`,
        dedupeKey: `debit-${data.reference}`,
      });
    }

    if (event === 'withdrawal.requested') {
      await notify({
        userId: data.userId,
        subject: `Withdrawal requested: ${amount}`,
        body: `<h2>We received your withdrawal request</h2>
               <p>${amount} to ${data.bankName} account ending ${data.accountLast4}.</p>
               <p>Payouts are processed manually for now. Reference: ${data.reference}</p>`,
        dedupeKey: `wd-requested-${data.reference}`,
      });
    }

    if (event === 'withdrawal.completed') {
      await notify({
        userId: data.userId,
        subject: `Withdrawal paid: ${amount}`,
        body: `<h2>Your withdrawal has been paid</h2><p>${amount} was sent to your bank.</p>
               <p>Reference: ${data.reference}</p>`,
        dedupeKey: `wd-completed-${data.reference}`,
      });
    }

    if (event === 'withdrawal.rejected') {
      await notify({
        userId: data.userId,
        subject: `Withdrawal rejected: ${amount}`,
        body: `<h2>Your withdrawal could not be processed</h2>
               <p>${amount} has been returned to your wallet.</p>
               ${data.note ? `<p>Reason: ${data.note}</p>` : ''}<p>Reference: ${data.reference}</p>`,
        dedupeKey: `wd-rejected-${data.reference}`,
      });
    }
  });

  console.log('[Notification Consumer] Subscribed to auth, payment and wallet events');
}

module.exports = { startConsumers };
```

Notice how the amounts arrive from Kafka in **kobo** and are turned into naira text with `formatNaira` (Part 4) only at the very last moment, when writing the human-readable email. Notice also the care taken to avoid double emails: a wallet top-up produces *both* a `payment.succeeded` event and a `wallet.credited` event, so we only email on the payment one (`source === 'transfer'` filters the wallet events).

Each `subscribe` call gets its own consumer group (`notification-service-auth`, `-payments`, `-wallet`), as explained in Part 5. The Notification Service never publishes, so it does not call `connectProducer`.

### Step 6: The server entry point

`src/index.js`:

```javascript
const express = require('express');
const mongoose = require('mongoose');
const swaggerUi = require('swagger-ui-express');
const env = require('./config/env');
const openapi = require('./docs/openapi');
const requestLogger = require('../../../shared/requestLogger');
const { startConsumers } = require('./consumers/notification.consumers');
const { listForUser } = require('./services/notification.service');

const app = express();
app.use(express.json());
app.use(requestLogger('notification-service'));

app.get('/health', (req, res) => res.json({ status: 'ok', service: 'notification-service' }));
app.get('/openapi.json', (req, res) => res.json(openapi));
app.use('/docs', swaggerUi.serve, swaggerUi.setup(openapi, { swaggerOptions: { persistAuthorization: true } }));

// See the notifications that were sent to me
app.get('/api/notifications', async (req, res) => {
  const userId = req.headers['x-user-id'];
  if (!userId) return res.status(401).json({ success: false, message: 'Missing user identity' });
  try {
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 20, 1), 100);
    res.json({ success: true, data: await listForUser(userId, page, limit) });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Internal error' });
  }
});

async function start() {
  try {
    await mongoose.connect(env.MONGO_URI);
    console.log('Notification Service connected to MongoDB');

    await startConsumers();

    app.listen(env.PORT, () => {
      console.log(`Notification Service running on port ${env.PORT}  (docs: http://localhost:${env.PORT}/docs)`);
    });
  } catch (err) {
    console.error('Failed to start Notification Service:', err.message);
    process.exit(1);
  }
}

if (require.main === module) start();

module.exports = app;
```

Its only HTTP endpoint is `GET /api/notifications` ("what have I been sent?"). Everything else happens through Kafka. The Swagger description is in `src/docs/openapi.js` (same pattern as before). Start it with `npm run dev`; you should see `Notification Service connected to MongoDB`, the subscription lines and `Notification Service running on port 4004`.

### What You Learned in This Part

- A service can be **entirely event-driven**: it reacts to what others announce and has no knowledge of them.
- A **read model** (the local `Contact` copy) lets a service work without calling another service's database or API.
- **Deduplication keys** make "at least once" delivery safe.
- Convert units only at the edge: money flows as kobo, and becomes naira text only for humans.

## Part 10: Building the API Gateway

The API Gateway is the **single front door** (port **4000**). Clients only ever talk to it; the four services stay hidden behind it. It has no database and no business logic. Its job is everything that should happen *before* a request reaches a service:

1. **Request correlation**: give every request an id and pass it everywhere.
2. **Security headers and CORS**: tell browsers what is allowed.
3. **Strip spoofed identity headers**: delete any `x-user-id` etc. a client tries to send.
4. **Rate limiting**: slow down floods and password-guessers.
5. **Block internal paths**: refuse `/internal/...` from the outside.
6. **Authentication at the edge**: check the JWT once, then tell services who the user is.
7. **Routing and load balancing**: send `/api/wallet/...` to a Wallet Service instance.
8. **Timeout and circuit breaker**: do not hang forever on, or keep hammering, a sick service.
9. **Aggregated health** and **merged Swagger docs**.

The order matters, and `index.js` (Step 12) shows it. We build the pieces first.

### Step 1: package.json and .env.example

```json
{
  "name": "paypulse-api-gateway",
  "version": "1.0.0",
  "description": "PayPulse API Gateway",
  "main": "src/index.js",
  "scripts": {
    "start": "node src/index.js",
    "dev": "nodemon src/index.js"
  },
  "dependencies": {
    "cors": "^2.8.5",
    "dotenv": "^16.3.1",
    "express": "^4.18.2",
    "express-rate-limit": "^7.1.5",
    "helmet": "^7.1.0",
    "http-proxy-middleware": "^2.0.6",
    "jsonwebtoken": "^9.0.2",
    "swagger-ui-express": "^5.0.1"
  },
  "devDependencies": {
    "nodemon": "^3.0.2"
  }
}
```

- `http-proxy-middleware` does the actual forwarding of requests.
- `express-rate-limit` counts requests per client.
- `helmet` adds standard security headers; `cors` handles cross-origin rules.
- `jsonwebtoken` verifies the tokens the Auth Service signs.

Note that the gateway has **no body parser** (`express.json()`): it forwards the raw request stream untouched. Parsing and re-serializing would alter the bytes, which would break Paystack's webhook signature (Part 7).

Run `npm install`, then create `.env`:

```bash
PORT=4000
# MUST be the same value as JWT_SECRET in the Auth Service
JWT_SECRET=your-secret-key-change-in-production

CORS_ORIGINS=http://localhost:3000
# Set to 1 when the gateway sits behind ngrok or a load balancer (so rate limiting sees the real client IP)
TRUST_PROXY=false

# One URL per service. Give several, comma-separated, to load balance across instances:
#   WALLET_SERVICE_URL=http://localhost:4003,http://localhost:5003
AUTH_SERVICE_URL=http://localhost:4001
PAYMENT_SERVICE_URL=http://localhost:4002
WALLET_SERVICE_URL=http://localhost:4003
NOTIFICATION_SERVICE_URL=http://localhost:4004

REQUEST_TIMEOUT_MS=15000
RATE_LIMIT_MAX=300
AUTH_RATE_LIMIT_MAX=20
BREAKER_FAILURES=5
BREAKER_COOLDOWN_MS=30000
```

### Step 2: Configuration

`src/config/env.js` also describes the **routing table**: which URL prefix goes to which service (and to which instances):

```javascript
require('dotenv').config();

// "http://a:4001,http://b:4001" -> ["http://a:4001", "http://b:4001"]
const list = (value, fallback) =>
  (value || fallback).split(',').map((s) => s.trim()).filter(Boolean);

module.exports = {
  PORT: process.env.PORT || 4000,
  JWT_SECRET: process.env.JWT_SECRET || 'your-secret-key-change-in-production', // same value as the Auth Service
  CORS_ORIGINS: list(process.env.CORS_ORIGINS, 'http://localhost:3000'),
  TRUST_PROXY: process.env.TRUST_PROXY || 'false', // set to 1 when behind ngrok / a load balancer

  REQUEST_TIMEOUT_MS: parseInt(process.env.REQUEST_TIMEOUT_MS) || 15000,
  RATE_LIMIT_MAX: parseInt(process.env.RATE_LIMIT_MAX) || 300,           // per IP per 15 min
  AUTH_RATE_LIMIT_MAX: parseInt(process.env.AUTH_RATE_LIMIT_MAX) || 20,  // login/register/otp per IP per 15 min

  BREAKER_FAILURES: parseInt(process.env.BREAKER_FAILURES) || 5,         // failures before the circuit opens
  BREAKER_COOLDOWN_MS: parseInt(process.env.BREAKER_COOLDOWN_MS) || 30000,

  // Each service can have several instances: comma-separated URLs are load balanced.
  services: {
    auth:          { prefix: '/api/auth',          targets: list(process.env.AUTH_SERVICE_URL,         'http://localhost:4001') },
    payments:      { prefix: '/api/payments',      targets: list(process.env.PAYMENT_SERVICE_URL,      'http://localhost:4002') },
    wallet:        { prefix: '/api/wallet',        targets: list(process.env.WALLET_SERVICE_URL,       'http://localhost:4003') },
    notifications: { prefix: '/api/notifications', targets: list(process.env.NOTIFICATION_SERVICE_URL, 'http://localhost:4004') },
  },
};
```

To add a fifth service, you add one line to `services`. To run two copies of the Wallet Service, you list two URLs separated by a comma.

### Step 3: The circuit breaker

Think of the circuit breaker in your house. If something draws too much power, the breaker trips and cuts the circuit so the wiring does not burn. A software circuit breaker does the same for a failing service. Without one, when the Wallet Service hangs, every request waits 15 seconds, waiting requests pile up, and the gateway itself starts to struggle. With one, after a few failures the gateway **stops trying** for a while and instantly answers "temporarily unavailable". It has three states:

- **Closed** — normal. Requests flow; failures are counted.
- **Open** — too many failures in a row. Requests are rejected immediately for a cooldown period.
- **Half-open** — the cooldown is over, so *one* test request is let through. If it works, the breaker closes; if it fails, it opens again.

`src/lib/circuitBreaker.js`:

```javascript
// A circuit breaker protects a failing service (and the gateway) from piling up doomed requests.
//
//   CLOSED     normal. Requests flow. Failures are counted.
//   OPEN       too many failures in a row. Requests are rejected instantly (503) for a cooldown.
//   HALF-OPEN  cooldown over. ONE probe request is let through.
//                 probe works  -> CLOSED again
//                 probe fails  -> OPEN again
//
// One breaker state is kept per upstream URL, so one bad instance doesn't block healthy ones.
class CircuitBreaker {
  constructor({ failureThreshold, cooldownMs }) {
    this.failureThreshold = failureThreshold;
    this.cooldownMs = cooldownMs;
    this.targets = new Map();
  }

  _get(target) {
    if (!this.targets.has(target)) {
      this.targets.set(target, { failures: 0, openedAt: null, probeAt: null });
    }
    return this.targets.get(target);
  }

  state(target) {
    const s = this._get(target);
    if (!s.openedAt) return 'closed';
    return Date.now() - s.openedAt >= this.cooldownMs ? 'half-open' : 'open';
  }

  // May a request be sent to this target right now?
  canRequest(target) {
    const s = this._get(target);
    if (!s.openedAt) return true;
    if (Date.now() - s.openedAt < this.cooldownMs) return false;
    // half-open: allow a single probe at a time (a lost probe expires after one more cooldown)
    if (!s.probeAt || Date.now() - s.probeAt >= this.cooldownMs) {
      s.probeAt = Date.now();
      return true;
    }
    return false;
  }

  success(target) {
    const s = this._get(target);
    s.failures = 0;
    s.openedAt = null;
    s.probeAt = null;
  }

  failure(target) {
    const s = this._get(target);
    s.failures += 1;
    s.probeAt = null;
    if (s.openedAt || s.failures >= this.failureThreshold) {
      s.openedAt = Date.now();
    }
  }
}

module.exports = { CircuitBreaker };
```

The breaker keeps one record **per upstream URL**, so if you run two Wallet instances and one dies, the other keeps working. The `probeAt` field makes sure only one test request at a time slips through while half-open.

### Step 4: The load balancer

When a service has several instances, something must choose one per request. **Round-robin** is the simplest fair method: A, B, A, B... `src/lib/balancer.js`:

```javascript
// Round-robin load balancer: request 1 -> instance A, 2 -> B, 3 -> A ...
// Instances whose circuit is open are skipped. If every instance is open, pick() returns null.
function createBalancer(targets, breaker) {
  let next = 0;
  return {
    pick() {
      for (let tried = 0; tried < targets.length; tried++) {
        const target = targets[next++ % targets.length];
        if (breaker.canRequest(target)) return target;
      }
      return null;
    },
  };
}

module.exports = { createBalancer };
```

The balancer and the breaker cooperate: an instance whose circuit is open is skipped, and when *every* instance is open, `pick()` returns `null` and the gateway answers 503 straight away.

### Step 5: Request correlation

When one user action touches the gateway, the Payment Service and the Wallet Service, how do you find all the log lines that belong to it? You stamp the request with an id. `src/middleware/requestId.js`:

```javascript
const crypto = require('crypto');

// Request correlation: every request gets an id that travels to every service
// (header x-request-id), appears in every log line, and is returned to the client.
// If something breaks, search all terminals for that id to see the whole journey.
function requestId(req, res, next) {
  const incoming = req.headers['x-request-id'];
  // Accept a caller's id only if it looks harmless (stops log injection)
  const id = typeof incoming === 'string' && /^[\w-]{8,64}$/.test(incoming) ? incoming : crypto.randomUUID();
  req.id = id;
  req.headers['x-request-id'] = id;
  res.setHeader('x-request-id', id);
  next();
}

function accessLog(req, res, next) {
  const start = Date.now();
  res.on('finish', () => {
    console.log(`[gateway] ${req.id} ${req.method} ${req.originalUrl} -> ${res.statusCode} (${Date.now() - start}ms)`);
  });
  next();
}

module.exports = { requestId, accessLog };
```

The id is put in the `x-request-id` header, which the proxy forwards to the service, where `shared/requestLogger.js` (Part 5) prints it. The client also gets it back as a response header and inside error bodies, so "my request failed" can become "my request `3f2a...` failed" and you can follow it across terminals. A caller's own id is accepted only if it looks harmless (letters, digits, `_`, `-`, 8 to 64 characters); otherwise a log-injection attempt such as an id containing newlines would let someone forge log lines.

### Step 6: Security: headers, CORS, spoofed headers, internal paths

`src/middleware/security.js` holds four protections:

```javascript
const cors = require('cors');
const helmet = require('helmet');
const env = require('../config/env');

// Headers that only the gateway (or another trusted service) may set.
// A client could send "x-user-id: <someone else>" and pretend to be them, so we
// delete these from every incoming request. verifyJwt then sets the real values.
const TRUSTED_HEADERS = ['x-user-id', 'x-user-email', 'x-user-role', 'x-internal-secret'];

function stripSpoofedHeaders(req, res, next) {
  for (const h of TRUSTED_HEADERS) delete req.headers[h];
  next();
}

// Internal routes (service-to-service) must never be reachable from the internet,
// even though the services would still ask for the shared secret.
function blockInternalPaths(req, res, next) {
  let path;
  try {
    path = decodeURIComponent(req.path).toLowerCase();
  } catch {
    return res.status(400).json({ success: false, message: 'Malformed URL' });
  }
  if (/(^|\/)internal(\/|$)/.test(path.replace(/\/{2,}/g, '/'))) {
    return res.status(404).json({ success: false, message: 'Route not found' });
  }
  next();
}

// Security headers (no CSP: this gateway serves JSON, plus Swagger UI which needs inline scripts)
const securityHeaders = helmet({
  contentSecurityPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' },
});

// CORS: which browser origins may call the API
const corsPolicy = cors({
  origin: env.CORS_ORIGINS.includes('*') ? true : env.CORS_ORIGINS,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'x-request-id', 'Idempotency-Key'],
  exposedHeaders: ['x-request-id', 'RateLimit-Remaining', 'Retry-After'],
  maxAge: 600,
});

module.exports = { stripSpoofedHeaders, blockInternalPaths, securityHeaders, corsPolicy };
```

- **`stripSpoofedHeaders` is essential.** Services trust `x-user-id` completely, so it must come *only* from the gateway. If we did not delete incoming copies, a client could add `x-user-id: <the victim's id>` to a request for a public route, or to a protected one in a way that survived, and impersonate someone. We delete all four trusted headers from *every* request first; then `verifyJwt` (next step) sets the real values from the verified token. The same trick stops outsiders from sending an `x-internal-secret`.
- **`blockInternalPaths`** answers 404 to any path containing an `internal` segment (`/api/wallet/internal/debit`). It decodes the URL first and collapses doubled slashes, so tricks like `/api/wallet/%69nternal/debit` or `//internal` do not slip through. Even if one did, the service would still demand the shared secret: this is **defense in depth**.
- **Helmet** adds the standard protective response headers. We turn off the Content-Security-Policy only because Swagger UI needs inline scripts.
- **CORS** is the browser rule that says "a page from `http://localhost:3000` may call this API only if the API says so". `CORS_ORIGINS` is the allowed list (use `*` only for experiments).

### Step 7: Authentication at the edge

This is where the JWT from Part 2 is checked, once, for the whole platform. `src/middleware/auth.js`:

```javascript
const jwt = require('jsonwebtoken');
const env = require('../config/env');

// Exact "METHOD /path" pairs that work without a token. Everything else under /api needs one.
const PUBLIC_ROUTES = new Set([
  'POST /api/auth/register',
  'POST /api/auth/login',
  'POST /api/auth/verify-otp',
  'POST /api/auth/resend-otp',
  'POST /api/auth/refresh-token',
  'GET /api/payments/callback',            // the customer's browser returns here from Paystack
  'POST /api/payments/webhook/paystack',   // Paystack's server calls this (checked by HMAC signature instead)
]);

function isPublic(req) {
  const path = req.originalUrl.split('?')[0].replace(/\/+$/, '');
  return PUBLIC_ROUTES.has(`${req.method} ${path}`);
}

function verifyJwt(req, res, next) {
  if (isPublic(req)) return next();

  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    return res.status(401).json({ success: false, message: 'Missing or invalid Authorization header' });
  }

  try {
    const decoded = jwt.verify(header.slice(7), env.JWT_SECRET, { algorithms: ['HS256'] });

    // Verify once here, then tell the services who the user is.
    // (Spoofed copies of these headers were already deleted by stripSpoofedHeaders.)
    req.headers['x-user-id'] = String(decoded.id);
    req.headers['x-user-email'] = decoded.email || '';
    req.headers['x-user-role'] = decoded.role || 'user';
    next();
  } catch (err) {
    const message = err.name === 'TokenExpiredError' ? 'Token expired' : 'Invalid token';
    return res.status(401).json({ success: false, message });
  }
}

module.exports = { verifyJwt, isPublic };
```

- **A strict allow-list of public routes.** Each entry is an exact `METHOD /path` pair. Anything not on the list needs a token, so a *new* route someone forgets about is protected by default. (A loose check like "path contains `/auth/`" would accidentally leave other routes open.) The two Paystack routes are public because the customer's browser (callback) and Paystack's server (webhook) carry no JWT; the webhook is protected by its signature instead (Part 7).
- **`decoded.id`.** The Auth Service signs `{ id, email, role }` (Part 6), so this is the field name. Reading a differently named field here would give every user the id `"undefined"`.
- **`algorithms: ['HS256']`** pins the signing algorithm, which closes a classic attack where a forged token claims to use a different, weaker one.
- After verification, the gateway sets `x-user-id`, `x-user-email` and `x-user-role`. The services read those and never touch the JWT.

### Step 8: Rate limiting

`src/middleware/rateLimit.js`:

```javascript
const rateLimit = require('express-rate-limit');
const env = require('../config/env');

const base = {
  windowMs: 15 * 60 * 1000,
  standardHeaders: true,   // sends RateLimit-* headers
  legacyHeaders: false,
};

// Everyone, every route
const limiter = rateLimit({
  ...base,
  max: env.RATE_LIMIT_MAX,
  message: { success: false, message: 'Too many requests, please try again later.' },
});

// Much stricter for the routes attackers hammer (password guessing, OTP guessing, spam sign-ups)
const authLimiter = rateLimit({
  ...base,
  max: env.AUTH_RATE_LIMIT_MAX,
  message: { success: false, message: 'Too many attempts, please try again in 15 minutes.' },
});

module.exports = { limiter, authLimiter };
```

Two limiters: a generous one for everything (300 requests per client address per 15 minutes) and a strict one (20) for login, register and OTP, the endpoints attackers hammer when guessing passwords or 6-digit codes. When a limit is hit the client gets HTTP **429 Too Many Requests**. The counters live in this process's memory, which is fine for one gateway; the table at the end of this part says what changes with several. Behind a tunnel or load balancer every request seems to come from the *proxy's* address, so you must set `TRUST_PROXY=1` there, otherwise all users share one counter.

### Step 9: The proxy: routing, timeout, circuit breaker

This file turns the pieces above into a working forwarder for one service. `src/middleware/proxy.js`:

```javascript
const { createProxyMiddleware } = require('http-proxy-middleware');
const { createBalancer } = require('../lib/balancer');
const env = require('../config/env');

// Builds the two pieces of middleware for one service:
//   1. guard  - picks a healthy instance (load balancing + circuit breaker)
//   2. proxy  - forwards the request there, with a timeout, and reports success/failure
function createServiceProxy(name, service, breaker) {
  const balancer = createBalancer(service.targets, breaker);

  function guard(req, res, next) {
    const target = balancer.pick();
    if (!target) {
      res.setHeader('Retry-After', Math.ceil(env.BREAKER_COOLDOWN_MS / 1000));
      return res.status(503).json({
        success: false,
        message: `${name} service is temporarily unavailable. Please retry shortly.`,
        requestId: req.id,
      });
    }
    req._upstream = target;
    next();
  }

  const proxy = createProxyMiddleware({
    target: service.targets[0],           // required by the library; the real target is chosen by `router`
    router: (req) => req._upstream,
    changeOrigin: true,
    xfwd: true,                           // adds x-forwarded-for / -proto / -host
    proxyTimeout: env.REQUEST_TIMEOUT_MS, // max wait for the service to answer -> error handler below replies 504
    // (do NOT also set `timeout`: that kills the client's socket instead of letting us send a clean 504)
    onProxyRes: (proxyRes, req) => {
      // A 5xx means the service is struggling. 4xx is the caller's fault, not a service failure.
      if (proxyRes.statusCode >= 500) breaker.failure(req._upstream);
      else breaker.success(req._upstream);
    },
    onError: (err, req, res) => {
      breaker.failure(req._upstream);
      if (res.headersSent) return res.end();
      const timedOut = err.code === 'ECONNRESET' || err.code === 'ETIMEDOUT' || err.code === 'ESOCKETTIMEDOUT';
      res.writeHead(timedOut ? 504 : 502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        success: false,
        message: timedOut ? `${name} service took too long to respond` : `${name} service is unreachable`,
        requestId: req.id,
      }));
    },
  });

  return [guard, proxy];
}

module.exports = { createServiceProxy };
```

For each service we build **two** middleware functions that run one after the other:

1. **`guard`** asks the balancer for a healthy instance. If every instance's circuit is open, it answers **503** at once with a `Retry-After` header. Otherwise it remembers the choice in `req._upstream`.
2. **`proxy`** forwards the request to that instance (`router`), adds the usual `x-forwarded-*` headers (`xfwd`), and **reports the result to the breaker**: a 5xx reply or a connection error counts as a failure, anything else (including 4xx, which is the caller's fault, not the service's) counts as a success.

Failure answers are clean JSON with the `requestId`: **504** "took too long" when the service does not reply within `REQUEST_TIMEOUT_MS`, **502** "unreachable" when the connection fails. Mind the comment about `timeout`: `proxyTimeout` is the one that limits how long we wait for the *service*. Setting the library's separate `timeout` option as well would tear down the *client's* connection instead, and the caller would see a dropped connection rather than a tidy 504.

### Step 10: Aggregated health

One endpoint that asks every service "are you alive?". `src/health.js`:

```javascript
const env = require('./config/env');

// Aggregated health: ask every instance of every service, report one answer.
// 200 = every service has at least one healthy instance. 503 = something is down.
async function checkTarget(target) {
  const start = Date.now();
  try {
    const res = await fetch(`${target}/health`, { signal: AbortSignal.timeout(2000) });
    return { target, status: res.ok ? 'up' : 'down', latencyMs: Date.now() - start };
  } catch (err) {
    return { target, status: 'down', latencyMs: Date.now() - start, error: err.name === 'TimeoutError' ? 'timeout' : 'unreachable' };
  }
}

function healthHandler(breaker) {
  return async (req, res) => {
    const names = Object.keys(env.services);
    const results = await Promise.all(
      names.map((n) => Promise.all(env.services[n].targets.map(checkTarget)))
    );

    const services = {};
    let allUp = true;
    names.forEach((name, i) => {
      const instances = results[i].map((r) => ({ ...r, circuit: breaker.state(r.target) }));
      const up = instances.some((r) => r.status === 'up');
      if (!up) allUp = false;
      services[name] = { status: up ? 'up' : 'down', instances };
    });

    res.status(allUp ? 200 : 503).json({
      service: 'api-gateway',
      status: allUp ? 'ok' : 'degraded',
      uptimeSeconds: Math.round(process.uptime()),
      services,
    });
  };
}

module.exports = { healthHandler };
```

`GET /health` on the gateway calls `/health` on every instance of every service (all at once, each with a 2-second limit) and returns one verdict: HTTP 200 and `"status": "ok"` if every service has at least one instance up, otherwise 503 and `"degraded"`. The report also shows each instance's latency and its circuit-breaker state. Monitoring tools can poll this one URL.

### Step 11: One Swagger page for everything

`src/docs.js` merges the services' API descriptions into a single document (Part 12 explains how it fits together):

```javascript
const env = require('./config/env');

// ONE Swagger page for the whole platform.
// The gateway asks each service for its /openapi.json and merges them, so the docs
// can never drift away from the services. A service that is down is simply left out.
let cache = { at: 0, spec: null };

async function fetchSpec(service) {
  for (const target of service.targets) {
    try {
      const res = await fetch(`${target}/openapi.json`, { signal: AbortSignal.timeout(2000) });
      if (res.ok) return await res.json();
    } catch { /* try the next instance */ }
  }
  return null;
}

async function buildSpec() {
  const merged = {
    openapi: '3.0.3',
    info: {
      title: 'PayPulse API (via API Gateway)',
      version: '1.0.0',
      description: '1. `POST /api/auth/login`\n2. Copy `data.tokens.accessToken`\n3. Press **Authorize** and paste it\n4. Call any endpoint.\n\nAmounts are in **kobo**; every response also includes the naira value.',
    },
    servers: [{ url: '/' }],
    tags: [],
    paths: {
      '/health': {
        get: {
          tags: ['Gateway'], summary: 'Health of the gateway and every service', security: [],
          responses: { 200: { description: 'All services up' }, 503: { description: 'At least one service is down' } },
        },
      },
    },
    components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } } },
    security: [{ bearerAuth: [] }],
  };
  merged.tags.push({ name: 'Gateway' });

  const specs = await Promise.all(Object.values(env.services).map(fetchSpec));
  for (const spec of specs.filter(Boolean)) {
    for (const t of spec.tags || []) {
      if (t.name !== 'Internal') merged.tags.push(t);
    }
    for (const [path, item] of Object.entries(spec.paths)) {
      if (path.includes('/internal/')) continue;              // the gateway blocks these
      const copy = JSON.parse(JSON.stringify(item));
      for (const op of Object.values(copy)) {
        // keep "public" routes public; everything else uses the gateway's bearer token
        op.security = Array.isArray(op.security) && op.security.length === 0 ? [] : [{ bearerAuth: [] }];
      }
      merged.paths[path] = copy;
    }
  }
  return merged;
}

async function openApiHandler(req, res) {
  if (!cache.spec || Date.now() - cache.at > 15000) {
    cache = { at: Date.now(), spec: await buildSpec() };
  }
  res.json(cache.spec);
}

module.exports = { openApiHandler };
```

### Step 12: Wiring it all together

`src/index.js` assembles everything **in order**. Express runs middleware top to bottom, so the order is the security design:

```javascript
const express = require('express');
const swaggerUi = require('swagger-ui-express');
const env = require('./config/env');
const { CircuitBreaker } = require('./lib/circuitBreaker');
const { requestId, accessLog } = require('./middleware/requestId');
const { stripSpoofedHeaders, blockInternalPaths, securityHeaders, corsPolicy } = require('./middleware/security');
const { limiter, authLimiter } = require('./middleware/rateLimit');
const { verifyJwt } = require('./middleware/auth');
const { createServiceProxy } = require('./middleware/proxy');
const { healthHandler } = require('./health');
const { openApiHandler } = require('./docs');

const app = express();
const breaker = new CircuitBreaker({
  failureThreshold: env.BREAKER_FAILURES,
  cooldownMs: env.BREAKER_COOLDOWN_MS,
});

app.disable('x-powered-by');
if (env.TRUST_PROXY !== 'false') app.set('trust proxy', Number(env.TRUST_PROXY) || env.TRUST_PROXY);

// ─── 1. Every request: id, log, security headers, CORS, remove spoofed identity headers, rate limit ───
app.use(requestId);
app.use(accessLog);
app.use(securityHeaders);
app.use(corsPolicy);
app.use(stripSpoofedHeaders);
app.use(limiter);

// ─── 2. The gateway's own endpoints (not proxied) ───
app.get('/health', healthHandler(breaker));
app.get('/openapi.json', openApiHandler);
app.use('/docs', swaggerUi.serve, swaggerUi.setup(null, {
  swaggerOptions: { url: '/openapi.json', persistAuthorization: true },
}));

// ─── 3. Everything under /api: block internal paths, throttle sensitive routes, check the JWT ───
app.use('/api', blockInternalPaths);
app.use(['/api/auth/login', '/api/auth/register', '/api/auth/verify-otp', '/api/auth/resend-otp'], authLimiter);
app.use('/api', verifyJwt);

// ─── 4. Route to the right service (load balanced, with timeout and circuit breaker) ───
// NOTE: no body parser here. The proxy needs the raw request stream to forward it untouched
// (this is also what keeps Paystack's webhook signature valid).
for (const [name, service] of Object.entries(env.services)) {
  app.use(service.prefix, ...createServiceProxy(name, service, breaker));
}

// ─── 5. Anything else ───
app.use((req, res) => {
  res.status(404).json({ success: false, message: 'Route not found' });
});

if (require.main === module) {
  app.listen(env.PORT, () => {
    console.log(`API Gateway running on port ${env.PORT}  (docs: http://localhost:${env.PORT}/docs)`);
    for (const [name, s] of Object.entries(env.services)) {
      console.log(`  ${s.prefix.padEnd(20)} -> ${s.targets.join(', ')}   [${name}]`);
    }
  });
}

module.exports = app;
```

Read it as five stages a request passes through:

1. **Everything:** stamp an id, log, add security headers and CORS, **delete spoofed identity headers**, apply the general rate limit.
2. **Gateway's own pages:** `/health`, `/openapi.json`, `/docs` answer here and are never proxied.
3. **`/api` gate:** block `/internal` paths, apply the strict limiter to login/register/OTP, then verify the JWT (public routes pass straight through).
4. **Routing:** for each service, `app.use(prefix, guard, proxy)` forwards matching requests.
5. **Anything else:** a clean 404.

**A header your browser will block unless you allow it.** The `allowedHeaders` list in `security.js` now contains `Idempotency-Key`. This matters the day you build a web front end: a browser first sends a "preflight" question (`OPTIONS`) asking which custom headers the API accepts, and if `Idempotency-Key` is not on the list, the browser refuses to send the real request. Swagger UI and curl are not browsers, so they would work either way, which is exactly why this kind of bug hides until a real front end appears.

The stripping of spoofed headers happens in stage 1, before the JWT check in stage 3: otherwise there would be a moment when a client-supplied `x-user-id` is still present. Start it with `npm run dev` from `gateway/`; it prints its routing table.

### What a Production Gateway Has That This One Does Not

This gateway covers the core responsibilities you will meet in any real one. Here is an honest map, so you know what is implemented, what is simplified, and what you would add next:

| Responsibility | In this project | Notes for production |
| --- | --- | --- |
| Routing | **Yes**: by URL prefix (`config/env.js`) | Real gateways also route by host, header or method |
| Authentication at the edge | **Yes**: JWT check, exact public-route list, identity headers | Add token revocation/blacklist, OAuth/OIDC, API-key auth |
| Spoofed-header stripping | **Yes** | Standard |
| Rate limiting | **Yes**: global and strict-auth limiters, in memory | With several gateway instances, counters must be shared (for example in Redis); per-user and per-plan limits |
| Timeouts | **Yes**: `REQUEST_TIMEOUT_MS`, clean 504 | Per-route timeouts, retries for safe (GET) requests |
| Circuit breaking | **Yes**: per instance, closed/open/half-open | Error-rate or latency based tripping; metrics on trips |
| Load balancing | **Yes**: round-robin, skips open circuits | Weighted/least-connections, active health checks, service discovery |
| Request correlation | **Yes**: `x-request-id` in logs and responses | Distributed tracing (OpenTelemetry) with spans |
| Aggregated health | **Yes**: `/health` returns 200 or 503 | Separate liveness and readiness probes |
| Blocking internal paths | **Yes** | Also network-level isolation so services are unreachable from outside |
| CORS and security headers | **Yes**: `cors` + `helmet` | Tighten CSP, HSTS at the TLS terminator |
| Merged API docs | **Yes**: `/docs` | Versioned docs |
| Response caching | **No** | Cache safe GET responses (Redis/CDN) with expiry and invalidation |
| Request/response transformation | **No**: bodies pass through untouched on purpose | Header rewriting, payload reshaping, API version translation |
| API keys and plans | **No** | Per-client keys, quotas, usage metering, billing tiers |
| Canary / weighted routing | **No** | Send 5% of traffic to a new version, ramp up or roll back |
| mTLS | **No** | Mutual certificates between gateway and services (often via a service mesh) |
| TLS termination | **No**: plain HTTP for local development | Always HTTPS in production |

Managed gateways (Kong, AWS API Gateway, Apigee, NGINX, Envoy) provide the "No" rows as configuration. Building the core yourself, as we did, teaches you what those products are actually doing for you.

### What You Learned in This Part

- A gateway is a **pipeline of small middleware**, and the **order** is part of its security.
- **Verify identity once at the edge**, delete anything a client could forge, and let the services trust the gateway.
- **Fail fast and politely**: timeouts and circuit breakers turn a sick service into a quick, clear 503/504 instead of a hanging platform.
- Correlation ids, aggregated health and merged docs are what make a distributed system *operable*.

## Part 11: Connecting Everything: A Full Walkthrough

All the code is written. Now we start the whole system and follow one user through every feature, first by clicking in Swagger, then (if you like) with `curl`.

### Step 1: Start everything

You need six terminals (or six background processes) plus Docker. Start them in this order:

**Windows note.** All commands in this guide are written for Windows PowerShell (Start menu, type PowerShell). Three things differ from the Mac/Linux commands you will see in most tutorials: PowerShell 5 does not understand `&&`, so commands are separated with `;`; folders are written with `\`; and `curl` is an alias for a different tool, so the real one is called `curl.exe`. If you prefer Command Prompt (cmd), `curl` is the real curl there, and a long command continues on the next line with `^` instead of the PowerShell backtick.

```powershell
# 0. Once only: install dependencies. Run from the project root (the paypulse folder).
Push-Location shared; npm install; Pop-Location
Push-Location services\auth-service; npm install; Pop-Location
Push-Location services\payment-service; npm install; Pop-Location
Push-Location services\wallet-service; npm install; Pop-Location
Push-Location services\notification-service; npm install; Pop-Location
Push-Location gateway; npm install; Pop-Location

# 1. Once only: create each .env from its example file
Copy-Item services\auth-service\.env.example services\auth-service\.env
Copy-Item services\payment-service\.env.example services\payment-service\.env
Copy-Item services\wallet-service\.env.example services\wallet-service\.env
Copy-Item services\notification-service\.env.example services\notification-service\.env
Copy-Item gateway\.env.example gateway\.env

# 2. Kafka and Kafka UI (and make sure MongoDB or Atlas is reachable)
docker compose up -d

# 3. Open a NEW PowerShell window for each line below (each starts in the paypulse folder).
cd services\notification-service; npm run dev   # first, so it hears every user.registered
cd services\wallet-service; npm run dev
cd services\payment-service; npm run dev
cd services\auth-service; npm run dev
cd gateway; npm run dev
```

Start the Notification Service *before* you register anyone: it learns each user's email address from the `user.registered` event, and an event that happened while it was off is not replayed for it (Part 5: `fromBeginning: false`). Then check the whole platform with one request:

```powershell
curl.exe http://localhost:4000/health
```

You should get `"status": "ok"` and `"up"` for `auth`, `payments`, `wallet` and `notifications`. If one says `down`, open its terminal and read the error.

### Step 2: Open the one Swagger page

Browse to **http://localhost:4000/docs**. This is the gateway's merged page listing every endpoint of every service. The routine for protected endpoints is always:

1. Run `POST /api/auth/login`.
2. Copy the value of `data.tokens.accessToken` (the long string, without quotes).
3. Click **Authorize** at the top, paste it, and press Authorize. Swagger now sends it as `Authorization: Bearer ...` on every call.

Tokens expire after 15 minutes. When calls start returning `Token expired`, log in again (or use `/api/auth/refresh-token`).

### Step 3: Walk through the story

**1. Register** (`POST /api/auth/register`). Use the example body Swagger offers, with your own email:

```json
{ "firstName": "Ada", "lastName": "Obi", "email": "ada@example.com", "phone": "08012345678", "password": "Secret123!" }
```

The response has `201` and your tokens. Behind the scenes: Auth saved the user and published two events; the Wallet Service created Ada's wallet; the Notification Service stored her contact and emailed a welcome message and a verification code. **Where is the email?** Look in the Notification Service terminal. If it printed a `Preview URL:` line, open that link. If your network blocks the fake mail server (you will see `connect ETIMEDOUT`), the terminal instead prints the whole email between two dashed lines, and the 6-digit code is in it. You can also open Kafka UI (`http://localhost:8080`), topic `auth-events`, and read `data.otp` in the latest `otp.requested` message.

**2. Verify the email** (`POST /api/auth/verify-otp`) with `{ "email": "ada@example.com", "otp": "<the 6-digit code from the email>" }`. The code lasts **10 minutes**. If you see `{ "success": false, "message": "OTP has expired" }`, nothing is broken: call `POST /api/auth/resend-otp` with `{ "email": "ada@example.com" }` (it always answers 200), read the new code the same way as above, and verify again. The old code stops working the moment a new one is issued.

**3. Log in and authorize** as described above.

**4. Check the wallet** (`GET /api/wallet/balance`). Every money amount comes back twice:

```json
{
  "success": true,
  "data": { "balance": 0, "currency": "NGN", "balanceNaira": 0 }
}
```

**5. Fund the wallet** (`POST /api/payments/initialize`) with `{ "amount": 500000, "purpose": "wallet_funding" }`. That is 500,000 kobo, i.e. ₦5,000. The response confirms it in naira and gives you the Paystack link:

```json
{
  "success": true,
  "data": {
    "reference": "PAY-1731500000000-ab12cd34",
    "amount": 500000,
    "authorizationUrl": "https://checkout.paystack.com/abc123",
    "accessCode": "abc123",
    "amountNaira": 5000
  }
}
```

Paying through Paystack's checkout needs your Paystack test key. Part 13 walks through it step by step; do that now, then come back. Once you have paid, check the balance again:

```json
{ "success": true, "data": { "balance": 500000, "currency": "NGN", "balanceNaira": 5000 } }
```

**6. Look at the ledger** (`GET /api/wallet/history`). You will see one entry with `source: "funding"`, `amount: 500000`, `amountNaira: 5000`, `balanceBefore: 0` and `balanceAfter: 500000` (plus their naira twins).

**7. Transfer money.** Register a second user (say Bola), log in as her to get her `id` from the login response (`data.user.id`), then log back in as Ada and call `POST /api/wallet/transfer`. Every transfer needs an **`Idempotency-Key`** header, which is a unique label for this one action. In Swagger there is a field for it; type anything of 8 or more characters, such as `transfer-test-0001`. In curl it is `-H 'Idempotency-Key: transfer-test-0001'`. The body:

```json
{ "toUserId": "<Bola's id>", "amount": 100000, "description": "Lunch" }
```

Ada now has ₦4,000, Bola has ₦1,000, and both receive an email.

**Now the double-click test.** Send the *same* request again, with the *same* `Idempotency-Key`. You get `200` and the message `Transfer already processed (duplicate request ignored)`, `"replay": true`, and the **same** `transferGroupId`. Check the balance: Ada still has ₦4,000, not ₦3,000. Then change the key to `transfer-test-0002` and send again: this is a genuinely new transfer, so the money moves. Finally, send `transfer-test-0002` again but change the amount: you get `409`, because one key must always mean one transfer. Leaving the header out gives `400`. These five results are what a safe money endpoint looks like; Part 14 explains why.

**8. Pay from the wallet** (`POST /api/payments/wallet-pay`) with the header `Idempotency-Key: order-1001-pay-1` and the body `{ "amount": 50000, "relatedEntity": "order-1001" }`. The Payment Service calls the Wallet Service directly (the one synchronous call in the system), the wallet is debited ₦500, and the payment shows `success`. Send it again with the same key: you get the same result with `"replay": true` and the balance does not drop a second time. Note also that Ada's balance does *not* go up afterwards: only `wallet_funding` payments are credited.

**9. Request a withdrawal** (`POST /api/wallet/withdraw`, again with its own `Idempotency-Key`, for example `withdraw-test-0001`). Sending it twice with the same key returns the same payload with `"replay": true` and holds the money once:

```json
{
  "amount": 200000,
  "bankName": "GTBank",
  "accountNumber": "0123456789",
  "accountName": "Ada Obi",
  "narration": "November savings"
}
```

The answer is HTTP **202**, and instead of "money sent" it is the manual-payment payload (shortened here):

```json
{
  "success": true,
  "message": "Withdrawal request received. Automated payout is not enabled yet, so it will be paid out manually.",
  "data": {
    "withdrawal": {
      "reference": "WDR-1731500100000-9f8e7d6c",
      "amount": 200000, "amountNaira": 2000,
      "status": "pending_manual"
    },
    "manualPayment": {
      "required": true,
      "status": "pending_manual",
      "instruction": "Automated payout is not enabled yet. Operations must manually pay ₦2,000.00 to the account below, then mark this withdrawal as paid.",
      "payTo": { "bankName": "GTBank", "accountNumber": "0123456789", "accountName": "Ada Obi" },
      "amount": { "kobo": 200000, "naira": 2000, "formatted": "₦2,000.00", "currency": "NGN" },
      "paymentReference": "WDR-1731500100000-9f8e7d6c",
      "narration": "November savings",
      "nextSteps": [
        "Pay ₦2,000.00 to Ada Obi (GTBank, 0123456789) using your bank app.",
        "Then an admin calls PATCH /api/wallet/withdrawals/WDR-1731500100000-9f8e7d6c/complete with the bank's transfer reference.",
        "If the payout cannot be made, an admin calls PATCH /api/wallet/withdrawals/WDR-1731500100000-9f8e7d6c/reject and the money returns to the wallet."
      ]
    },
    "wallet": { "balance": 150000, "currency": "NGN", "balanceNaira": 1500 }
  }
}
```

Ada's wallet has already dropped by ₦2,000 (the money is *held*), and she gets an email saying the request was received.

### Step 4: Make an admin and finish the withdrawal

No public endpoint can make someone an admin; that would defeat the purpose. You promote a user directly in the Auth Service's database, using the MongoDB shell (`mongosh`):

```powershell
mongosh "PASTE_YOUR_ATLAS_CONNECTION_STRING" --eval "db.getSiblingDB('paypulse-auth').users.updateOne({email:'admin@example.com'},{`$set:{role:'admin'}})"
```

First register `admin@example.com` through the API, run the command above, then **log in again**: the role travels inside the JWT, so a token issued *before* the promotion still says `user`. Authorize Swagger with the new token and:

1. `GET /api/wallet/admin/withdrawals` lists everything waiting (`pending_manual`).
2. Pay the money by hand from your bank app.
3. `PATCH /api/wallet/withdrawals/{reference}/complete` with `{ "payoutReference": "NIP-20261113-123", "note": "Paid via GTBank app" }` marks it `paid`, and Ada gets a "Withdrawal paid" email.
4. Or `PATCH /api/wallet/withdrawals/{reference}/reject` with `{ "note": "Account name mismatch" }` to refuse it: the ₦2,000 goes back to Ada's wallet (visible in her history as a `reversal`) and she is emailed.

A normal user calling the admin endpoints gets `403 Admin only`.

### Step 5: Prove the safety features work

These quick experiments show that the protections from earlier parts are real:

- **Overdraw.** Try to withdraw or transfer more than the balance: you get `400 Insufficient balance` and nothing changes.
- **Forged identity.** Call any protected endpoint with a header `x-user-id: someone-else` but no token: `401`. With a valid token plus that header, the header is deleted and your *real* id is used.
- **Internal door closed.** `curl.exe -i http://localhost:4000/api/wallet/internal/debit` returns `404 Route not found`.
- **Rate limit.** Send more than 20 login attempts in 15 minutes and you get `429 Too many attempts`.
- **Sick service.** Stop the Wallet Service terminal and call `GET /api/wallet/balance`: you get a `502` JSON error with a `requestId`. After five failures in a row the circuit opens and answers `503` instantly with a `Retry-After` header; `GET /health` shows `wallet` as `down`. Start the Wallet Service again and, after the 30-second cooldown, traffic resumes by itself.
- **Follow one request.** Every response carries an `x-request-id` header. Search the gateway and service terminals for that id to see the same request in several logs.

### Using curl instead of Swagger

Everything above also works from the command line. The pattern is the same:

```powershell
# log in and keep the token in a variable
$login = Invoke-RestMethod -Method Post -Uri http://localhost:4000/api/auth/login -ContentType 'application/json' -Body '{"email":"ada@example.com","password":"Secret123!"}'
$TOKEN = $login.data.tokens.accessToken
$auth = @{ Authorization = "Bearer $TOKEN" }

# call a protected endpoint
Invoke-RestMethod http://localhost:4000/api/wallet/balance -Headers $auth

# a POST with a body
Invoke-RestMethod -Method Post -Uri http://localhost:4000/api/payments/initialize -Headers $auth -ContentType 'application/json' -Body '{"amount":500000,"purpose":"wallet_funding"}'

# a money-moving POST needs an Idempotency-Key. Run this twice: the second answer says "replay": true
$hdr = @{ Authorization = "Bearer $TOKEN"; 'Idempotency-Key' = 'transfer-test-0001' }
Invoke-RestMethod -Method Post -Uri http://localhost:4000/api/wallet/transfer -Headers $hdr -ContentType 'application/json' -Body '{"toUserId":"PASTE_BOLA_ID","amount":100000}'
```

(The `node -pe` part pulls the token out of the JSON reply. If you have `jq` installed, `| jq -r .data.tokens.accessToken` does the same.)

### What You Learned in This Part

- You now see the whole system working: sync calls through the gateway, async events through Kafka.
- **Testing a distributed system means checking each safety promise**, not only the happy path.
- Roles are set at the data level, and a token reflects the role at the moment it was issued.

## Part 12: Swagger / OpenAPI: Testing Without Writing Code

You have already used Swagger pages in the last parts. This part explains what they are and how ours are wired, so you can add your own endpoints and see them appear.

### What is OpenAPI? What is Swagger?

**OpenAPI** is a standard way to describe an HTTP API in a JSON document: "these URLs exist, they take these inputs, and return these outputs". **Swagger UI** is a free web page that reads such a document and turns it into an interactive form: you can read about each endpoint, fill in a body, press **Try it out**, and see the real response. It replaces a pile of hand-typed `curl` commands and doubles as always-visible documentation.

### Every piece has a docs page

| Where | Page | Spec (JSON) | What you can do |
| --- | --- | --- | --- |
| API Gateway | `http://localhost:4000/docs` | `/openapi.json` | **The one to use.** Every public endpoint of every service, with a real login |
| Auth Service | `http://localhost:4001/docs` | `/openapi.json` | Test Auth alone |
| Payment Service | `http://localhost:4002/docs` | `/openapi.json` | Test Payments alone |
| Wallet Service | `http://localhost:4003/docs` | `/openapi.json` | Test Wallet alone (including the internal routes) |
| Notification Service | `http://localhost:4004/docs` | `/openapi.json` | Test Notifications alone |

Each service serves its own description with just two lines in its `index.js` (you saw them in Parts 6 to 9):

```javascript
app.get('/openapi.json', (req, res) => res.json(openapi));
app.use('/docs', swaggerUi.serve, swaggerUi.setup(openapi, { swaggerOptions: { persistAuthorization: true } }));
```

`persistAuthorization: true` makes Swagger remember your token across page refreshes, which is a big convenience while testing.

### Two ways to log in, depending on where you test

**Through the gateway (port 4000).** This is the realistic path. The Authorize button takes a **Bearer token** (the JWT from `POST /api/auth/login`). The gateway verifies it and adds the identity headers for the services.

**Directly to a service (ports 4001 to 4004).** There is no gateway to verify a JWT, and the services trust the identity *headers* the gateway would have added. So on a service's own page, Authorize offers three header fields instead: `x-user-id`, `x-user-email` and `x-user-role` (`user` or `admin`). Type any values and the service treats you as that user. This is deliberately for local testing only: it works *because* in a real deployment nobody except the gateway can reach the services, which is why you never expose their ports publicly. These fields are defined once in `shared/openapi.js` as `headerSecuritySchemes`, and each endpoint says which it needs with `asUser`, `asAdmin` or `publicRoute`.

The Wallet Service's page also has an **InternalSecret** field (the `x-internal-secret` header) so you can try the `internal/debit` and `internal/reverse` endpoints, which the gateway never shows.

### How an endpoint is described

Here is the Wallet Service's `withdraw` endpoint description (part of `src/docs/openapi.js`), written with the helpers from `shared/openapi.js`:

```javascript
'/api/wallet/withdraw': {
  post: {
    tags: ['Withdrawals'], summary: 'Request a withdrawal (manual payout for now)', security: asUser,
    description: 'Automated bank payout is **not integrated yet**. The amount is taken out of the wallet immediately and the response contains a `manualPayment` block telling operations exactly what to pay. Minimum ₦100.',
    requestBody: json(
      obj({ amount: int(500000, 'kobo (500000 = ₦5,000)'), bankName: str('GTBank'), accountNumber: str('0123456789', '10 digits'), accountName: str('Ada Obi'), narration: str('Rent') }, ['amount', 'bankName', 'accountNumber', 'accountName']),
      { amount: 500000, ...bank, narration: 'Rent' }
    ),
    responses: {
      202: reply('Accepted, awaiting manual payout', { /* example response, abbreviated here */ }),
      400: reply('Insufficient balance or below minimum', { success: false, message: 'Insufficient balance' }),
    },
  },
},
```

Read it top to bottom: the `tags` group the endpoint in the page, `security: asUser` says it needs the user headers (or, through the gateway, the bearer token), `requestBody` describes the JSON input with a ready-to-send **example** (so "Try it out" works with one click), and `responses` documents what comes back. The helper functions (`json`, `obj`, `str`, `int`, `reply`) only exist to keep this short; the underlying format is plain OpenAPI.

To document a new endpoint, copy a neighbouring block, change the path, tags and examples. Save, restart the service, and refresh `/docs`.

### How the gateway builds ONE page from four

The gateway has no documentation of its own. `gateway/src/docs.js` (Part 10, Step 11) does this on request:

1. Ask each service for `/openapi.json` (trying other instances if one is down).
2. Merge all the `paths` into one document, adding the gateway's own `/health` endpoint.
3. **Drop anything under `/internal/`** (the gateway blocks those routes, so showing them would be a lie) and the `Internal` tag.
4. **Replace each endpoint's header-based security with `bearerAuth`**, except routes marked public (login, register, the Paystack callback and webhook), which stay public.
5. Cache the result for 15 seconds so the page is fast.

Because the page is assembled from the live services, the docs **cannot drift out of date**: if you change a service's description, the gateway page follows. If a service is down, its endpoints are simply missing from the merged page, which is itself a useful signal.

### Habits that make testing easier

- Test one service at a time on its own port first; once it works, test the same call through the gateway.
- Use the 4000 page for end-to-end flows and the service pages to try an edge case with a made-up user (just type `x-user-id`).
- Remember: amounts are **kobo**. The examples show `500000` and its `amountNaira` twin `5000` so you can check your math.

### What You Learned in This Part

- OpenAPI describes an API; Swagger UI makes it clickable.
- Examples inside the description turn documentation into a test tool.
- The gateway can *compose* documentation, just as it composes traffic.

## Part 13: Testing with Paystack

Paystack gives every account a **test mode**: a complete sandbox with its own keys where no real money moves. You will use it to run the whole funding flow: initialize a payment, pay on Paystack's checkout page with a fake card, have the payment verified, and watch the wallet balance go up.

> **Honesty note.** The Paystack code in this guide was checked in the authoring sandbox against a simulated Paystack (the request shapes, the signature check over the raw body, the verification logic and the full Kafka-to-wallet chain were exercised there), but that sandbox has no internet access to Paystack, so it was **not run against live Paystack**. If Paystack's checkout or dashboard has changed in small ways, trust Paystack's own screens and docs for those details, and use the troubleshooting list at the end.

### Step 1: Get your test secret key

1. Log in to the Paystack Dashboard.
2. Switch the **Test mode** toggle on (top of the dashboard). Everything below must be in test mode.
3. Go to **Settings, then API Keys & Webhooks**.
4. Copy the **Test Secret Key**. It starts with `sk_test_`. (Never use the live key `sk_live_` while learning, and never commit a key to Git.)

### Step 2: Put it in the Payment Service

Open `services/payment-service/.env` and set:

```bash
PAYSTACK_SECRET_KEY=sk_test_your_real_test_key_here
PAYSTACK_CALLBACK_URL=http://localhost:4000/api/payments/callback
```

Restart the Payment Service (`.env` is only read at startup). `PAYSTACK_CALLBACK_URL` is the page where Paystack sends the customer's browser after they pay. It points at the **gateway** (port 4000), which forwards it to the Payment Service. The callback route is on the gateway's public list (Part 10), so no login is needed.

### Step 3: Pay with a test card (works on localhost, no tunnel needed)

This is the simplest full test, and it needs **no** public URL: Paystack's checkout page redirects *your own browser*, and your browser can reach `localhost`.

1. Start everything (Part 11, Step 1), register and log in at `http://localhost:4000/docs`, and press **Authorize** with your token.
2. Call `POST /api/payments/initialize` with `{ "amount": 500000, "purpose": "wallet_funding" }`.
3. Copy `authorizationUrl` from the response and open it in your browser. You see Paystack's checkout, showing ₦5,000.00.
4. Choose card and enter a **test card**. Paystack's documented success card is:
   - Card number: `4084 0840 8408 4081`
   - Expiry: any date in the future
   - CVV: `408`
5. Paystack may then ask for a test PIN or OTP; use the values shown on the checkout screen or in Paystack's test-payment docs.
6. When the payment completes, Paystack redirects your browser to `http://localhost:4000/api/payments/callback?reference=...`. You should see a page saying **✅ Payment successful**, with the amount and reference.
7. Call `GET /api/wallet/balance`: it now shows `"balance": 500000` and `"balanceNaira": 5000`. Open `GET /api/wallet/history` to see the `funding` entry, and look in the Notification Service terminal for the "Wallet funded" email preview.

What just happened, step by step: the callback page called `verify()` in the Payment Service, which asked Paystack "did `PAY-...` really succeed, and for how much?"; Paystack said yes; the service claimed the payment exactly once and published `payment.succeeded` on Kafka; the Wallet Service consumed it, saw `purpose: wallet_funding`, and credited the ledger; the Notification Service emailed Ada.

To test a **failed** payment, run the flow again with Paystack's documented failing test card (for example `4084 0800 0067 1803`, expiry `10/27`, CVV `180`; the exact values and the PIN/OTP to use change from time to time, so check the **Test Payments** page in Paystack's documentation for the current list). A failed payment leaves the wallet untouched. If you simply close the checkout tab without paying, calling `GET /api/payments/verify/{reference}` answers `pending` (not failed), because the customer might still come back and pay.

### Step 4 (optional): Test the webhook with ngrok

The callback depends on the customer's browser returning. A real system also relies on the **webhook**, a server-to-server call from Paystack that arrives even if the customer closes the tab before returning. Paystack's servers cannot reach `localhost`, so you need a temporary public address for your gateway. **ngrok** gives you one.

1. Install ngrok from ngrok.com and sign in (a free account is enough).
2. In `gateway/.env` set `TRUST_PROXY=1` (so rate limiting sees real client addresses behind the tunnel) and restart the gateway.
3. Run:

```bash
ngrok http 4000
```

4. ngrok prints a public address such as `https://abcd-1234.ngrok-free.app`.
5. In the Paystack Dashboard (still **test mode**), go to **Settings, then API Keys & Webhooks**, and set the **Test Webhook URL** to:

```
https://abcd-1234.ngrok-free.app/api/payments/webhook/paystack
```

Paystack keeps separate test and live webhook URLs, so make sure you edit the test one. Now repeat Step 3. After the payment, the Payment Service terminal shows a `POST /api/payments/webhook/paystack -> 200` line. Even if the callback and the webhook both arrive, the wallet is credited **once**, thanks to the atomic claim (Part 7) and the idempotent ledger reference (Part 8).

### Step 5 (optional): Fake a webhook yourself with curl

You can prove the signature check works without Paystack. The webhook's signature is an HMAC-SHA512 of the **exact body**, keyed with your secret key. Save a body to a file (use `--data-binary @file` so curl sends exactly those bytes) and sign the same file:

```powershell
$SK = 'sk_test_your_real_test_key_here'
$body = '{"event":"charge.success","data":{"reference":"PAY-does-not-exist"}}'

# Save the exact bytes to a file (no extra newline, no BOM)
[IO.File]::WriteAllText("$PWD\body.json", $body)

# HMAC-SHA512 of those bytes, keyed with your secret, as lowercase hex
$hmac = New-Object System.Security.Cryptography.HMACSHA512
$hmac.Key = [Text.Encoding]::UTF8.GetBytes($SK)
$bytes = $hmac.ComputeHash([Text.Encoding]::UTF8.GetBytes($body))
$SIG = ([BitConverter]::ToString($bytes) -replace '-','').ToLower()

curl.exe -i -X POST http://localhost:4000/api/payments/webhook/paystack -H "Content-Type: application/json" -H "x-paystack-signature: $SIG" --data-binary "@body.json"
```

A correctly signed request gets `200` (the reference is unknown, so nothing else happens). Change one character of the signature, or of the file after signing, and you get `401 Invalid signature`. Leave the header out and you get `401 No signature provided`. (PowerShell prints the hash bytes joined by dashes, so `-replace '-',''` removes them, and `.ToLower()` matches the lowercase hex Paystack sends.)

### Troubleshooting

- **`Paystack: Invalid key` when initializing.** The key in `.env` is wrong, still `sk_test_replace_me`, or the service was not restarted. Copy the *Test Secret Key* again.
- **Test key vs live key.** A test key only works with test cards and in test mode, and vice versa. Do not mix them.
- **Amount errors.** Paystack wants **kobo**. `500000` means ₦5,000. If you send `5000` thinking it is naira, you are asking for ₦50, and the minimum we enforce is `10000` (₦100).
- **`Invalid signature` on the webhook.** The signature must be computed over the raw body with the same secret key that is in the Payment Service's `.env`. A different key (test vs live) or a body altered on the way (for example by a body-parsing proxy) fails the check. Our gateway forwards the body untouched on purpose.
- **Payment succeeded but the wallet balance did not change.** The chain after payment is: Payment Service publishes to Kafka, then the Wallet Service consumes. Check that Kafka is running (`docker compose ps`), that the Wallet Service terminal shows `Credited ... kobo` (or retry errors), and that the payment's `purpose` was `wallet_funding`. Remember: payments made *from* the wallet do not top it up.
- **No email was sent.** A user who registered before the Notification Service started has no stored contact, so their emails fail with "No contact stored". Register a fresh user with the Notification Service running.
- **The callback page says "Payment not completed".** The customer did not finish paying, or Paystack has not marked it successful yet. Complete the payment, or call `verify` again in a moment.
- **Callback redirected to the wrong place.** `PAYSTACK_CALLBACK_URL` must be reachable *by your browser*. On localhost that is the gateway at `http://localhost:4000/api/payments/callback`.

### What You Learned in This Part

- Test mode lets you rehearse the entire money flow safely.
- The **callback** (browser) and the **webhook** (server) both end in the same `verify()` call, which asks Paystack for the truth.
- A tunnel such as ngrok is only needed for the webhook, never for the card test itself.

## Part 14: Idempotency: Why a Double Click Must Not Double-Charge

During testing, someone clicked **Transfer** twice and the money moved twice. This part explains why that happened, how we fixed it, and why every program that handles money needs the same fix. It is the most important safety idea in the whole guide.

### The Problem

People and networks repeat things. A person double clicks. A phone loses signal, so the app sends the request again. A server answers too slowly, so the caller retries. If each repeat moves money again, customers are charged twice.

The cure has a long name: **idempotency**. An operation is *idempotent* if doing it twice has the same effect as doing it once. A lift button is a good picture: pressing it five times still calls the lift once. Our money endpoints must behave like that button.

### Why Our First Version Failed

By Part 8 the ledger already refused to process the same `reference` twice, and that protected Paystack funding. But the first version of **transfer** and **withdraw** built a *brand new* reference on every request, from the clock and a random number. Two clicks produced two different references, so the ledger saw two separate, perfectly valid transfers. The protection only works when the *same action* produces the *same reference*, and we had not given it a way to know that two requests were the same action.

### The Fix: an Idempotency-Key

The caller sends a header, `Idempotency-Key`, containing a unique label for **one user action**. The server builds the reference from the user and that label, for example `TRF-<userId>-<key>-D`. Now a second click carries the same label, produces the same reference, and the ledger recognises it.

&#91;embedded content: idempotency · one key, one ledger entry\]

Read it top to bottom. Both clicks carry the same key, so the wallet builds the same reference. The ledger either has that reference already (a repeat: return the saved answer, `replay: true`) or it does not (the first request: move the money and write the entry). The ledger's *unique index* also protects the case where both requests arrive at the very same instant: the database lets only one write succeed.

### What the Server Answers

| Situation | Answer | Why |
| --- | --- | --- |
| First request with a new key | `200` (or `202` for withdraw), `replay: false` | Money moves once |
| Same key, same details, again | Same success, `replay: true` | The saved result is returned; no second movement |
| Same key, different amount or recipient | `409` | A key must mean one action; this is a client mistake |
| No `Idempotency-Key` header | `400` | The endpoint refuses to guess |
| Same key, but that attempt had already failed | The same failure, told to use a new key | A fresh attempt is a fresh action |

### Rules for the Caller

- **One key per user action.** Generate a UUID when the form opens (or the button is first pressed) and send it with the request.
- **Reuse the key only to retry the same action**: after a timeout, a lost connection or a double click.
- **Use a new key for a new action**, including after a payment that genuinely failed.
- **Still disable the button while the request is running.** The key protects the money; a disabled button protects the user's patience.

Keys are 8 to 64 characters: letters, digits, `-` and `_`. A UUID fits.

### The Hardest Case: Nobody Answered

When Payment calls Wallet and the call *times out*, there are three possible truths: the wallet never got it, the wallet took the money, or the wallet took it and the reply got lost. The Payment Service cannot tell which. Our first version assumed "failed", which could leave a customer charged for a payment marked failed.

Now a timeout is answered with `502`, "retry the SAME request with the SAME key", and the payment stays `pending`. The retry reaches the wallet with the same reference: if the money was taken, the wallet says so and the payment completes; if not, it is taken now. Either way, once. Remember this rule for any money call across a network: **an unanswered request is not a failed request.**

### Where Money Moves, and What Protects It

We audited every place money moves. Different places use different protection, because they face different repeats:

| Where money moves | Protected by | What it survives |
| --- | --- | --- |
| Transfer | `Idempotency-Key`, references `TRF-<user>-<key>-D/-C/-R` | Double click, retry |
| Withdraw | `Idempotency-Key`, reference `WDR-<user>-<key>` | Double click, retry |
| Pay from wallet | `Idempotency-Key`, reference `PAY-<user>-<key>`, plus the wallet ledger | Double click, retry, timeout |
| Paystack payment confirmed | An atomic claim: only one request can flip the record to `success` | Callback and webhook arriving together; Paystack retrying the webhook |
| Wallet credit after funding | Reference `FUND-<payment reference>` in the ledger | Kafka delivering the same event twice |
| Admin completes or rejects a withdrawal | An atomic claim on status `pending_manual` | Clicking the button twice |
| Emails | A unique `dedupeKey` per notification | Duplicate events sending duplicate emails |
| `/initialize` (open a Paystack checkout) | Nothing, on purpose | Moves no money; every checkout that is paid credits the wallet once |

Notice the pattern: **every protection is a database rule that can say "this already happened"**, either a unique reference or an atomic status change. Code that merely checks "did I do this?" in memory is not enough, because two requests can check at the same instant.

### Try It Yourself

The double-click test is in Part 11 (Step 7). Send a transfer twice with the same key and watch `replay: true` appear and the balance move once. Then watch it in Kafka UI: the `wallet-events` topic shows one `wallet.debited` and one `wallet.credited`, not two.

## Part 15: When Things Go Wrong: A Troubleshooting Playbook

Every error in this table was hit for real while this project was being built and tested. Reading error messages calmly is a core skill: the message almost always names the cause. Work from the top of the symptom column.

### Startup Problems

| What you see | What it means | What to do |
| --- | --- | --- |
| `This server does not host this topic-partition` when a service starts | A service tried to listen to a Kafka topic nobody had created yet (Part 5, `ensureTopics`) | Use the current `shared/eventBus.js`. Restart the service; it now creates the topics itself |
| `EADDRINUSE: address already in use :::4000` | Another program (usually an older copy of the same service) already holds that port | Find it and stop it. Windows: `netstat -ano \| findstr :4000` shows the PID, then `taskkill /PID <pid> /F`. Mac/Linux: `lsof -i :4000` then `kill <pid>`. Then start again |
| `Cannot find module 'kafkajs'` | `kafkajs` lives in `shared/`, and you did not run `npm install` there | `cd shared`, `npm install`, then restart the service (Part 5) |
| `ECONNREFUSED 127.0.0.1:9092` or Kafka connection retries | Kafka is not running | `docker compose up -d`, wait ten seconds, check `docker compose ps` shows `paypulse-kafka` as Up |
| MongoDB `ENOTFOUND` / `ECONNREFUSED` / `Server selection timed out` | The database URL is wrong, or Atlas is refusing your computer | In Atlas, open **Network Access** and add your current IP address; copy the connection string again; if your password has special characters such as `@` or `#`, URL-encode them |
| `Authentication failed` from MongoDB | Wrong database user or password in `MONGO_URI` | Check the user under **Database Access** in Atlas; remember to restart the service after editing `.env` |
| A service starts but `/health` on the gateway says `down` for it | The gateway cannot reach that service (not started, wrong port in `.env`) | Start the service; compare its `PORT` with the gateway's service URL |

### Problems While Testing

| What you see | What it means | What to do |
| --- | --- | --- |
| `400 OTP has expired` | The code lives for 10 minutes | `POST /api/auth/resend-otp` with your email, read the new code, verify again (Part 6, Step 6b). The old code stops working |
| `connect ETIMEDOUT` in the Notification terminal, no `Preview URL` | Your network blocks the fake mail server's SMTP port | Nothing is broken. The terminal prints the full email instead; read the OTP there (Part 9, Step 3) |
| `401 Token expired` | Access tokens are short-lived | Log in again, or call `refresh-token`, then authorize again in Swagger |
| `401 Missing or invalid Authorization header` | No `Bearer` token was sent | In Swagger click **Authorize** and paste the token without the word `Bearer` (Swagger adds it); in curl add `-H "Authorization: Bearer $TOKEN"` |
| `400 Idempotency-Key header is required` on transfer, withdraw or wallet-pay | These endpoints refuse to run without a key (Part 14) | Add the header with any 8 to 64 character value; use a new value for each new action |
| `409 This Idempotency-Key was already used for a different ...` | You reused a key but changed the amount or recipient | Use a new key for the new request |
| `409 ... still being processed` or `502 Could not confirm the payment` | The first attempt has not finished, or the wallet did not answer | Retry with the **same** key; it will complete or return the saved result |
| `403 Admin only` | Your token's role is `user` | Promote the user in MongoDB (Part 11, Step 4) and **log in again**: the role is inside the token, which was issued before the change |
| `429 Too Many Requests` | The gateway's rate limit (Part 10, Step 8) | Wait a minute; login, register, verify-otp and resend-otp have a stricter limit |
| Paystack page works but the wallet never grows | The callback or webhook did not reach you, or the service was not running when the event was published | Call `GET /api/payments/verify/<reference>` (Part 13), then look at the `payment-events` topic and the `wallet-service-payments` group's lag in Kafka UI |

### How to Find the Cause: Follow the Request

With five programs involved, "it did not work" has five suspects. Follow one request in order and stop at the first place it stops:

1. **Gateway terminal.** Is there a log line for your request, with its `x-request-id`? If not, it never arrived (wrong URL, gateway down). The status code in that line already tells you a lot.
2. **The service's terminal.** Did it log the request, or an error? A `500` in the service means a bug or a database problem; a `4xx` is a deliberate refusal with a message.
3. **Kafka UI, Topics.** Was the event published? Open the topic and look for the message.
4. **Kafka UI, Consumers.** Is the consumer group's lag `0`? Lag that keeps growing means the consuming service is down or failing.
5. **The consuming service's terminal.** Did it print the `<- event` line? If yes but nothing happened, read the error printed just after it.
6. **MongoDB (Atlas, Browse Collections).** Is the data what you expect? The ledger, the payments and the notifications are all plain documents you can read.

This is the real payoff of the Kafka UI, the request ids and the one-line event logs: they turn a mystery into a trail.

## Part 16: What Was Tested, and What You Should Test Yourself

A guide that teaches you to build should be honest about how much of it has been proven. Here is the plain truth.

### What Was Checked While Building This Project

Automated checks were run against the code as the project was built, and every change in this guide (resend-otp, idempotency, the Kafka and email fixes) was re-checked afterwards. They covered:

| Area | What was checked |
| --- | --- |
| API Gateway | A real gateway server in front of fake services: routing, JWT checks, spoofed headers removed, internal paths blocked, rate limiting, 504 on a slow service, circuit breaker, load balancing, merged Swagger |
| Auth | Register, OTP expiry, resend-otp (new code, old code dead, no account enumeration), verify, login |
| Wallet | Funding credits once, transfer, insufficient balance, withdrawal hold, admin complete and reject, no double refund |
| Idempotency | Same key twice moves money once; three simultaneous requests move it once; a different amount with the same key is refused; a timeout leaves the payment pending and the retry completes it |
| Payment | Paystack signature on the raw body, amount mismatch flagged, pending is not failed, event published once |
| Notification | Each event produces the right email, duplicates ignored, account numbers masked |

### What Has *Not* Been Proven

These checks ran against a stand-in for the database that uses the real data models but is not MongoDB, and the code never talked to a real Kafka, a real Paystack or a real mail server. So four things are still on your side of the table:

- **MongoDB Atlas.** The protections rely on *unique indexes* (for example on the ledger `reference`). Mongoose creates them when each service first starts, but you should see them yourself (Atlas, Browse Collections, Indexes).
- **Kafka.** In your own setup the services came up and the Notification Service received events, but Kafka UI is how you confirm the whole flow with your own eyes.
- **Paystack.** Test mode works with your own test keys; follow Part 13.
- **Real email.** Only the development fallback has been exercised. A real provider needs its own testing.

Your own running system is the final proof. A test you have seen pass on your machine is worth more than one you were told about.

### Your Acceptance Checklist

Work through these in Swagger. Each is a few clicks, and together they prove the whole design.

| # | Do this | You should see |
| --- | --- | --- |
| 1 | Register, read the OTP (terminal, Kafka UI or Atlas), verify | `200`; user `isVerified` is true in Atlas |
| 2 | Wait 10 minutes (or edit `otpExpiresAt` in Atlas), verify with the old code | `400 OTP has expired`; then `resend-otp` and verify with the new code works |
| 3 | Fund the wallet through Paystack test checkout | Balance grows once; ledger has one `funding` entry |
| 4 | Open `wallet-events` in Kafka UI | A `wallet.credited` message for the funding |
| 5 | Transfer with key `check-0001`, send it again unchanged | Second answer has `replay: true`; balance dropped once |
| 6 | Reuse `check-0001` with a different amount | `409` |
| 7 | Send a transfer with no `Idempotency-Key` | `400` |
| 8 | Wallet-pay twice with the same key | Charged once; one `payment.succeeded` in Kafka UI |
| 9 | Withdraw, then reject it as an admin | Wallet drops, then is refunded once; rejecting again says "No pending withdrawal" |
| 10 | Stop the Notification service, make a transfer, look at Consumers in Kafka UI, start it again | Lag rises on the notification groups, then returns to `0` and the email arrives |
| 11 | Stop the Wallet service and call `/health` on the gateway | `degraded`, with `wallet` shown as `down` |

If all eleven behave as described, you have a working, safe microservice system, and you understand *why* it behaves that way.

## Part 17: What You Built and Where to Go Next

Congratulations. Starting from "what is a microservice?", you have built a working platform: an API Gateway and four independent services that cooperate through HTTP and Kafka, with money movement that survives double-clicks, retries and duplicate events. Part 14 explains how that safety works, Part 15 is your troubleshooting playbook, and Part 16 shows what was tested and what you should still verify yourself.

### Recap of the Architecture

- **API Gateway (4000)**: the front door. Correlation ids, CORS and security headers, spoofed-header stripping, rate limits, internal-path blocking, JWT checks, routing, load balancing, timeouts, circuit breaking, aggregated health and merged Swagger.
- **Auth Service (4001)**: users, passwords, JWTs, email verification codes.
- **Payment Service (4002)**: Paystack checkout, callback and webhook, wallet payments, a record of every attempt.
- **Wallet Service (4003)**: balances, an immutable ledger, transfers, manual-payout withdrawals with admin approval.
- **Notification Service (4004)**: emails driven entirely by events.
- **Kafka**: three topics (`auth-events`, `payment-events`, `wallet-events`) carrying `{ event, data, timestamp }` messages, created at startup by ensureTopics and watchable live in Kafka UI.

### Patterns You Have Now Used

Beyond the basics (database per service, REST between client and gateway, events between services), this project used several patterns professionals rely on every day:

- **Verify at the edge, trust inside.** The gateway checks the JWT once; services read `x-user-id`.
- **Raw-body signature verification.** Webhooks are authenticated by an HMAC over the exact bytes received, never over re-created JSON.
- **Never trust the message, confirm with the source.** The webhook only triggers a call to Paystack's verify API.
- **Atomic claim.** `findOneAndUpdate` with a status condition lets exactly one of several concurrent processes win.
- **Idempotency.** Unique references (ledger entries, notification dedupe keys) make retries and duplicate events harmless. For user actions, the client sends an Idempotency-Key header so a double-click on Transfer, Withdraw or Pay moves money once.
- **Atomic balance updates.** Let the database do the check-and-change; keep an append-only ledger.
- **Read model.** The Notification Service keeps its own copy of what it needs to know about users.
- **Circuit breaker, timeouts and load balancing.** Fail fast, stay up.
- **Request correlation.** One id across every log line.
- **Hold, then settle (manual payout).** Take the money out immediately, record the request, let a human or a future API complete it, and be able to give it back.
- **Defense in depth.** Internal paths are blocked at the gateway *and* protected by a secret in the service.
- **Same key, different details is an error.** Replaying a key with a different amount or recipient returns 409 instead of silently reusing the old result.
- **Undo on failure.** If step two of a two-step move fails (credit after debit), reverse step one with its own unique reference.
- **Create topics before you use them.** `ensureTopics` waits for Kafka leaders so consumers never race topic auto-creation.
- **Make events visible.** Kafka UI lets you watch topics, messages and consumer lag live.
- **No account enumeration.** `resend-otp` always answers 200, whether or not the email exists.
- **Degrade gracefully in development.** If SMTP is unreachable, the email is printed to the terminal; in production it fails loudly.

### Ideas for Extending the Project

Each of these is a good learning project that builds on what exists:

1. **Automated payouts.** Replace the manual step in `withdrawal.service.js` with Paystack's Transfers API: create a transfer recipient, initiate the transfer, and complete the withdrawal when Paystack's transfer webhook says it succeeded (and reject it, returning the money, if it fails).
2. **A dead-letter topic.** When `withRetry` gives up in the Wallet consumer, publish the failed event to `wallet-events-dlq` and add a small tool to inspect and replay it.
3. **Shared rate limiting.** Move the gateway's counters into Redis so several gateway instances enforce one limit.
4. **The outbox pattern.** Today a service saves to MongoDB and then publishes to Kafka as two separate steps; if the process dies in between, the event is lost. Store the event in the same database write and have a background job publish it.
5. **A fifth service.** Add a *Ledger Reporting* or *Loyalty Points* service that only listens to `wallet-events`. Notice that no existing service needs to change.
6. **Gateway extras from the Part 10 table.** Response caching for GET endpoints, per-client API keys with quotas, a canary route that sends 5% of traffic to a new version.
7. **Observability.** Add structured JSON logs, metrics (Prometheus) and distributed tracing (OpenTelemetry), building on the request id.
8. **Containers.** Write a Dockerfile for each service and run everything with Docker Compose, using each service's name as its host.
9. **Automated tests.** Turn the checks in Part 16 into real tests that run against a test database and a test Kafka: two parallel withdrawals of the same money must not both succeed, the same Idempotency-Key must never move money twice, and a webhook with a bad signature must be rejected.

### Final Advice

Microservices trade simplicity for independence. For a small team and a small product, one well-organized application is often the better choice; reach for services when different parts genuinely need to scale, deploy or be owned separately. What you have learned here, however, how services talk, how to protect money, how to survive failures and how to make a system observable, applies far beyond this one project. Keep the project, break pieces on purpose (double-click Transfer, stop a service, kill Kafka), watch what happens in Kafka UI and the logs, and fix them: that is the fastest way to make this knowledge your own.
