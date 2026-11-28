# PayPulse: Payments Platform in Microservices

A wallet and payments backend split into four Node.js services behind one API gateway. The services talk over HTTP and Apache Kafka. Users can fund a wallet through **Paystack**, pay, transfer to other users and request withdrawals. Every money movement is safe against double clicks, retries and duplicate webhooks.

## Highlights

- **API gateway** with JWT authentication at the edge, rate limiting, timeouts, a circuit breaker, round-robin load balancing, request IDs and one merged Swagger page for every service.
- **Event-driven design**: Auth, Payment and Wallet publish events to Kafka; Wallet and Notification react to them, so services stay decoupled.
- **Paystack integration**: checkout, browser callback and **HMAC-SHA512 signed webhooks**. A webhook body is never trusted alone; the payment is re-verified with Paystack before any wallet is credited.
- **Money done right**: all amounts are stored in **kobo** (integers, no floating-point errors), and every response also shows the naira value.
- **Idempotency keys** on transfers, withdrawals and wallet payments: a retried request returns the first result instead of moving money twice.
- **Withdrawals** debit the wallet immediately, then go to an admin for manual payout, completion or rejection.
- **Email notifications** with signup OTP, driven entirely by Kafka events.

**Stack:** Node.js · Express · MongoDB · Apache Kafka (KRaft) · Docker Compose · Paystack · JWT · Swagger / OpenAPI · Kafka UI

---

The rest of this README is the full guide to running and testing the platform.

## Architecture

```
Client (browser / Swagger / curl)
        |
   API Gateway :4000   (JWT check, rate limit, routing, circuit breaker, Swagger)
        |
  +-----+------------+--------------+------------------+
  |                  |              |                  |
Auth :4001     Payment :4002   Wallet :4003   Notification :4004
                 |  ^              ^   |               ^
         Paystack|  |HTTP (debit)  |   |               |
                 v  +--------------+   |               |
                                       v               |
   Kafka topics:  auth-events  payment-events  wallet-events
   Auth ----------publishes--> auth-events ------> Wallet, Notification
   Payment -------publishes--> payment-events ----> Wallet, Notification
   Wallet --------publishes--> wallet-events -----> Notification
```

## Money

Everything is stored and moved in **kobo** (whole numbers, no rounding bugs). Every API response also shows the **naira** value next to it:

```json
{ "balance": 1250050, "balanceNaira": 12500.5, "currency": "NGN" }
```

## 1. Requirements

- Node.js 18+ (20 or 22 recommended)
- MongoDB: a local server on `localhost:27017`, or a free MongoDB Atlas cluster. For Atlas, put your connection string in each service's `MONGO_URI` in `.env` (one database name per service, for example `.../paypulse-auth`) and allow your IP in Atlas Network Access.
- Docker (only for Kafka)

## 2. Install (once)

The `shared` folder is its own small package (it needs `kafkajs`), so install it first, then each service.

All commands in this README are for **Windows PowerShell**. (PowerShell 5 has no `&&`, so `;` is used. `curl` in PowerShell is a different tool, so the real one is called `curl.exe`. In Command Prompt, `curl` is the real curl.)

Run from the project root (the `paypulse` folder):

```powershell
Push-Location shared; npm install; Pop-Location
foreach ($d in 'services\auth-service','services\payment-service','services\wallet-service','services\notification-service','gateway') {
  Copy-Item "$d\.env.example" "$d\.env"
  Push-Location $d; npm install; Pop-Location
}
```

Open `services/payment-service/.env` and put your Paystack **test** secret key in `PAYSTACK_SECRET_KEY` (see section 5).

## 3. Run

```powershell
docker compose up -d            # Kafka and Kafka UI
```

Then one terminal per service, **start all of them before registering a user** (Kafka consumers only see events published after they connect):

Open a new PowerShell window for each line (each starts in the `paypulse` folder):

```powershell
cd services\auth-service; npm run dev
cd services\payment-service; npm run dev
cd services\wallet-service; npm run dev
cd services\notification-service; npm run dev
cd gateway; npm run dev
```

### Watching Kafka live

Open **http://localhost:8080** (Kafka UI, started by `docker compose up -d`).

- **Topics** -> `auth-events`, `payment-events`, `wallet-events` -> **Messages**: every event as JSON, newest first. Use the live/tail option on that tab to watch events arrive while you click in Swagger. (A topic only appears after its first event, so register a user first.)
- **Consumers**: the groups `wallet-service-auth`, `wallet-service-payments`, `notification-service-*` etc. The **lag** column is how many events a service has not processed yet. It should sit at 0; if it climbs, that service is down or failing.

Terminal alternative, no UI needed:
```powershell
docker exec -it paypulse-kafka /opt/kafka/bin/kafka-console-consumer.sh --bootstrap-server localhost:9092 --topic payment-events --from-beginning
```
Each service terminal also prints `Published <event> to <topic>` and what its consumers receive.

## 4. Try it in Swagger

