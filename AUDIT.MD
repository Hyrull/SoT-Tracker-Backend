# Audit: sot-tracker-backend

Date: 2026-12-14 · Commit: `4138612` (main) · Scope: every file under `server.js`, `src/`, `Dockerfile`, `docker-compose.yml`, `.dockerignore`, `package.json`, plus `npm audit`.
Method: manual read of all ~1200 lines of JS, `npm audit --omit=dev`, a small Mongoose experiment for the Map findings (no live DB / no running server). Nothing was changed in the code.

## Summary

| # | Sev | Area | Finding |
|---|-----|------|---------|
| 1 | High | Bug | `dataUpdate` destructures 3 results from a 2-item `Promise.all`: overview is never saved |
| 2 | High | Security | RAT token (session cookie) can end up in logs via raw axios errors |
| 3 | High | Bug / privacy | `deleteUser` never deletes the `UserData` document |
| 4 | High | Security | No rate limiting anywhere (login, signup, and the upstream-hitting update endpoint) |
| 5 | High | Deps | `npm audit`: 5 vulns (3 critical via the mongodb driver, 2 moderate via `qs`) |
| 6 | Med | Bug | `userRatUpdate` silently wipes the RAT token on non-string input and still returns 201 |
| 7 | Med | Bug | `profOverviewFetchSoT` catch block references an undefined variable |
| 8 | Med | Security | Account enumeration (login messages + timing, signup 500 on duplicate) |
| 9 | Med | Security | Raw error messages / stack traces returned to the client |
| 10 | Med | Security | `.dockerignore` does not exclude `.env`; container runs as root with nodemon, Node 20 (EOL) |
| 11 | Med | Reliability | No axios timeout on any upstream call |
| 12 | Med | Bug | Signup is not atomic (User saved, UserData can fail) |
| 13 | Low | Misc | Smaller bugs, input validation, optimizations and cleanups: see sections 1.6 to 6 |

---

## 1. Bugs

### 1.1 [High] Profile overview is never saved (`src/controllers/dataUpdate.js:26`, `:52`)
```js
const [commendations, ledgers, overview] = await Promise.all([
  emblemUpdate(decryptedRat),
  // ledgersUpdate(decryptedRat),
  profOverviewUpdate(decryptedRat)
])
```
Ledgers were commented out of the array but not out of the destructuring. Result: `ledgers` holds the overview payload and `overview` is `undefined`. Line 52 then does `userData.overview = overview`, which unsets the field. `GET /api/data/overview` therefore returns nothing (`res.json(undefined)`) for every user after any refresh. I confirmed that assigning `undefined` to the Map path leaves it `undefined` on a UserData doc.
**Fix:** `const [commendations, overview] = await Promise.all([...])` and keep the ledgers line commented alongside. (If the frontend currently ignores overview, this has been silently broken since ledgers were disabled.)

### 1.2 [High] `deleteUser` does not delete the user's data (`src/controllers/deleteUser.js:32`)
```js
await deletingUserProfile.deleteOne(), deletingUserData.deleteOne()
```
Comma operator: only the first call is awaited. In Mongoose 8, `doc.deleteOne()` returns a lazy `Query` (it only executes on `await`/`.then`/`.exec`; verified in `node_modules/mongoose/lib/model.js:774-814`), so the `UserData` delete never runs. The API answers "User and user data successfully deleted." while the user's `sotData`, overview, pins and score stay in the DB. That is also a privacy/GDPR problem (right to erasure) since the data is tied to a `userId` that no longer resolves.
**Fix:** `await Promise.all([profile.deleteOne(), data.deleteOne()])`. Also drop the early `404` when `UserData` is missing so a half-created account can still be deleted (see 1.5), and delete `UserData` first so a failure leaves a recoverable state.

