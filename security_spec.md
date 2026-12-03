# E Mazdoor Center — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Role & Identity Integrity**: Users can only create their own `users/{uid}` document with `role` in `['worker', 'contractor']` (never `'admin'`), `flagged == false`, and `createdAt == request.time`. Users can never mutate `role`, `flagged`, `uid`, or `createdAt`.
2. **PII Isolation**: `users/{uid}` (contains phone number) and `workerProfiles/{uid}` (contains private `wageMin`) are strictly readable ONLY by `isOwner(uid)` or `isAdmin()`. Public matching reads `workerDirectory/{uid}`, which contains zero PII and zero `wageMin`.
3. **Private Limit Isolation**: `privateLimits/{limitId}` has `allow read, write: if false;` (strictly server-only). `negotiations/{negotiationId}` explicitly rejects `contractorMaxBudget` and `workerMinWage` via `hasOnly()`.
4. **Marketplace Listing & Image Scoping**: Only verified contractors (`isContractorUser()`) can create `jobs/{jobId}` with `headcount` 1..50, `description <= 1000`, `wageMin <= wageMax`, and `viewsCount == 0`, `interestedCount == 0`. Workers can read ONLY `status == 'open'` listings or jobs where they are in `invitedWorkerIds`; drafts/paused/hidden/closed listings remain private to the owning contractor and admin. `jobs/{jobId}/images/{imageId}` enforces `index` 0..3 (max 4 photos) and contractor ownership.
5. **Applications Scoping**: Only verified workers (`isWorkerUser()`) can apply to `status == 'open'` jobs, strictly once per job via deterministic key `${jobId}_${workerId}`. Workers can only read/withdraw their own applications; only the job owner can shortlist, decline, mark offered, or hire.
6. **Conversation & Message Privacy**: Only the two users in `participants` (or admin) can read/write `conversations/{conversationId}` or its `messages/{messageId}` subcollection. New messages are rejected when `status == 'blocked'`. Messages are immutable except `readBy`.
7. **Saved Jobs & Reports**: Workers own their `savedJobs/{id}` bookmarks (create/delete/read own). Any authenticated user can file `reports/{id}` (`status == 'open'`), readable only by reporter or admin, updatable only by admin.
8. **Immutable Ratings**: `ratings/{ratingId}` can only be created by a party (`workerId` or `contractorId`) of an existing `deals/{dealId}` document, with `fromUid == request.auth.uid`, `stars` in `1..5`, and `allow update, delete: if false;`.
9. **Server-Only System Collections**: `agentLogs/{logId}` and `privateLimits/{limitId}` deny all client writes (`allow write: if false;`).
10. **Terminal State Locking**: Once an `offer` is `declined`, `expired`, or `no_deal`, or a `deal` is `cancelled`, non-admin updates are rejected.

## 2. Attack Payloads (Must All Return PERMISSION_DENIED)
1. **Self-Admin Escalation**: Creating `users/{uid}` with `role: "admin"` or `flagged: true`.
2. **Shadow Field Injection**: Updating `users/{uid}` with an unexpected ghost key `isVerified: true`.
3. **Cross-User PII Read**: Authenticated contractor attempting `get` on another user's `users/{workerUid}` (phone PII) or `workerProfiles/{workerUid}` (private `wageMin`).
4. **Private Limit Snooping**: Any client attempting `get`, `list`, or `write` on `privateLimits/{id}`.
5. **Negotiation Limit Injection**: Writing `contractorMaxBudget: 4000` into `negotiations/{id}`.
6. **Admin Email Spoofing**: Request claiming `token.email == "abdulhaseeb0825@gmail.com"` with `token.email_verified == false`.
7. **Worker Creating Job Listing**: Worker attempting to create or edit a contractor's `jobs/{jobId}` listing fields.
8. **Draft / Hidden Job Scraping**: Worker attempting `get` or `list` on `jobs` where `status == 'draft'` or `'hidden'`.
9. **Invalid Listing Pay / Overflow**: Creating a job with `wageMin > wageMax`, `headcount > 50`, `description > 1000`, or image `index > 3`.
10. **Duplicate / Closed Job Application**: Worker applying twice to the same job or applying to a `paused`/`filled`/`closed` job.
11. **Conversation Eavesdropping & Blocked Send**: Non-participant attempting to read `conversations/{id}/messages`, or participant sending a message after `status == 'blocked'`, or editing existing message `text`.
12. **Rating Tampering / Client Log Forgery / Terminal State Violation**: Non-party rating, mutating `ratings/{id}`, writing `agentLogs/{id}`, or reopening a `cancelled` deal.
