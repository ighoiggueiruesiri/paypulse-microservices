# PayPulse end-to-end test flow

Nov 13, 2026 · @reff

Run these requests in order through the gateway at http://localhost:4000/docs. Each step gives the request body and the response to expect. Amounts are in kobo, with the naira value beside them.

## Before you start

You test as two users: **Ada** (does the paying) and **Bob** (receives money and acts as admin). Keep a notepad open for values you copy between steps: `ADA_TOKEN`, `BOB_TOKEN`, `ADA_ID`, `BOB_ID`, `PAY_REF`, `WDR_REF`.

**Must be running:** MongoDB Atlas reachable, Kafka and Kafka UI (`docker compose up -d`, UI at http://localhost:8080), and all five Node processes. `GET http://localhost:4000/health` should show every service `up`.

**How to call things.** Open http://localhost:4000/docs, run a request with *Try it out*, and use the same path and body as below. For protected endpoints press **Authorize** at the top right and paste only the `accessToken` (no word `Bearer`). Switching between Ada and Bob means re-authorizing with the other token.

**Limits to know about.** Login, register, verify-otp and resend-otp are limited to 20 calls per 15 minutes per IP. Access tokens expire after 15 minutes: a `401 Token expired` means log in again. Amounts you send are always **kobo** (500000 = ₦5,000).

**The Idempotency-Key header.** Transfer, withdraw and wallet-pay each need a header `Idempotency-Key` (8 to 64 characters: letters, digits, `-` or `_`). It is a label for ONE user action. A new action gets a new label; a retry or double click reuses the same label, and the server then returns the first result with `"replay": true` instead of moving money again. Missing header: `400`. Same label with a different amount or recipient: `409`. In Swagger there is a field for it; in curl use `-H 'Idempotency-Key: transfer-0001'`. This guide uses labels like `transfer-0001`, `transfer-0002`, so you can follow along.

**Reading the responses.** Values like `665f...` and `PAY-1731...` below are examples; yours will differ. A line saying *same shape* means only the ids and timestamps differ. Every response is `{ "success": true|false, ... }`.

## Part A: accounts

### A1. Gateway health

`GET /health`, no token.

Expect `200`. If any service is down you get `503` with `"status": "degraded"` and the service named.

```json
{
  "service": "api-gateway",
  "status": "ok",
  "uptimeSeconds": 812,
  "services": {
    "auth": {
      "status": "up",
      "instances": [{ "target": "http://localhost:4001", "status": "up", "latencyMs": 6, "circuit": "closed" }]
    }
  }
}
```

`payments`, `wallet` and `notifications` appear next to `auth` with the same shape.

### A2. Register Ada

`POST /api/auth/register`, no token.

```json
{
  "firstName": "Ada",
  "lastName": "Obi",
  "email": "ada@example.com",
  "phone": "08012345678",
  "password": "Secret123!"
}
```

Expect `201`. Save `data.user.id` as `ADA_ID`.

```json
{
  "success": true,
  "data": {
    "user": { "id": "665f1c2e9b1d8a0012345678", "email": "ada@example.com", "firstName": "Ada" },
    "tokens": { "accessToken": "eyJhbGciOi...", "refreshToken": "eyJhbGciOi..." }
  }
}
```

Behind the scenes the Auth Service publishes `user.registered` and `otp.requested` to `auth-events`. The Wallet Service creates Ada's wallet, and the Notification Service saves her contact and sends the welcome email and the OTP email.

### A3. Register Bob

Same call with `"firstName": "Bob"`, `"lastName": "Eze"`, `"email": "``bob@exa``mple.c``om"`, `"phone": "08087654321"`. Same response shape. Save `data.user.id` as `BOB_ID`.

Repeat A2 once more to check the duplicate rule. Expect `400`:

```json
{ "success": false, "message": "Email already registered" }
```

Send a bad email or a 5-character password to check validation. Expect `400`:

```json
{ "success": false, "message": "Validation failed", "errors": ["\"email\" must be a valid email"] }
```

### A4. Verify Ada's email with the OTP

The code is in the Notification Service terminal. Look for a line starting `Preview URL: https://ethereal.email/message/...`, open it, and read the 6-digit code. You can also read the `otp` field of Ada's document in Atlas (`paypulse-auth`, collection `users`).

`POST /api/auth/verify-otp`, no token.

```json
{ "email": "ada@example.com", "otp": "483920" }
```

Expect `200`:

```json
{ "success": true, "data": { "message": "Email verified successfully" } }
```

A wrong code gives `400` with `"message": "Invalid OTP"`. Note that login does not require verification in this project, so everything below works even if you skip this step.

**If the email never shows up, or the code expired.** The code lasts 10 minutes. If the Ethereal mail server cannot be reached, the Notification Service prints the whole email, including the code, straight in its terminal instead, so you can always find it there. To get a fresh code, call `POST /api/auth/resend-otp` with `{ "email": "ada@example.com" }` (no token). It always answers `200` with a neutral message, even for an email that does not exist, so nobody can use it to find out who has an account. For a real, unverified account a new code is published and a new email is sent; use that one.

### A5. Log in as Ada and as Bob

`POST /api/auth/login`, no token.

```json
{ "email": "ada@example.com", "password": "Secret123!" }
```

Expect `200`. Save `data.tokens.accessToken` as `ADA_TOKEN`. Repeat with Bob's email and save `BOB_TOKEN`.

```json
{
  "success": true,
  "data": {
    "user": { "id": "665f1c2e9b1d8a0012345678", "email": "ada@example.com", "firstName": "Ada", "role": "user" },
    "tokens": { "accessToken": "eyJhbGciOi...", "refreshToken": "eyJhbGciOi..." }
  }
}
```

A wrong password gives `401` with `"message": "Invalid email or password"`.

**Authorize as Ada now** (paste `ADA_TOKEN`), then check her empty wallet.

### A6. Wallet exists and is empty

`GET /api/wallet/balance` as Ada. Expect `200`:

```json
{ "success": true, "data": { "balance": 0, "currency": "NGN", "balanceNaira": 0 } }
```

This proves the Kafka path worked: Auth published `user.registered`, and the Wallet Service consumed it and created the wallet. In the Kafka UI, topic `auth-events` should now hold two messages per registration.

## Part B: fund Ada's wallet with Paystack

Before this part, `PAYSTACK_SECRET_KEY` in `payment-service/.env` must be your Paystack **test** secret key, and the Payment Service must have been restarted after you set it. Stay authorized as Ada.

### B1. Start a payment

`POST /api/payments/initialize`

```json
{ "amount": 500000, "purpose": "wallet_funding" }
```

Expect `201`. Save `data.reference` as `PAY_REF`, then open `data.authorizationUrl` in your browser later in B3.

```json
{
  "success": true,
  "data": {
    "reference": "PAY-1731470000000-ab12cd34",
    "amount": 500000,
    "authorizationUrl": "https://checkout.paystack.com/abc123xyz",
    "accessCode": "abc123xyz",
    "amountNaira": 5000
  }
}
```

Check the validation too: `{ "amount": 500, "purpose": "wallet_funding" }` returns `400`, `"message": "Validation failed"`, with an error that the amount must be at least 10000 (₦100).

If you get `400` with a message starting `Paystack:`, the Payment Service reached Paystack and Paystack refused. `Paystack: Invalid key` means a wrong or missing secret key.

### B2. Check before paying (it must stay pending)

`GET /api/payments/verify/{PAY_REF}` as Ada. Expect `200` with `status: "pending"`. The payment must **not** become `failed` just because you looked early.

```json
{
  "success": true,
  "data": {
    "status": "pending",
    "message": "Payment not completed yet (Paystack status: abandoned)",
    "transaction": {
      "reference": "PAY-1731470000000-ab12cd34",
      "provider": "paystack",
      "purpose": "wallet_funding",
      "status": "pending",
      "amount": 500000,
      "amountNaira": 5000,
      "currency": "NGN",
      "channel": null,
      "needsReview": false
    }
  }
}
```

The Paystack status in the message can read `abandoned` or `ongoing`. Both mean not paid yet. The transaction also carries `_id`, `userId`, `customerEmail`, `gatewayReference` and timestamps.

Now authorize as **Bob** and call the same URL. Expect `400`, `"message": "Transaction not found"`. You cannot look at someone else's payment. Authorize as Ada again.

### B3. Pay with the Paystack test card

Open `authorizationUrl`. Choose card and enter:

| Field | Value |
| --- | --- |
| Card number | 4084 0840 8408 4081 |
| Expiry | any future date |
| CVV | 408 |

If Paystack asks for a PIN or OTP, use the values listed on Paystack's Test Payments page (paystack.com/docs/payments/test-payments).

After paying, Paystack sends your browser to `http://localhost:4000/api/payments/callback?reference=...`. Expect a page saying **Payment successful** with `₦5,000.00` and your reference. Opening the callback URL with `Accept: application/json` returns the JSON form:

```json
{
  "success": true,
  "data": { "status": "success", "message": "Payment verified", "transaction": { "status": "success", "channel": "card", "amount": 500000, "amountNaira": 5000 } }
}
```

If the browser shows an error instead, the callback could not reach the gateway: check that `PAYSTACK_CALLBACK_URL` in `payment-service/.env` uses the gateway port.

### B4. The wallet is credited by Kafka

Wait one or two seconds, then `GET /api/wallet/balance` as Ada. Expect:

```json
{ "success": true, "data": { "balance": 500000, "currency": "NGN", "balanceNaira": 5000 } }
```

Still `0` after 5 seconds means the event did not arrive. Check the Wallet Service terminal for a line starting `<- payment.succeeded`, and `payment-events` in the Kafka UI.

`GET /api/wallet/history` as Ada. Expect one entry. Every kobo field has a naira twin:

```json
{
  "success": true,
  "data": {
    "entries": [{
      "type": "credit",
      "source": "funding",
      "amount": 500000, "amountNaira": 5000,
      "balanceBefore": 0, "balanceBeforeNaira": 0,
      "balanceAfter": 500000, "balanceAfterNaira": 5000,
      "reference": "FUND-PAY-1731470000000-ab12cd34",
      "description": "Wallet funding",
      "metadata": { "paymentReference": "PAY-1731470000000-ab12cd34", "channel": "card" }
    }],
    "total": 1, "page": 1, "pages": 1
  }
}
```

### B5. Paying twice must not credit twice

Call `GET /api/payments/verify/{PAY_REF}` three times as Ada. Expect `200`, `"status": "success"`, `"message": "Payment already verified"` each time. Then check the balance: it must still be `500000`. If you set up the Paystack webhook, the webhook and the callback both fire for one payment, and this is the check that proves only one credit happened.

`GET /api/payments/my-transactions` as Ada lists the payment with `amountNaira: 5000`.

### B6. Emails

`GET /api/notifications` as Ada. Expect three notifications, newest first, all `status: "sent"`:

```json
{
  "success": true,
  "data": {
    "notifications": [
      { "channel": "email", "subject": "Wallet funded: ₦5,000.00", "status": "sent" },
      { "channel": "email", "subject": "Your PayPulse verification code", "status": "sent" },
      { "channel": "email", "subject": "Welcome to PayPulse!", "status": "sent" }
    ],
    "total": 3, "page": 1, "pages": 1
  }
}
```

Each item also has `userId`, `dedupeKey`, `sentAt` and timestamps; the email body is left out of this list. A `status` of `failed` means the Ethereal inbox could not be created (no internet from the Notification Service); the reason is in the terminal.

### B7. A failed card (optional)

Repeat B1 with `{ "amount": 100000, "purpose": "wallet_funding" }` and pay with Paystack's failure card **4084 0800 0067 1803**, expiry 10/27, CVV 180. Then call verify for the new reference. Expect `status` of `failed` (or `pending` if you abandoned the page), and the balance stays `500000`. No `payment.succeeded` event is published.

## Part C: moving money

Starting point: Ada has 500000 kobo (₦5,000), Bob has 0. Authorize as Ada.

### C1. Transfer ₦1,000 to Bob

`POST /api/wallet/transfer`, with Bob's id from A3 and the header \`Idempotency-Key: transfer-0001\`.

```json
{ "toUserId": "BOB_ID", "amount": 100000, "description": "Lunch" }
```

Expect `200`:

```json
{
  "success": true,
  "message": "Transfer successful",
  "data": {
    "transferGroupId": "TRF-1731471000000-9f3a1c2b",
    "amount": 100000,
    "newBalance": 400000,
    "amountNaira": 1000,
    "newBalanceNaira": 4000
  }
}
```

`GET /api/wallet/history` as Ada now starts with a debit entry. The two sides of the transfer share the `transferGroupId`; the debit reference ends `-D` and the credit on Bob's side ends `-C`.

```json
{
  "type": "debit", "source": "transfer",
  "amount": 100000, "amountNaira": 1000,
  "balanceBefore": 500000, "balanceBeforeNaira": 5000,
  "balanceAfter": 400000, "balanceAfterNaira": 4000,
  "reference": "TRF-1731471000000-9f3a1c2b-D",
  "transferGroupId": "TRF-1731471000000-9f3a1c2b"
}
```

**C1b. The double-click test.** Send the exact same transfer again with the same header `transfer-0001`. Expect `200` with message `Transfer already processed (duplicate request ignored)`, `"replay": true` and the same `transferGroupId` (it looks like `TRF-<ADA_ID>-transfer-0001`). Ada's balance must still be `400000`, not `300000`. Then try two more:

- Header `transfer-0001` with a different amount (for example `200000`): `409`, `This Idempotency-Key was already used for a different transfer. Use a new key.` Balance unchanged.
- No header at all: `400`, `Idempotency-Key header is required...`

### C2. Bob received it

Authorize as Bob. `GET /api/wallet/balance`. Expect:

```json
{ "success": true, "data": { "balance": 100000, "currency": "NGN", "balanceNaira": 1000 } }
```

Bob's `GET /api/wallet/history` shows one `credit` with `source: "transfer"`. Authorize as Ada again.

### C3. Transfers that must fail

Send each row with a header such as `Idempotency-Key: fail-0001` (use a new label for each row). Leaving the header off entirely returns `400`, `Idempotency-Key header is required...`.

| Send as Ada | Expect |
| --- | --- |
| `{ "toUserId": "BOB_ID", "amount": 99999999 }` | `400` `{ "success": false, "message": "Insufficient balance" }` |
| `{ "toUserId": "ADA_ID", "amount": 1000 }` | `400` `"message": "You cannot transfer to yourself"` |
| `{ "toUserId": "000000000000000000000000", "amount": 1000 }` | `404` `"message": "Recipient wallet not found"` |
| `{ "toUserId": "BOB_ID", "amount": 10.5 }` | `400` `"message": "Validation failed"`, error says amount must be an integer |

After all four, Ada's balance must still be `400000`. Failed requests never move money.

### C4. Pay for an order from the wallet

`POST /api/payments/wallet-pay` as Ada, with the header `Idempotency-Key: order-1001-pay-1`. This is the call where the Payment Service asks the Wallet Service over HTTP and waits for the answer.

```json
{ "amount": 150000, "relatedEntity": "order-1001" }
```

Expect `200`:

```json
{
  "success": true,
  "data": {
    "status": "success",
    "transaction": {
      "reference": "PAY-1731472000000-5e6f7a8b",
      "provider": "wallet",
      "purpose": "order_payment",
      "status": "success",
      "amount": 150000,
      "amountNaira": 1500,
      "currency": "NGN",
      "customerEmail": "ada@example.com",
      "metadata": { "relatedEntity": "order-1001" }
    }
  }
}
```

Then `GET /api/wallet/balance`. Expect `250000` (₦2,500). Wait five seconds and check again: it must stay `250000`. The `payment.succeeded` event for a wallet-paid order must not credit the wallet back.

The wallet history entry is a `debit` with `source: "purchase"` and `reference` equal to the payment's reference.

**Double-click test.** Send the same request again with the same header `order-1001-pay-1`. Expect `200` with `"replay": true`, and the balance stays `250000`: one order, one charge. The same header with a different `amount` or `relatedEntity` gives `409`. For the failure cases below, use a new header each time (`order-1002-pay-1`, and so on).

Failure cases for the same endpoint:

| Body | Expect |
| --- | --- |
| `{ "amount": 99999999, "relatedEntity": "order-1002" }` | `400` `{ "success": false, "message": "Insufficient balance" }` |
| `{ "amount": -5 }` | `400` `"message": "Validation failed"`, errors for `amount` and the missing `relatedEntity` |

### C5. Emails after this part

`GET /api/notifications` as Ada gains **You sent ₦1,000.00** and **Payment successful: ₦1,500.00**. As Bob it gains **You received ₦1,000.00**. The wallet-paid debit sends no wallet email of its own, only the payment one.

### C6. State after Part C

| User | Balance (kobo) | Balance (naira) |
| --- | --- | --- |
| Ada | 250000 | 2500 |
| Bob | 100000 | 1000 |

## Part D: withdrawal (manual payout)

Starting point: Ada has 250000 kobo (₦2,500), Bob has 100000. Real bank payout is not built yet. A withdrawal takes the money out of the wallet at once and returns instructions for someone to pay it by hand. Authorize as Ada.

### D1. Requests that must be refused

Every withdraw request needs a header: use `Idempotency-Key: withdraw-0001` for D2. For the refused requests below, any label works (`refuse-0001`, `refuse-0002`...), since a refused request holds no money.

`POST /api/wallet/withdraw`

| Body (add `bankName`, `accountName` as in D2) | Expect |
| --- | --- |
| `accountNumber` is `"123"` | `400` `"message": "Validation failed"`, error `accountNumber must be a 10-digit NUBAN` |
| `amount` is `5000` | `400` `"message": "Minimum withdrawal is ₦100.00"` |
| `amount` is `99999999` | `400` `"message": "Insufficient balance"` |

Ada's balance must still be `250000` afterwards.

### D2. Request a real withdrawal of ₦2,000

Send this with the header `Idempotency-Key: withdraw-0001`.

```json
{
  "amount": 200000,
  "bankName": "GTBank",
  "accountNumber": "0123456789",
  "accountName": "Ada Obi",
  "narration": "Rent"
}
```

Expect `202` (accepted, not completed). Save `data.manualPayment.paymentReference` as `WDR_REF`.

```json
{
  "success": true,
  "message": "Withdrawal request received. Automated payout is not enabled yet, so it will be paid out manually.",
  "data": {
    "withdrawal": {
      "reference": "WDR-1731473000000-c1d2e3f4",
      "amount": 200000,
      "amountNaira": 2000,
      "currency": "NGN",
      "status": "pending_manual",
      "bank": { "bankName": "GTBank", "accountNumber": "0123456789", "accountName": "Ada Obi" },
      "narration": "Rent",
      "processedBy": null,
      "payoutReference": null
    },
    "manualPayment": {
      "required": true,
      "status": "pending_manual",
      "instruction": "Automated payout is not enabled yet. Operations must manually pay ₦2,000.00 to the account below, then mark this withdrawal as paid.",
      "payTo": { "bankName": "GTBank", "accountNumber": "0123456789", "accountName": "Ada Obi" },
      "amount": { "kobo": 200000, "naira": 2000, "formatted": "₦2,000.00", "currency": "NGN" },
      "paymentReference": "WDR-1731473000000-c1d2e3f4",
      "narration": "Rent",
      "nextSteps": [
        "Pay ₦2,000.00 to Ada Obi (GTBank, 0123456789) using your bank app.",
        "Then an admin calls PATCH /api/wallet/withdrawals/WDR-1731473000000-c1d2e3f4/complete with the bank's transfer reference.",
        "If the payout cannot be made, an admin calls PATCH /api/wallet/withdrawals/WDR-1731473000000-c1d2e3f4/reject and the money returns to the wallet."
      ]
    },
    "wallet": { "balance": 50000, "currency": "NGN", "balanceNaira": 500 }
  }
}
```

`withdrawal` also carries `_id`, `userId`, `processedAt`, `note` and timestamps.

**Double-click test.** Send the exact same request again with the same header `withdraw-0001`. You get the same payload back with `"replay": true`, the same `WDR_REF`, and the balance is still `50000`: one hold, one record. The same header with a different amount gives `409`.

### D3. Money is held, nothing else moved

- `GET /api/wallet/balance` as Ada: `50000` (₦500).
- `GET /api/wallet/withdrawals` as Ada: one item with your `WDR_REF` and `status: "pending_manual"`.
- `GET /api/wallet/history`: a `debit` with `source: "withdrawal"` and `reference` equal to `WDR_REF`.
- `GET /api/notifications`: **Withdrawal requested: ₦2,000.00**. The email shows the account as ending `6789`, never the full number.

### D4. A normal user cannot use admin routes

As Ada: `GET /api/wallet/admin/withdrawals` and `PATCH /api/wallet/withdrawals/{WDR_REF}/complete` with body `{}`. Both return `403`:

```json
{ "success": false, "message": "Admin only" }
```

### D5. Make Bob an admin

In Atlas: Browse Collections, database `paypulse-auth`, collection `users`, Bob's document, change `role` from `user` to `admin`, save. Then **log in as Bob again** (A5) and authorize with the new token. The old token still says `user`; the role is read from the token. The login response now shows `"role": "admin"`.

### D6. Admin sees the pending payout

`GET /api/wallet/admin/withdrawals` as Bob. Expect `200`:

```json
{
  "success": true,
  "data": {
    "withdrawals": [{ "reference": "WDR-1731473000000-c1d2e3f4", "amount": 200000, "amountNaira": 2000, "status": "pending_manual", "bank": { "bankName": "GTBank", "accountNumber": "0123456789", "accountName": "Ada Obi" } }],
    "total": 1, "page": 1, "pages": 1
  }
}
```

Optional query: `?status=paid`, `?status=rejected` or `?status=all`.

### D7. Admin marks it paid

Pretend you sent ₦2,000 from your bank app. `PATCH /api/wallet/withdrawals/{WDR_REF}/complete` as Bob:

```json
{ "payoutReference": "GTB-TRF-889911", "note": "Paid via bank app" }
```

Expect `200`:

```json
{
  "success": true,
  "message": "Withdrawal marked as paid",
  "data": {
    "reference": "WDR-1731473000000-c1d2e3f4",
    "status": "paid",
    "processedBy": "BOB_ID",
    "payoutReference": "GTB-TRF-889911",
    "note": "Paid via bank app",
    "amount": 200000,
    "amountNaira": 2000
  }
}
```

Repeat the same call, then call `.../reject` on the same reference. Both return `404`, `"message": "No pending withdrawal with that reference"`. A payout cannot be completed twice, or both paid and rejected. Ada's balance stays `50000`, and her inbox gains **Withdrawal paid: ₦2,000.00**.

### D8. The rejection path

As Ada, request a second withdrawal (new header `Idempotency-Key: withdraw-0002`) with `"amount": 50000` (₦500, everything she has left) and the same bank details. Expect `202` and a new `WDR_REF`; her balance is `0`.

As Bob, `PATCH /api/wallet/withdrawals/{NEW_WDR_REF}/reject`:

```json
{ "note": "Account name does not match" }
```

Expect `200`:

```json
{
  "success": true,
  "message": "Withdrawal rejected and the money returned to the wallet",
  "data": { "status": "rejected", "note": "Account name does not match", "amount": 50000, "amountNaira": 500 }
}
```

Ada's balance is back to `50000`. Her history shows a `credit` with `source: "reversal"` and a reference ending `-REV`. Rejecting the same withdrawal again gives `404` and the balance stays `50000`: no double refund. Her inbox gains **Withdrawal rejected: ₦500.00** with the reason.

### D9. State after Part D

| User | Balance (kobo) | Balance (naira) |
| --- | --- | --- |
| Ada | 50000 | 500 |
| Bob | 100000 | 1000 |

## Part E: security and gateway checks

Swagger always sends your token once you authorize, so these checks use `curl.exe` in **Windows PowerShell**. Important: in PowerShell plain `curl` is a different tool (an alias of `Invoke-WebRequest`), so always type `curl.exe`. First set your values once, pasting the real ones you saved earlier:

```powershell
$ADA_TOKEN = "paste Ada's accessToken here"
$BOB_ID = "paste Bob's id here"
```

In Command Prompt (cmd) the same `curl.exe` commands work, but use `set ADA_TOKEN=...` and `%ADA_TOKEN%`, and write JSON bodies with doubled-up escaped quotes. Do E8 to E10 last: E8 and E9 stop a service, and E10 locks out login for up to 15 minutes.

### E1. Missing or bad token

```powershell
curl.exe -i http://localhost:4000/api/wallet/balance
curl.exe -i http://localhost:4000/api/wallet/balance -H "Authorization: Bearer abc"
```

Both return `401`. The first says `"message": "Missing or invalid Authorization header"`, the second `"message": "Invalid token"`. An expired token (older than 15 minutes) says `"message": "Token expired"`.

### E2. Internal routes are not reachable from outside

```powershell
curl.exe -i -X POST http://localhost:4000/api/wallet/internal/debit `
  -H "Authorization: Bearer $ADA_TOKEN" -H "Content-Type: application/json" `
  -d '{\"userId\":\"x\",\"amount\":100,\"reference\":\"hack-1\"}'
```

Expect `404`, `{ "success": false, "message": "Route not found" }`. The gateway hides every path containing `/internal/`, even with a valid token. The same call straight to port 4003 without the secret gives `403 Forbidden: internal only`.

### E3. A client cannot pretend to be someone else

```powershell
curl.exe -s http://localhost:4000/api/wallet/balance `
  -H "Authorization: Bearer $ADA_TOKEN" -H "x-user-id: $BOB_ID" -H "x-user-role: admin"
```

Expect Ada's balance (`50000`), not Bob's `100000`. The gateway deletes any `x-user-*` header the client sends and sets them again from the verified token.

### E4. Webhook signature

The webhook is public (Paystack has no token) but must carry a valid signature.

```powershell
curl.exe -i -X POST http://localhost:4000/api/payments/webhook/paystack `
  -H "Content-Type: application/json" -d '{\"event\":\"charge.success\"}'
curl.exe -i -X POST http://localhost:4000/api/payments/webhook/paystack `
  -H "Content-Type: application/json" -H "x-paystack-signature: abc" -d '{\"event\":\"charge.success\"}'
```

Both return `401`: first `{ "message": "No signature provided" }`, second `{ "message": "Invalid signature" }`. These replies are not wrapped in `success`.

For a correctly signed replay of a payment that already succeeded, use the PowerShell signing script in README section D (it computes the HMAC-SHA512 of the exact body and sends the file with `--data-binary`) with your real `PAY_REF`. Expect `200` with body `OK`, and Ada's balance unchanged: a replayed webhook never credits twice.

### E5. Request id follows a request everywhere

```powershell
curl.exe -i http://localhost:4000/api/wallet/balance `
  -H "Authorization: Bearer $ADA_TOKEN" -H "x-request-id: my-test-12345"
```

The response header `x-request-id: my-test-12345` comes back. Search your terminals for `my-test-12345`: the gateway and the Wallet Service each print a line.

```text
[gateway] my-test-12345 GET /api/wallet/balance -> 200 (14ms)
[wallet-service] my-test-12345 GET /api/wallet/balance -> 200 (6ms)
```

Without your own header the gateway generates one (a UUID).

### E6. Unknown routes and CORS

- `GET http://localhost:4000/nothing` returns `404`, `"message": "Route not found"`.
- Browser access from another site: `curl.exe -i -X OPTIONS http://localhost:4000/api/wallet/balance -H "Origin: http://localhost:3000" -H "Access-Control-Request-Method: GET"` includes `Access-Control-Allow-Origin: http://localhost:3000`. With `-H "Origin: http://evil.com"` that header is absent.
- Every response carries security headers such as `X-Content-Type-Options: nosniff` and no `X-Powered-By`.

### E7. Swagger merge

Open http://localhost:4000/openapi.json. It must list paths from all four services, and no path containing `/internal/`.

### E8. Circuit breaker: a service goes down

Stop the Wallet Service (Ctrl+C in its terminal). Then call `GET /api/wallet/balance` as Ada repeatedly.

| Call | Expect |
| --- | --- |
| 1 to 5 | `502` `{ "success": false, "message": "wallet service is unreachable", "requestId": "..." }` |
| 6 onward | `503` `{ "success": false, "message": "wallet service is temporarily unavailable. Please retry shortly.", "requestId": "..." }` with header `Retry-After: 30` |

While it is down, `GET /health` returns `503`, `"status": "degraded"`, with `wallet` marked `down` and its `circuit` showing `open`. Other services keep working: `GET /api/payments/my-transactions` still returns `200`.

Start the Wallet Service again. Within about 30 seconds the next call gets through and returns `200`, and `/health` shows `circuit: "closed"` again.

### E9. Kafka keeps events while a service is down

1. Stop the Wallet Service.
2. Register a third user (`cara@example.com`). The Notification Service still sends her emails.
3. In the Kafka UI, open Consumers, then `wallet-service-auth`. Lag shows `1` or more.
4. Start the Wallet Service. Its terminal prints `<- user.registered from auth-events ...` and the lag returns to `0`.

The event waited in Kafka until the consumer came back. Nothing was lost.

### E10. Rate limit (last)

```powershell
1..25 | ForEach-Object {
  curl.exe -s -o NUL -w "%{http_code} " -X POST http://localhost:4000/api/auth/login -H "Content-Type: application/json" -d '{\"email\":\"ada@example.com\",\"password\":\"wrong-pass\"}'
}
```

Expect `401` for each attempt until the limit of 20 per 15 minutes for login, register and verify-otp together is used up (your earlier registers, verify and logins count), then `429` with `{ "success": false, "message": "Too many attempts, please try again in 15 minutes." }`. Restarting the gateway resets the counter.

## Final checklist

### Expected end state (before E9 and E10)

| Check | Expected |
| --- | --- |
| Ada's balance | 50000 kobo, 500 naira |
| Bob's balance | 100000 kobo, 1000 naira |
| Ada's ledger, oldest first | funding +500000, transfer −100000, purchase −150000, withdrawal −200000, withdrawal −50000, reversal +50000 |
| Ada's withdrawals | one `paid` (200000), one `rejected` (50000) |
| Ada's payments | one `paystack` `success` (500000), one `wallet` `success` (150000), plus any failed test |
| Money created or lost | none: total in wallets equals ₦5,000 funded minus ₦2,000 paid out and ₦1,500 spent on the order |

### Events you should see in the Kafka UI

| Step | Topic | Event |
| --- | --- | --- |
| A2, A3 register | `auth-events` | `user.registered`, `otp.requested` (one pair per user) |
| B3 payment succeeds | `payment-events` | `payment.succeeded` (provider `paystack`, purpose `wallet_funding`), exactly one per payment |
| B4 wallet credited | `wallet-events` | `wallet.credited` (source `funding`) |
| C1 transfer | `wallet-events` | `wallet.debited` and `wallet.credited` (source `transfer`) |
| C4 wallet-pay | `payment-events` | `payment.succeeded` (provider `wallet`, purpose `order_payment`) |
| D2 withdraw | `wallet-events` | `withdrawal.requested`, and no `wallet.debited` |
| D7 complete | `wallet-events` | `withdrawal.completed` |
| D8 reject | `wallet-events` | `withdrawal.rejected`, and no `wallet.credited` |

In Consumers, every group (`wallet-service-auth`, `wallet-service-payments`, `notification-service-auth`, `notification-service-payments`, `notification-service-wallet`) should show lag `0` when you are not mid-test.

### Which email each step sends

| Step | Who gets it | Subject |
| --- | --- | --- |
| A2, A3 | the new user | `Welcome to PayPulse!` and `Your PayPulse verification code` |
| B3 | Ada | `Wallet funded: ₦5,000.00` |
| C1 | Ada and Bob | `You sent ₦1,000.00` and `You received ₦1,000.00` |
| C4 | Ada | `Payment successful: ₦1,500.00` |
| D2 | Ada | `Withdrawal requested: ₦2,000.00` |
| D7 | Ada | `Withdrawal paid: ₦2,000.00` |
| D8 | Ada | `Withdrawal requested: ₦500.00`, then `Withdrawal rejected: ₦500.00` |

### If a step does not behave

| Symptom | Look at |
| --- | --- |
| `502` / `503` from the gateway | `GET /health` shows which service is down; start it |
| `Paystack: ...` error on initialize | the key in `payment-service/.env`; restart the Payment Service |
| Paid, but balance stays 0 | Wallet Service terminal for `<- payment.succeeded`; Kafka UI lag on `wallet-service-payments`; a line `GIVING UP on credit funding` means the credit failed 4 times and needs the error above it |
| Emails `failed` | Notification Service terminal: Ethereal needs internet access; a user created before the service started has no stored contact |
| `401` on everything | token older than 15 minutes, or `JWT_SECRET` differs between `auth-service/.env` and `gateway/.env` |
| `403 Admin only` after editing the role | you are still using the old token: log in again |
| `400 Validation failed` | the `errors` array names the field; amounts must be whole numbers of kobo |

Two more you may meet on money endpoints: `400 Idempotency-Key header is required` means the header is missing or not 8 to 64 characters of letters, digits, `-` or `_`; `409 ... already used for a different ...` means you reused a label for a different request, so pick a new label. A `502` on wallet-pay that says to retry with the SAME key means the wallet did not answer in time: retry the identical request with the identical header, never a new one.

Send me the first error line, the step number and the terminal it came from, and I can pinpoint the cause.