### 1.3 [Med] `userRatUpdate` can wipe the RAT token and report success (`src/controllers/userRatUpdate.js:7-25`)
`encrypt()` returns `null` on any failure, including `cipher.update()` throwing a `TypeError` when `ratToken` is a number/object/array (the body is never type-checked). The controller doesn't check the result, so `user.ratToken = null` is saved and the client gets `201 Rat token updated successfully`. No length cap either: a multi-MB string is accepted and stored.
**Fix:** `typeof ratToken !== 'string'`, trim, cap length (a few KB is plenty), 400 on failure; `if (!encryptedRat) return 500`.

### 1.4 [Med] `profOverviewFetchSoT.js:35` references `error`, but the catch variable is `err`
Any non-302 failure (SoT down, timeout, 403) throws a `ReferenceError` from inside the catch block instead of the intended `{ type: 'FetchError' }`. `dataUpdate` then returns the generic "An unknown error occurred." and never reaches the 5xx -> 503 mapping that `emblemUpdate` does for commendations. Fix `err.message` / `err.response?.status`.

### 1.5 [Med] Signup is not atomic (`src/controllers/user.js:31-32`)
`user.save()` then `userData.save()`. If the second fails (DB blip), the account exists without a `UserData`, every data route returns 404 "User not found", and re-signup is blocked by the unique email. Combined with 1.2 the user can't even delete the account. Either save `UserData` first and roll back on failure, create it lazily (upsert) in the data controllers, or use a transaction (needs a replica set; Atlas has one).

### 1.6 [Low] Missing `await userData.save()` call parens (`src/controllers/scoreGet.js:29`)
Known wart. The branch is also effectively dead: `score` is a nested path, so `userData.score` is always a truthy object on a Mongoose doc. Delete the block.

### 1.7 [Low] "Empty Map" checks never fire (`emblemListGet.js:12`, `scoreGet.js:16`)
`Object.keys(user.sotData)` on a `MongooseMap` returns internal keys (`$__parent`, `$__path`, ...; verified), never an empty array. The `undefined` case works (fresh account), but an existing-but-empty Map would be returned as `{}` instead of 204. Use `.size`, or `.lean()` (see 3.2) where the Map becomes a plain object and `Object.keys` is correct.

### 1.8 [Low] `scoreGet` returns `percentage` as a string (`toFixed`) in one branch and a number (`0`) in another (`scoreGet.js:35-37` vs `:22`). Use `Number(x.toFixed(2))`.

### 1.9 [Low] `decrypt()` returning `null` is not checked (`dataUpdate.js:22`)
A bad key / corrupted ciphertext sends `Cookie: rat=null` upstream, producing a misleading "Invalid rat token". Return 500 (or 400 "re-enter your RAT") when `decryptedRat` is falsy, and do it before any network call.

