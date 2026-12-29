> **TypeScript migration note:** this codebase has been fully converted from
> JS/JSX to strict TypeScript (`.ts`/`.tsx`). All shared domain types live in
> `src/types.ts`. Run `npm run typecheck` to type-check without emitting,
> `npm run lint` to lint, and `npm run build` to type-check + produce a
> production bundle (route-level code splitting via `React.lazy`, vendor
> chunk splitting for ExcelJS/QR libs — see `vite.config.ts`). No
> business logic or UI was changed as part of the migration.

# TrackPaint — Acme Paints Frontend

React frontend for the Acme/ABC Paints TrackPaint system, backed by the
Express/MongoDB API in the companion backend project.

## Run it

```
npm install
npm run dev        # http://localhost:5173
```

Local demo accounts are optional and must be explicitly enabled for an isolated development/test database using `SEED_DEMO_ACCOUNTS=true` in the backend environment. Demo login buttons are development-only; never use demo accounts in production.

## What's here

- **All 10 modules**, ported to routed pages with role-based access:
  Manufacturing (3 tabs: **Start Batch** with per-size MRP entry, **Manage
  Products** with separate Add Product and Product List sections, and
  **Activate QR**), Warehouse (dispatch + shortage report), Dealer Sale
  (receive stock, sell to customer, returns, my stock), Customer Verify,
  Dashboard, Full Product Log, Dealer Purchase History Lookup, Accessories,
  Dealer Portal (orders/ledger/vouchers), Sales Team (rep booking + targets).
- **MRP is entered per batch, not per product.** The Product Master only
  stores which sizes a product comes in — the actual ₹ price for that size
  is typed in on the Start Batch form every time a batch is produced, since
  price can change between production runs. `startBatch()` requires it and
  stores it on the batch record; labels, Verify, and Batch History all read
  MRP from the batch, not from the product catalog.
- **Product master is part of Manufacturing**, not a separate section —
  admins add/edit products (Name, Item Code, Size+MRP, USP) right where
  they start batches. Manufacturer details (Manufactured By, Address,
  Email, Website, Helpline) are pre-filled from `COMPANY_INFO` in
  `constants.ts` every time, since they're the same for every product.
- **10 paint products + 5 accessories pre-seeded** — Paint: READY SHADE,
  NIVA Acrylic Emulsion, LAVISH Shine, FINE COAT Primer, RIO SHINE, NIVA
  Acrylic Distemper, DESIRE SHINE, DAMP PROTECT, RIO ULTRA Weatherproof,
  RIO Exterior Emulsion. Accessories: Paint Brush, Paint Roller, Thinner,
  Wall Putty, Distemper — these run through the exact same batch/QR/
  activation pipeline as paint, just with a different **unit** (L / KG /
  Pcs) and unit-appropriate sizes (e.g. "9 inch" for a roller, "20KG" for
  putty). MRPs weren't supplied for the accessories yet, so set them per
  batch on Start Batch before printing labels or going live.
- **Unit-aware product master.** Every product now has a `unit` (Litre /
  Kilogram / Pieces) and a free-text size list matching that unit — Add
  Product and Product List use a tag-style size builder instead of a fixed
  L-only checkbox set, so a size like "4 inch" or "20KG" is just as valid
  as "20L".
- Manufacturing Date is captured per-batch on Start Batch, not on the
  product record, since the same product is produced on many different
  dates.
- **Receiving stock happens on the dealer's side, not the warehouse's** —
  warehouse staff dispatch from the factory, but only the dealer is
  physically present to scan what actually arrives at their shop. That scan
  is what reconciles against the dispatch and flags shortages.