| Page | What it is |
|---|---|
| http://localhost:4000/docs | **Start here.** One page for the whole platform, through the gateway |
| http://localhost:4001/docs | Auth Service only |
| http://localhost:4002/docs | Payment Service only |
| http://localhost:4003/docs | Wallet Service only |
| http://localhost:4004/docs | Notification Service only |
| http://localhost:4000/health | Health of the gateway and every service |

1. `POST /api/auth/register`, then `POST /api/auth/login`.
2. Copy `data.tokens.accessToken`, press **Authorize** (top right) and paste it.
3. Call anything else.

When you open a *service's* own `/docs` (ports 4001-4004) there is no gateway to log you in, so **Authorize** asks for `x-user-id` / `x-user-email` headers instead. Type any value.

Emails are not really sent in development: the Notification Service prints an **Ethereal preview link** in its terminal for every email (including the signup OTP). If the Ethereal mail server cannot be reached from your network, the whole email (with the OTP) is printed in that terminal instead, so you are never blocked. In production a missing SMTP server fails loudly.

The OTP lasts 10 minutes. If it expired or you lost it, call `POST /api/auth/resend-otp` with `{ "email": "you@example.com" }`. It always answers `200`, even for an unknown email, so it cannot be used to discover who has an account.

## 5. Testing with Paystack (test mode)

Use Paystack's **test mode** for everything below. No real money moves.

### A. Get your test key
1. Paystack Dashboard: switch the toggle to **Test mode**.
2. Settings -> **API Keys & Webhooks** -> copy the **Test Secret Key** (`sk_test_...`).
3. Put it in `services/payment-service/.env`:
   ```
   PAYSTACK_SECRET_KEY=sk_test_xxxxxxxxxxxxxxxx
   PAYSTACK_CALLBACK_URL=http://localhost:4000/api/payments/callback
   ```
4. Restart the Payment Service.

### B. Pay (works on localhost, no tunnel needed)
1. In Swagger (`localhost:4000/docs`) log in and Authorize.
2. `POST /api/payments/initialize` with `{ "amount": 500000, "purpose": "wallet_funding" }` (that is ₦5,000; the response confirms `amountNaira: 5000`).
3. Open `data.authorizationUrl` in your browser.
4. Pay with Paystack's test card: **4084 0840 8408 4081**, any future expiry, CVV **408**. If Paystack asks for a PIN or OTP, use the values on Paystack's *Test Payments* page (https://paystack.com/docs/payments/test-payments/), which also lists cards for failures (for example 4084 0800 0067 1803, expiry 10/27, CVV 180).
5. Paystack sends your browser to `/api/payments/callback`. You see a green **Payment successful** page. That call asks Paystack for the truth and publishes `payment.succeeded` to Kafka.
6. Within a second or two the Wallet Service credits the wallet. Check `GET /api/wallet/balance`, then `GET /api/wallet/history`, then `GET /api/notifications`.

If the browser step is awkward, call `GET /api/payments/verify/{reference}` in Swagger after paying. It does the same thing.

### C. Webhooks (recommended: this is what protects you when the customer closes the tab)
Paystack's servers must reach you, so you need a public URL:

1. In `gateway/.env` set `TRUST_PROXY=1`, restart the gateway.
2. `ngrok http 4000` (or any tunnel), copy the `https://xxxx.ngrok-free.app` URL.
3. Dashboard (Test mode) -> Settings -> API Keys & Webhooks -> **Test Webhook URL**:
   `https://xxxx.ngrok-free.app/api/payments/webhook/paystack` -> Save. (Test and live URLs are separate.)
4. Make another payment. The Payment Service log shows the webhook arriving before or after the callback; either way the wallet is credited **once**.

### D. Fake a signed webhook without Paystack
```powershell
$SK = 'sk_test_xxxxxxxxxxxxxxxx'          # same as your .env
$body = '{"event":"charge.success","data":{"reference":"PAY-REPLACE-ME","amount":500000}}'

# save the exact bytes (no extra newline, no BOM)
[IO.File]::WriteAllText("$PWD\body.json", $body)

# HMAC-SHA512 of those bytes, keyed with your secret, as lowercase hex
$hmac = New-Object System.Security.Cryptography.HMACSHA512
$hmac.Key = [Text.Encoding]::UTF8.GetBytes($SK)
$SIG = ([BitConverter]::ToString($hmac.ComputeHash([Text.Encoding]::UTF8.GetBytes($body))) -replace '-','').ToLower()

curl.exe -i http://localhost:4000/api/payments/webhook/paystack -H "Content-Type: application/json" -H "x-paystack-signature: $SIG" --data-binary "@body.json"
```
Use a real `reference` from `/initialize`. The service never trusts the webhook body alone: it calls Paystack's verify API before crediting anything, so a fake reference simply does nothing. A wrong signature returns `401`.

### Troubleshooting
| Symptom | Cause |
|---|---|
| `Paystack: Invalid key` | Wrong or missing `PAYSTACK_SECRET_KEY`; Payment Service not restarted |
| `401 Invalid signature` on webhooks | Webhook signed with a different key than `.env` (test vs live mix-up) |
| Paystack rejects the amount | Amount must be a whole number of **kobo**, minimum 10000 here (₦100) |
| Paid, but balance still 0 | Wallet Service not running when the event was published, or Kafka down. Check the Wallet terminal |
| No emails for an old user | Notification Service learns emails from `user.registered`; users created before it started have no contact |
| Paystack page says transaction not found | Key from a different Paystack account/mode than the one that created the reference |

## 6. Withdrawals (manual for now)

`POST /api/wallet/withdraw` with `{ "amount": 500000, "bankName": "GTBank", "accountNumber": "0123456789", "accountName": "Ada Obi" }`:

1. The amount is **taken out of the wallet immediately** (so it cannot be spent twice).
2. A withdrawal record is saved as `pending_manual`.
3. The response (`202`) contains a `manualPayment` block: who to pay, how much (kobo, naira and `₦5,000.00`), a reference, and the next steps. Real bank payout is not integrated yet.
4. An **admin** pays the money by hand, then calls `PATCH /api/wallet/withdrawals/{reference}/complete`, or `.../reject` to return the money to the wallet.

Make yourself an admin (users are `user` by default):
```powershell
mongosh "YOUR_ATLAS_CONNECTION_STRING" --eval "db.getSiblingDB('paypulse-auth').users.updateOne({email:'you@example.com'},{`$set:{role:'admin'}})"
```
(or just edit the user's `role` field in the Atlas web page: Browse Collections -> `paypulse-auth` -> `users`)
then log in again to get a token that carries the admin role.

## 6b. Double-click safety: the Idempotency-Key header

`POST /api/wallet/transfer`, `POST /api/wallet/withdraw` and `POST /api/payments/wallet-pay` **require** an `Idempotency-Key` header: 8 to 64 characters (letters, digits, `-`, `_`), one value per user action.

```powershell
curl.exe -X POST http://localhost:4000/api/wallet/transfer `
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" `
  -H "Idempotency-Key: transfer-0001" `
  -d '{\"toUserId\":\"PASTE_ID\",\"amount\":100000}'
```
(`$TOKEN = "<your accessToken>"` first. The backtick at the end of a line continues the command; the `\"` escapes are needed for `curl.exe` in PowerShell.)