### 1.10 [Low] `dataUpdate` ordering
Upstream fetches run before `UserData` is looked up (`:26` vs `:33`). If the doc is missing you still hit SoT three times and then 404. Load both docs first (they're independent: `Promise.all`), then fetch.

### 1.11 [Low] Other
- `app.js:17`: stray `+` before `app.use(cors(` (known wart; harmless unary plus, remove).
- `emblemFetchSoT.js`, `ledgersFetchSoT.js`, `profOverviewFetchSoT.js`: duplicate `Referer` key in the header object (known wart).
- `emblemUpdate.js:116`: merge matches unlocks to emblems by `DisplayName` only; two emblems with the same name (across campaigns) would both take the first match. Fine today, fragile if Rare reuses a title.
- `User.createdAt` is a `String` holding an ISO date and `UserData.lastUpdated` is a `Date` receiving an ISO string. Prefer `{ timestamps: true }`; low priority (changing the type needs a migration for existing docs).
- `dataRoutes.js`: `const router = Router()` sits above the `import` that defines `Router`. Works because imports are hoisted, but reads like a bug.
- Dead code: `getUserEmblems` (exported, never imported), `changesSinceLastUpdate` schema field, `sotLedgers` only read by an endpoint that returns `undefined`/`null` now. Left alone on purpose per your "don't delete experiments" rule; flagging only.

---

## 2. Security

### 2.1 [High] RAT token can leak into logs
The RAT is the user's SoT session cookie; you encrypt it at rest, but it is sent in a `Cookie` header on every upstream call, and Axios errors carry the full request config.
- `emblemFetchSoT.js:36` rethrows the raw `err` for any non-302 failure (403/429/timeout/network). `dataUpdate.js:66` then does `logger.error('Error in dataUpdate:', err)`, which `console.error`-inspects the whole AxiosError, including `config.headers.Cookie` (`rat=<plaintext>`) and `request._header`.
- `ledgersFetchSoT.js:35` does the same directly (`logger.error(..., err)`); currently dormant because ledgers are disabled, but it comes back as soon as they're re-enabled.
Anyone with log access (host, Docker logs, any log shipping) gets live session cookies. 5xx is mapped to a clean error so it is mostly 4xx/network errors that leak.
**Fix:** log `err.message` and `err.response?.status` only, and throw a sanitized `{ type: 'FetchError', message }` from every fetcher, like the ledgers/overview ones already intend.

### 2.2 [High] No rate limiting / abuse controls
- `POST /api/auth/login`: unlimited password guessing; each attempt also costs a bcrypt compare (CPU).
- `POST /api/auth/signup`: unlimited account creation (DB growth, bcrypt CPU).
- `PATCH /api/data/update`: each call makes 2 requests to seaofthieves.com with the user's cookie and rewrites a large document. A script (or a double-click) can hammer SoT from your server IP, which risks an IP ban for everyone, and can be used as a cheap DoS on your DB.
**Fix (stay hand-rolled/minimal):** a ~20-line in-memory limiter (per IP for auth routes, per `userId` for update) or `express-rate-limit`. For update, also enforce a cooldown from `lastUpdated` (for example 60s -> 429). If you sit behind Render/Cloudflare, set `app.set('trust proxy', 1)` or all clients share one IP.

### 2.3 [Med] Account enumeration
- Login returns `'User not found!'` vs `'Incorrect email and/or password!'` (`user.js:54` vs `:60`). The unknown-email path also skips bcrypt, so it is measurably faster. Return one message and compare against a dummy hash when the user is missing.
- Signup duplicate email surfaces as `500` with `mongoose-unique-validator`'s message (`user.js:36`). It should be a `409` (the style guide's own convention) and still reveals existence; accepted trade-off for a hobby site, but note it.

