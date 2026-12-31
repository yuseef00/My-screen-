# Security Specification & Red-Team Checklist (Shashty)

## 1. Data Invariants
1. **Owner-Only Profile & PII Isolation**: `/users/{userId}` holds `email` and preferences; only `request.auth.uid == userId` may `get`, `create`, `update`, or `delete`. `list` across `/users` is strictly denied (`false`).
2. **Master Gate on Subcollections**: Writes to `/users/{userId}/favorites/{itemId}` and `/users/{userId}/watchProgress/{itemId}` require the parent `/users/{userId}` document to exist with `uid == request.auth.uid`.
3. **Immutable Ownership & Timestamps**: `uid`, `userId`, `itemId`, and `createdAt` cannot be modified after creation. `createdAt` and `updatedAt` must equal `request.time`.
4. **Authenticated Non-Anonymous Auth Only**: All client writes require `request.auth != null && request.auth.token.firebase.sign_in_provider != 'anonymous'` with owner `uid` + matching token email.
5. **Strict Key & Boundary Validation**: Every write uses `keys().hasAll(...) && keys().hasOnly(...)` on creation, `affectedKeys().hasOnly(...)` on updates, regex ID checks `^[a-zA-Z0-9_\-]+$`, and `.size()` bounds on all strings.
6. **Rule-Enforced List Queries**: `allow list` on subcollections verifies `resource.data.userId == request.auth.uid`, forcing all queries to constrain `userId`.

## 2. Dirty Dozen Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Unauthenticated Profile Create**: `request.auth == null` writing `/users/u1`.
2. **Cross-User Profile Hijack**: User `u2` writing `/users/u1` with `uid: "u2"` or `"u1"`.
3. **Anonymous Auth Write**: `sign_in_provider == 'anonymous'` writing `/users/u1`.
4. **Ghost/Shadow Field Injection**: Creating `/users/u1` with extra `isAdmin: true` or `subscriptionTier: "vip"`.
5. **PII Directory Enumeration**: Listing `/users` as signed-in user `u2`.
6. **Client Timestamp Forgery**: Creating `/users/u1` with `createdAt` in the past/future (`!= request.time`).
7. **Immutable Field Mutation**: Updating `uid` or `createdAt` on `/users/u1`.
8. **Invalid Enum Injection**: Setting `themeMode: "purple"` or `fontFamily: "comic"` on `/users/u1`.
9. **ID Poisoning / Denial of Wallet**: Writing document ID of 500 chars or `../bad` in `{itemId}`, or `title` > 180 chars.
10. **Orphaned Subcollection Write**: Writing `/users/u1/favorites/s1` when parent `/users/u1` does not exist.
11. **Unconstrained List Query Scraping**: Listing `/users/u1/watchProgress` without `where('userId', '==', uid)`.
12. **Out-of-Bounds Progress Value**: Writing `/users/u1/watchProgress/s1` with `progressPercent: 999` or `currentTimeSec: -50`.
