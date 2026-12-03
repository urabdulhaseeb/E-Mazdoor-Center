# E Mazdoor Center — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Role & Identity Integrity**: Users can only create their own `users/{uid}` document with `role` in `['worker', 'contractor']` (never `'admin'`), `flagged == false`, and `createdAt == request.time`. Users can never mutate `role`, `flagged`, `uid`, or `createdAt`.
2. **PII & Address Isolation**:
   - `users/{uid}` (phone) and `workerProfiles/{uid}` (`wageMin`, `address`, `addressParts`, `coords`) are strictly readable ONLY by `isOwner(uid)` or `isAdmin()`.
   - `workerDirectory/{uid}` explicitly forbids `address`, `addressParts`, `coords`, `wageMin`, `wageMax`, and `phone`; optional `localityHint` appears only when the worker opts in.
   - `contractorProfiles/{uid}` leaves `address` and `addressParts` empty unless `showFullAddress == true`; full private address & rounded coordinates live in `contractorProfiles/{uid}/private/{docId}` (`isOwner(uid) || isAdmin()` only).
   - `jobs/{jobId}` leaves `address` and `addressParts` empty unless `showFullAddressPublic == true`; full private job-site address lives in `jobs/{jobId}/private/{docId}` readable ONLY by the contractor, `invitedWorkerIds`, or when `showFullAddressPublic == true`.
3. **Private Limit Isolation**: `privateLimits/{limitId}` has `allow read, write: if false;` (strictly server-only). `negotiations/{negotiationId}` explicitly rejects `contractorMaxBudget` and `workerMinWage` via `hasOnly()`.
4. **Nationwide Cities & Custom Skills**: Profiles, listings, applications, offers, and deals support all 109+ Pakistani cities and normalized custom cities (`city` 1..80 chars) using structured city, province, and optional full address fields. `customSkills/{skillKey}` tracks deduplicated user-defined trade names (1..40 chars) with atomic `+1` counter increments and immutable `id`, `text`, `normalizedKey`, and `createdAt`. Workers/contractors allow up to 3 custom skills; listings allow up to 2.
5. **Marketplace Listing & Image Scoping**: Only verified contractors (`isContractorUser()`) can create `jobs/{jobId}` with `headcount` 1..50, `description <= 1000`, `wageMin <= wageMax`, and `viewsCount == 0`, `interestedCount == 0`. Workers can read ONLY `status in ['open', 'matching', 'partially_filled']` listings or jobs where they are in `invitedWorkerIds`. `jobs/{jobId}/images/{imageId}` enforces `index` 0..3 (max 4 photos) and contractor ownership.
6. **Applications Scoping**: Only verified workers (`isWorkerUser()`) can apply to open jobs, strictly once per job via deterministic key `${jobId}_${workerId}`. Workers can only read/withdraw their own applications; only the job owner can shortlist, decline, mark offered, or hire.
7. **Conversation & Message Privacy**: Only the two users in `participants` (or admin) can read/write `conversations/{conversationId}` or its `messages/{messageId}` subcollection. New messages are rejected when `status == 'blocked'`. Messages are immutable except `readBy`.
8. **Saved Jobs & Reports**: Workers own their `savedJobs/{id}` bookmarks (create/delete/read own). Any authenticated user can file `reports/{id}` (`status == 'open'`), readable only by reporter or admin, updatable only by admin.
9. **Immutable Ratings**: `ratings/{ratingId}` can only be created by a party (`workerId` or `contractorId`) of an existing `deals/{dealId}` document, with `fromUid == request.auth.uid`, `stars` in `1..5`, and `allow update, delete: if false;`.
10. **Server-Only System Collections & Terminal State Locking**: `agentLogs/{logId}` and `privateLimits/{limitId}` deny all client writes. Once an `offer` is `declined`, `expired`, or `no_deal`, or a `deal` is `cancelled`, non-admin updates are rejected.

## 2. Attack Payloads (Must All Return PERMISSION_DENIED)
1. **Self-Admin Escalation**: Creating `users/{uid}` with `role: "admin"` or `flagged: true`.
2. **Shadow Field Injection**: Updating `users/{uid}` with an unexpected ghost key `isVerified: true`.
3. **Cross-User PII & Address Leak**: Authenticated user attempting `get` on another user's `users/{workerUid}`, `workerProfiles/{workerUid}`, `contractorProfiles/{cUid}/private/location`, or writing `address`/`coords`/`wageMin`/`phone` into `workerDirectory/{uid}`.
4. **Public Full-Address Bypass**: Setting non-empty `address` on `jobs/{jobId}` while `showFullAddressPublic == false`, or on `contractorProfiles/{uid}` while `showFullAddress == false`, or uninvited worker reading `jobs/{jobId}/private/location` when `showFullAddressPublic == false`.
5. **Private Limit Snooping**: Any client attempting `get`, `list`, or `write` on `privateLimits/{id}`, or writing `contractorMaxBudget` into `negotiations/{id}`.
6. **Admin Email Spoofing**: Request claiming admin email with `token.email_verified == false`.
7. **Worker Creating Job Listing**: Worker attempting to create or edit a contractor's `jobs/{jobId}` listing fields.
8. **Draft / Hidden Job Scraping**: Worker attempting `get` or `list` on `jobs` where `status == 'draft'` or `'hidden'`.
9. **Invalid Listing Pay / Custom Skill Overflow**: Creating a job with `wageMin > wageMax`, `headcount > 50`, `description > 1000`, `customSkills.size() > 2`, or image `index > 3`.
10. **Custom Skill Counter Tampering**: Mutating `text` or decrementing/jumping `usageCount` on `customSkills/{skillKey}`.
11. **Duplicate / Closed Job Application**: Worker applying twice to the same job or applying to a `paused`/`filled`/`closed` job.
12. **Conversation Eavesdropping, Rating Tampering & Terminal State Violation**: Non-participant reading `conversations/{id}/messages`, sending when `blocked`, mutating message `text`, mutating `ratings/{id}`, writing `agentLogs/{id}`, or reopening a `cancelled` deal.