### 2.4 [Med] Internal error text returned to clients
- `user.js:36`, `:76`: `error.message` from Mongoose/driver sent to the client.
- `deleteUser.js:38`: `` `Error deleting user's data: ${error}` ``.
- No fallback error middleware and no `NODE_ENV=production` (Dockerfile/compose don't set it). A malformed JSON body makes `express.json()` throw and Express's default handler returns an HTML page **with the stack trace and file paths** to the client. Add a tiny 4-arg error handler (JSON `{ error }`, log server-side) and a `404` catch-all; set `NODE_ENV=production`. Also `app.disable('x-powered-by')`.

### 2.5 [Med] Container hygiene
- `.dockerignore` lacks `.env` (and `.env.*`, `logs`). `COPY . .` bakes your secrets (Mongo URI, `JWT_SECRET`, `RAT_ENCRYPTION_KEY`) into the image layers. Harmless while the image stays local, a leak if it is ever pushed.
- Runs as root; no `USER node`.
- Runs `nodemon` in "prod" (`Dockerfile:14`, compose `command`). nodemon is a devDependency-class tool listed in `dependencies`; it watches files and restarts on change, and the compose bind-mount means the container runs whatever is on the host.
- `FROM node:20`: Node 20 reached end-of-life in April 2026, so no more security patches. Your local machine already runs Node 26, so the Docker image is the only place still on 20. Move to `node:22-slim` (or 24 LTS).
- `npm install --build-from-source` is unnecessary (bcrypt 6 ships prebuilt binaries) and slows builds. Use `npm ci --omit=dev`.

### 2.6 [Med] JWT handling
- Secrets are only read lazily (`process.env.JWT_SECRET` inside the request path). If it is unset, login 500s and every authed route 401s with no hint why. Fail fast at startup like `crypto.js` does (also `MONGODB_LOGIN`).
- 336h (14 day) tokens with no revocation: a stolen token (it lives in `localStorage` on the frontend, so any XSS exposes it) works for two weeks, and survives password changes (there is no change-password endpoint) and account deletion (data routes then 404, but `ratUpdate` and others stay reachable until the token expires). Options: shorter expiry + refresh, or a `tokenVersion` on `User` checked in `auth.js`.
- `verify()` doesn't pin `algorithms: ['HS256']`. With a string secret the library already rejects `none` and asymmetric algs, so this is defense-in-depth only.
- `auth.js:12`: `split(' ')[1]` doesn't check the `Bearer` scheme; harmless.

### 2.7 [Low] Input validation gaps
- `pinnedController.js:38`, `:90`: `faction` / `emblem` / `campaign` are used straight from the body. Mongoose casts to String and throws `CastError` (-> 500) for objects; no length cap and no cap on array size, so one user can grow their document without bound (16 MB BSON limit -> `save()` failures). Check `typeof === 'string'`, cap length (~100) and count (~500, same spirit as your cache caps).
- `addPinned` doesn't verify the emblem actually exists in the user's `sotData`.
- Nickname is trimmed and length-capped but not otherwise sanitized, and it is embedded in the JWT. React escapes it; just keep it out of anything that renders raw HTML.
- Password policy is 6 chars + 1 capital + 1 digit; NIST-style guidance is length-first (8+). Your call.
- `rat=${ratToken}`: Node rejects CR/LF in header values so there is no header splitting, but a value containing `;` injects extra cookies into the upstream request. Only affects the user's own request, so low.

### 2.8 [Low] Crypto details (`src/lib/crypto.js`)
- Key is the raw 32-char UTF-8 string (entropy = 32 printable chars, not 256 bits). Consider a 64-char hex key (`Buffer.from(hex, 'hex')`) generated with `crypto.randomBytes(32)`.
- IV is 16 bytes (works; 12 is the GCM norm). `decipher` is created without `authTagLength`, so Node accepts truncated tags; pass `{ authTagLength: 16 }` on both sides and validate the tag is 16 bytes in `decrypt`.
- No key versioning, so rotating the key invalidates every stored RAT (users would just re-enter it, so acceptable).
- Optional: bind the ciphertext to the user with `setAAD(userId)` so a DB-write attacker can't swap tokens between users.
- `console.error('Decryption failed:', error)` is fine; it doesn't print the plaintext.

### 2.9 [Low] CORS / transport
- `http://sot-tracker.com` (plain http) and `http://localhost:5173` are allowed in production. Bearer-token auth means CORS isn't the main boundary, but trim the list per environment (`NODE_ENV` or only `FRONTEND_URL`).
- No `helmet` (API only, so mostly irrelevant; `x-powered-by` removal covers the main point). TLS is presumably terminated upstream.
- `app.use(json())` uses the default 100 KB limit; fine. Set it explicitly (`json({ limit: '10kb' })`) since every body here is tiny.

### 2.10 [Low] `lodash.mergeWith` on upstream data
`emblemUpdate` deep-merges data fetched from SoT. lodash 4.17.21 blocks `__proto__` / `constructor.prototype` keys, and only the user's own (authenticated) upstream data is involved, so exploitation is unrealistic. Mentioned for completeness; a hand-rolled merge on the known shape would also drop the dependency.

---

## 3. Dependencies

### 3.1 `npm audit --omit=dev` (5 vulnerabilities)
| Package | Sev | Issue | Fix |
|---|---|---|---|
| `mongodb` 6.20.0 (via `mongoose` 8.24.13) | High | Driver timeout can expose **other users' database replies** (affects `>=6.11 <6.22`) | Needs `mongoose@9` (breaking), or an `overrides` entry pinning `mongodb@^6.22` (test first) |
| `mongodb` | Critical (as rated) | SRV validation can redirect DB traffic outside the expected domain (`<7.8`). Relevant if `MONGODB_LOGIN` is a `mongodb+srv://` Atlas URI | same |
| `mongodb` | Moderate | OIDC env confusion leaks bearer tokens. You don't use OIDC auth: not applicable | same |
| `qs` <=6.16 (via `express`) | Moderate x2 | DoS issues in qs parsing/stringify | `npm audit fix` (express 4.22.3, non-breaking) |
| `mongoose-unique-validator` | Critical (transitive) | Flagged only because of the mongoose peer range | See 3.2 |

Take the `npm audit fix` for `qs` now. For `mongodb`, the realistic exposure is the "other users' replies" timeout bug on a shared connection pool; plan the Mongoose 9 migration (or the override) soon rather than immediately.

### 3.2 Cleanup candidates
- `crypto` (npm): deprecated placeholder package; `import crypto from 'crypto'` resolves to the Node builtin anyway. Remove from `package.json`.
- `nodemon`: move to `devDependencies` and stop using it in the prod image.
- `mongoose-unique-validator`: unnecessary with a unique index. It adds an extra query on every `save()` (it queries for duplicates before writing) and is race-prone anyway, so the DB's unique index is what actually enforces it. Drop it and map error code `11000` to `409`. Removes the stale-peer-dep audit noise and fixes 2.3.
- Minor updates available: `express` 4.22.3, `jsonwebtoken` 9.0.3, `nodemon` 3.1.14, `mongoose-unique-validator` 5.0.2. Majors (`dotenv` 18, `chalk` 6, `express` 5, `mongoose` 9) are not needed.
- `package-lock.json` is currently modified in your working tree; `git diff -w --ignore-cr-at-eol` shows ~50 real lines, the other ~1860 are line-ending noise. Check your `core.autocrlf`/`.gitattributes` (`* text=auto eol=lf`) before committing it so the lockfile diff stays reviewable.

---

## 4. Optimization

1. **Use `.lean()` and projections on read endpoints.** `scoreGet` loads the entire `sotData` document (the large Mixed Map) just to read `score`. Use `UserData.findOne({ userId }).select('score').lean()` (an emptiness check can be replaced by `score.maximum === 0`). `overviewDataGet`, `ledgerDataGet`, `getPinned` can likewise `select` only their field and `lean()`. For `emblemListGet`, `.select('sotData').lean()` avoids hydrating/serializing a `MongooseMap` through `toJSON`, which is probably the single most expensive read path in the app. This also fixes 1.7.
2. **Atomic pin operations.** `addPinned`/`removePinned` read the whole `UserData` doc (including the large Maps), mutate, and `save()`; two concurrent requests lose an update. Use `updateOne({ userId }, { $addToSet: { pinned: {...} } })` / `$pull`. Smaller I/O and no race. (`$addToSet` with a subdocument needs exact-field-match semantics; with `campaign` optional, either always send `campaign: null` or keep the explicit `exists` check.)
3. **Compression + HTTP caching.** The emblem payload is the big response (already halved by your trimming). Add `compression()` (or put Cloudflare/Render compression in front, confirm it's actually on) and an `ETag`/`lastUpdated`-based `304` for `GET /emblems`; the data only changes on `PATCH /update`.
4. **`dataUpdate` writes.** Replacing the whole `sotData` Map each refresh rewrites a large document. Acceptable at this size; if payload size grows again, `updateOne` with `$set` for the changed fields only (and a `$set` of `score`) avoids Mongoose change-tracking over big Mixed trees.
5. **`emblemUpdate` merge is O(n*m).** `srcValue.find(...)` runs inside `.map` for every emblem (`:115-117`); build a `Map` of unlocks by `DisplayName` once per array. Only matters at a few thousand emblems; cheap to do.
6. **`unlocks.json` (~220 KB) is parsed at import** (fine) and **deep-merged into a fresh object on every refresh**. Could pre-index once at module load.
7. **Avoid refetching on every click**: the cooldown from 2.2 doubles as an optimization (protects SoT and your DB).
8. **Parallelize independent awaits** in `dataUpdate` (`User.findById` and `UserData.findOne`), see 1.10.
9. **Mongo connection**: `connect()` failure only logs, then the app keeps serving and every query waits out Mongoose's 10 s buffer timeout before failing. Exit non-zero on connect failure (the container's `restart: unless-stopped` then retries), or at least have `/api/health` report `mongoose.connection.readyState === 1`.
10. **`bcrypt` cost 10** is your documented standard and acceptable; 12 is the current common default if login latency allows.

---

## 5. Reliability / operations

- **No axios `timeout`** on any of the 3 upstream calls (default is "wait forever"). A hung SoT connection pins the request, the user's spinner, and a socket indefinitely. Add `timeout: 10000` (10s) and map `ECONNABORTED` to the same 503 path as 5xx. Your style guide already requires this for external calls.
- **No graceful shutdown** (`SIGTERM` -> `server.close()` + `mongoose.disconnect()`), no `unhandledRejection` / `uncaughtException` logging. With Docker restarts this drops in-flight saves.
- **Health check** (`/api/health`) always says `OK` even with the DB down; Docker has no `HEALTHCHECK`.
- `server.js`: `process.env.PORT || 10000` duplicated; `app.set('port')` is never read.
- **Ledger retry** (`withRetry`) retries all errors including `InvalidRatToken`; an expired token is retried 3x per faction x 6 factions = 18 upstream calls before failing. Skip retries when `err.type === 'InvalidRatToken'` when you re-enable it.
- `emblemUpdate` and `ledgersUpdate` use `console.warn` in one place and `logger` elsewhere; harmless, align when touching.

---

## 6. Noteworthy changes / things worth knowing

- **Positive**: JWT auth identity always comes from `req.auth.userId`, never the body (no IDOR on any data route); all Mongo queries use JWT-derived or validated-string values (no NoSQL operator injection path: `validateEmail` rejects non-strings, pins are cast to String); passwords are bcrypt-hashed and length-capped at 72 bytes; RAT tokens are AES-256-GCM encrypted with a random IV and fail-fast on a missing key; `.env` is git-ignored and I found no secrets or `.env` files in the git history; recent commit `4138612` (validation) is solid and consistent with the style guide.
- Recent history (`ae9ab63` trimming payload by half, `4875d6c` new commendation data) interacts with finding 1.1 and 4.1: the trimmed data is what's stored, and the overview no longer is (see 1.1).
- `ledgersUpdate` / ledger route / `sotLedgers` are half-disabled: the route still serves a field nothing writes. Either re-enable it with fixes from 1.1/2.1/5, or have the route answer 204.
- There is no change-password, change-email, forgot-password or email-verification flow; with 14-day non-revocable tokens (2.6) that is the main account-security gap, and a prerequisite for revoking sessions.
- Node 20 EOL (2.5) and the mongodb driver advisory (3.1) are the two "calendar" items that will only get worse.
- Per your guidelines, no tests are added; the pure functions in `calculateAndSaveScore.js` and `validation.js` are the only code where a quick script would pay off, if you ever change your mind.

## Suggested order of work
1. 1.1 (one-line fix, restores overview), 1.2 (one-line fix + privacy), 1.4 (typo).
2. 2.1 (stop logging axios errors) + 5 axios `timeout`.
3. `npm audit fix` for `qs`; `.dockerignore` + `USER node` + Node 22/24 + `node server.js`.
4. 2.2 rate limiting / update cooldown; 1.3 RAT validation; 2.3/2.4 error handling and messages.
5. Read-path optimization (4.1, 4.2), then Mongoose 9 / `mongodb` upgrade (3.1).
