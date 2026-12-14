# Security Specification — Modaqiq Firestore Rules

## 1. Data Invariants
1. **Default Deny**: Every unmatched Firestore path is denied for both read and write (`match /{document=**} { allow read, write: if false; }`).
2. **PII Isolation**: `/users/{userId}` contains `email` and profile details. Only the verified owner (`request.auth.uid == userId`) can `get`, `create`, or `update` their own profile. Blanket `list` on `/users` is forbidden.
3. **Master Gate on Subcollections**: `/users/{userId}/customRules/{ruleId}` requires `exists(/databases/$(database)/documents/users/$(userId))` and strict ownership (`request.auth.uid == userId` and `ownerId == request.auth.uid`).
4. **Verified Identity**: All writes require `request.auth != null && request.auth.token.email_verified == true`.
5. **Immutable Fields & Temporal Integrity**: `uid`, `ownerId`, and `createdAt` are immutable after creation; `createdAt == request.time` on create and `updatedAt == request.time` on create/update.
6. **Strict Keys & Size Bounds**: Every string field enforces `.size()` bounds matching `firebase-blueprint.json`; `hasAll` + `hasOnly` on create and `affectedKeys().hasOnly(...)` on update block shadow fields.

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Return `PERMISSION_DENIED`)
1. **Unauthenticated read of user profile**: `GET /users/uid1` with `auth = null`.
2. **Cross-user PII read**: `GET /users/uid2` authenticated as `uid1`.
3. **Collection-wide user scraping**: `LIST /users` authenticated as `uid1`.
4. **Unverified email write**: `CREATE /users/uid1` with `auth.token.email_verified = false`.
5. **Identity spoofing on profile create**: `CREATE /users/uid1` with `{ uid: "uid2", ... }`.
6. **Shadow field injection on profile create**: `CREATE /users/uid1` with extra `{ isAdmin: true }`.
7. **Immutable field tampering on profile update**: `UPDATE /users/uid1` modifying `createdAt` or `uid`.
8. **Client-forged timestamp**: `CREATE /users/uid1` with `createdAt != request.time`.
9. **ID poisoning**: `CREATE /users/uid1/customRules/../../bad$id` (invalid characters or >128 chars).
10. **Orphaned subcollection write**: `CREATE /users/uid1/customRules/r1` when `/users/uid1` does not exist.
11. **Value poisoning / Denial of Wallet**: `CREATE /users/uid1/customRules/r1` with `pattern` > 240 chars or invalid `category: "script"`.
12. **Cross-owner rule list/update**: `LIST` or `UPDATE /users/uid2/customRules/r1` authenticated as `uid1`.