- Every field the client asked for shows up on the **Customer Verify page**
  — that's the compliance-facing display point where a scanned unit's full
  info (including its batch's manufacturing date) is shown.
- **Same business rules as the demo**, preserved exactly: scan-based
  dispatch/receive reconciliation with shortage flagging, carton-vs-single
  QR modes, dealer ledger balance math, order approval flow.
- **Same visual identity** — the ink/blue/ochre/green/violet palette and
  Archivo/Inter/IBM Plex Mono type system are carried over as Tailwind
  tokens (`tailwind.config.js`), not reskinned.
- **Signed QR codes** (`src/lib/qr.ts`) — every product/carton ID now
  carries an HMAC-based signature so a scanner can detect a hand-typed or
  altered code, not just look up an ID.

- **Bucket-linked painter rewards** — coupons are generated from a paint
  manufacturing batch, printed with their Bucket IDs, activated by scanner,
  and claimed against the dispatched bucket's dealer. Duplicate coupon
  mappings and claims are rejected by backend database constraints.
- **Manufacturer Tracking dashboard** — manufactured and dispatched bucket
  totals, dealer/product stock (including in-transit units), exact paginated
  dealer bucket lists, dealer-attributed claims, and paid rewards.
- **QR replacement history** — damaged bucket labels can be reprinted with
  the same signed Bucket ID; the reason, actor, and timestamp are recorded
  alongside QR activation events.

## Frontend/backend integration

`src/lib/apiClient.ts` owns the staff REST client, access-token refresh, and
typed API methods. Painter OTP sessions use a separate client in
`src/lib/rewardApi.ts`, so painter authentication cannot mix with staff
sessions. Manufacturing, warehouse dispatch, painter rewards, and the
manufacturer dashboard share `Product.qr` as the Bucket ID.

```
src/
  lib/
    apiClient.ts     ← authenticated staff API
    rewardApi.ts     ← separate painter OTP/session API
    qr.ts            ← QR URL/scanning helpers; signing is server-side
    constants.ts     ← roles, product master, company info
  context/
    AuthContext.tsx  ← access-token and refresh-cookie session handling
  routes/
    ProtectedRoute.tsx ← UI-level guard; backend must re-check role too
  components/
    ui/              ← Button, Field, Table, StatusPill, etc.
    layout/          ← TopBar, ConveyorTracker, PageShell
  pages/              ← one folder per module
```

Set `VITE_API_URL` to the backend API base (for example,
`http://localhost:5000/api`) and `VITE_PUBLIC_URL` to the public frontend
origin before printing reward coupons.

## Production integration notes

- The backend creates and signs bucket QR codes. Do not use the development
  signer in `src/lib/qr.ts` to create production identifiers or signatures.
- Server routes enforce roles, stock transitions, one coupon per Bucket ID,
  and one reward claim per coupon/bucket. Frontend route guards are only a
  user-experience layer.
- RazorpayX payouts, webhook handling, SMS configuration, and database
  index setup are documented in the backend's `REWARD_MODULE.md`.

## QR activation workflow

Every unit is produced **inactive**. It cannot be dispatched, and never
shows up as in-transit or missing stock, until someone at the factory
activates it on the **Activate QR** tab (Manufacturing → Activate QR).
Two ways to activate:
- **Type / Barcode Scanner Gun** — type the code, or plug in a handheld
  USB/Bluetooth barcode scanner (the DMart-checkout-counter kind). These
  work in "keyboard emulation" mode — the scanner just types the code into
  the focused text box and presses Enter, exactly like a person typing. No
  extra integration needed; the field refocuses itself after every scan so
  you can keep firing scan after scan without touching the mouse.
- **Scan with device camera** — uses the laptop/phone's built-in camera via
  `html5-qrcode` to visually decode the QR and activate it automatically,
  no separate scanner hardware needed. Browsers only allow camera access on
  `https://` or `localhost` — works out of the box in `npm run dev` but
  needs HTTPS once deployed.

Scanning a carton QR (either method) activates every unit inside it in one
go. This is the loss-prevention step the client asked for: if a label is
damaged or lost before it's ever scanned, the system record for it still
exists for audit, but it can never enter transit and therefore can never
generate a false shortage or phantom stock count. `dispatchByQuantity` and
`addDispatchScan` in `dataService.ts` both enforce `active === true` before
allowing dispatch.

## Labels & individual QR

Print Labels (Manufacturing → Start Batch → Print labels) now shows the
full key-value detail block under every QR — Item Code, Size, MRP, Mfg
Date, Manufactured By, Address, Email, Website, Helpline — not just a
one-line caption. In Carton QR mode, each carton label has a **Show
Individual QR** button that opens the individual unit QRs inside that
carton, each with the same full detail block and its own activation status
— so a carton can still be handled in bulk while every bucket inside it
keeps a separate, scannable, printable identity.

Activate QR also lists **every produced QR with its current status**
(active/inactive), searchable by QR, batch, or product — so the factory
can see at a glance what's still pending before dispatch.

## Orders, GST invoices, and purchase history

Orders now hold **multiple line items** (product + size + qty, MRP
optional per line) instead of one product per order — a dealer or sales
rep can book a mixed basket in one go. MRP is optional: if every line has
one, the order carries a computed subtotal/18% GST/total; if any line is
missing MRP, those stay null and no invoice auto-generates (admin can
still bill manually via the ledger).

When admin **approves** an order that has a computed total, a GST invoice
is generated automatically — a `CHARGE` entry is posted to that dealer's
ledger with the invoice ID, subtotal, GST, and itemized lines, and the
order is stamped with that `invoiceId`. `GST_RATE` (18%) lives in
`constants.ts`.

`getDealerPurchaseHistory(dealer)` is the single source every purchase
history view reads from — it returns that dealer's full order list (any
status, any booker) plus their ledger (invoices + payments) plus their
balance. The same function backs:
- **Sales Team → Dealer Purchase History** — a rep looking up one of their
  own dealers.
- **Dealer Portal → 📜 Purchase History** — a dealer viewing their own
  full history, including orders a rep booked on their behalf.
- **Dealer Portal → Orders Booked By Me** — filtered to just the orders the
  dealer placed themselves (`bookedBy === null`), separate from the full
  history above.
- **Dealer Purchase History Lookup** — a separate admin module with dealer
  invoices, rate history and orders, each paginated in 10-row pages.

Dashboard also adds **All Dealers — Payment Status** (billed/paid/
outstanding per dealer, reusing `getAllDealersPaymentStatus()`) and
**⚠ Shortage Report** (the same dispatched-but-never-received data as
Warehouse's Shortage Report, surfaced here too for a manufacturer-level
view) and renamed **📥 Pending Dealer Orders — Approve / Reject**. The QR-level
Full Product Log is a separate admin sidebar module with search, status
filters, newest-first ordering, and pagination.

## Paint bucket and rewards flow

Manufacturing creates an individual signed QR and Bucket ID for every unit.
Sticker replacements keep the Bucket ID, rotate its signed QR version so the
old sticker stops working, and append to that bucket's activation/replacement
history. In Painter Rewards, coupons link to unique paint buckets. Warehouse
dispatch assigns each bucket to a registered dealer and tracks it as in
transit until receipt. Dealer receipt adds it to on-hand stock; sale removes
it immediately, while the original dealer assignment remains for painter
reward attribution.
