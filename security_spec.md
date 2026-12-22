# CorrectSofa Firestore Security Specification

## 1. Data Invariants
1. A `UserProfile` document at `/users/{userId}` belongs strictly to the authenticated user whose `request.auth.uid == userId`, with verified email.
2. PII (`sportyBetNumber`, `email`) is never readable by any other authenticated or unauthenticated user.
3. A `PredictionSlip` document at `/users/{userId}/slips/{slipId}` requires a parent `/users/{userId}` document or matching `userId == request.auth.uid` and `ownerId == request.auth.uid`.
4. `status` transitions on `PredictionSlip` can only move from `pending` to `won` or `lost`; terminal states (`won`, `lost`) are locked against further modification.
5. `ownerId` and `createdAt` are immutable on updates; server timestamps (`request.time`) are enforced on `createdAt` and `updatedAt`.
6. All document IDs match `^[a-zA-Z0-9_\-]+$` with maximum length 128.
7. Every `create` verifies exact required and allowed keys; every `update` validates the full incoming document via `isValid[Entity]()` and restricts affected keys via `affectedKeys().hasOnly(...)`.

## 2. Adversarial Test Payloads ("Dirty Dozen")
1. **Cross-user profile read**: User B attempts `get(/users/userA)` -> `PERMISSION_DENIED`.
2. **Blanket user list**: User A attempts `list(/users)` -> `PERMISSION_DENIED`.
3. **Owner spoofing on profile create**: User A creates `/users/userA` with `ownerId: "userB"` -> `PERMISSION_DENIED`.
4. **Shadow field injection on profile create**: User A adds `isAdmin: true` to `/users/userA` -> `PERMISSION_DENIED`.
5. **Invalid SportyBet number**: User A sets `sportyBetNumber: "not-a-phone"` -> `PERMISSION_DENIED`.
6. **Client timestamp forgery**: User A sets `createdAt: Timestamp(2020-01-01)` instead of `serverTimestamp()` -> `PERMISSION_DENIED`.
7. **Unverified email write**: Unverified token attempts to write `/users/userA/slips/s1` -> `PERMISSION_DENIED`.
8. **Cross-user slip creation**: User B creates `/users/userA/slips/s1` -> `PERMISSION_DENIED`.
9. **Oversized stakeNote DoS**: User A sets `stakeNote` length > 140 chars -> `PERMISSION_DENIED`.
10. **Terminal state mutation**: User A changes slip `status` from `won` back to `pending` -> `PERMISSION_DENIED`.
11. **Malformed document ID poisoning**: User A writes `/users/userA/favorites/bad..id$foo` -> `PERMISSION_DENIED`.
12. **Shadow field update on slip**: User A updates slip with `{ status: "won", payoutOverride: 99999 }` -> `PERMISSION_DENIED`.