| You send | You get |
|---|---|
| a new key | the money moves once |
| the same key again (double click, retry) | the first result again, `"replay": true`, no second movement |
| the same key with a different amount or recipient | `409` |
| no key | `400` |

A retry after a timeout must reuse the **same** key. `POST /api/payments/initialize` has no key on purpose: it only opens a Paystack checkout and moves no money. Paystack confirmations, the Kafka wallet credit, admin complete/reject and notifications are protected by unique references and atomic status claims instead.

## 7. What the gateway does (and does not)

| Concern | Status | Where |
|---|---|---|
| Routing | Done | `gateway/src/index.js`, `middleware/proxy.js` |
| Authentication at the edge (JWT) | Done | `middleware/auth.js` |
| Rate limiting | Done: global, plus strict on login/register/verify-otp/resend-otp | `middleware/rateLimit.js` |
| Timeouts | Done: `REQUEST_TIMEOUT_MS`, returns 504 | `middleware/proxy.js` |
| Circuit breaking | Done: per instance, closed / open / half-open | `lib/circuitBreaker.js` |
| Load balancing | Done: round-robin over comma-separated URLs | `lib/balancer.js` |
| Request correlation | Done: `x-request-id` created, forwarded, logged, returned | `middleware/requestId.js`, `shared/requestLogger.js` |
| Aggregated health | Done: `GET /health` | `health.js` |
| Blocking internal paths | Done: any `/internal/` path returns 404 | `middleware/security.js` |
| CORS / security headers | Done: `CORS_ORIGINS`, helmet | `middleware/security.js` |
| Header transformation | Done: strips spoofed `x-user-*`, injects the verified identity | `middleware/security.js`, `auth.js` |
| One merged Swagger page | Done | `docs.js` |
| Response caching | Not done on purpose | Balances and payment status must never be stale |
| API keys / usage plans | Not done | Needed once outside companies call you |
| Canary / weighted routing | Not done | Needs weights in the balancer |
| mTLS | Not done | Normally done by the platform (service mesh / load balancer) |
| Request / response body transformation | Not done | No consumer needs it yet |
| Shared (Redis) rate-limit store | Not done | Counters are per gateway process |

## 8. Project layout

```
paypulse/
  docker-compose.yml          Kafka (KRaft mode, no Zookeeper)
  shared/                     eventBus.js, topics.js, money.js, requestLogger.js, openapi.js (+ package.json)
  gateway/src/                index.js, health.js, docs.js, config/, lib/, middleware/
  services/
    auth-service/             users, JWT, OTP
    payment-service/          Paystack checkout, callback, webhook, wallet-pay
    wallet-service/           balances, ledger, transfers, withdrawals
    notification-service/     emails driven by Kafka events
```

Each service has `src/config`, `models`, `services` (business logic), `routes`, `docs/openapi.js`, and (where it listens to Kafka) `consumers`.

The companion tutorial explains every file from scratch.

---

Built by [Iruesiri Igho-Iggue](https://github.com/ighoiggueiruesiri) · [Portfolio](https://www.resourcexity.com/portfolio)
