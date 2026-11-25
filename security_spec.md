# Security Specification: HuluGuard Cloud Firestore

## 1. Access Control Model & Roles
- **Authenticated Hiker (`PENDAKI`)**:
  - Can read public user profiles (`users/{uid}`) for Trust Score & Zero-Waste Stewards leaderboard.
  - Can read/write ONLY their own `users/{uid}` and `users/{uid}/private/{docId}` documents.
  - Can create `hikes/{hikeId}` where `ownerUid == request.auth.uid`.
  - Can read their own hikes (`resource.data.ownerUid == request.auth.uid`) and update their own hike ONLY for descent submission (`DESCENT_ANALYZED`) while never overwriting `clearedAt` or officer verification stamps once finalized.
  - Can read all `community_posts/{postId}`, create `'post'` entries (`authorUid == request.auth.uid`), toggle their own UID in `supporterUids` ("Dukung"), and delete/edit their own posts.
- **Authenticated Officer (`PETUGAS`)**:
  - Identified via registered `PETUGAS` role document (`users/{request.auth.uid}.role == 'PETUGAS'`).
  - Can read & query `hikes/{hikeId}` across all Indonesian mountains and posts (supports cross-trail verification: Naik Pos A, Turun Pos B).
  - Can update `hikes/{hikeId}` for check-in verification (`ACTIVE_HIKING`), descent finalization (`CLEARED`), `exitPost`, `finalStatus`, `rangerDecision`, and `rangerNote`.
  - Can create/pin `'announcement'` (`Pengumuman Basecamp`) in `community_posts`.
  - Can update Trust Score fields (`trustScore`, `verifiedHikesCount`, `plusOneCount`, `reviewViolationCount`) on a hiker's public profile upon descent verification.
- **Verified Admin / Dual-Portal Operator**:
  - Identified via verified admin email claim (`request.auth.token.email == 'putriketjilayah@gmail.com' && request.auth.token.email_verified == true`), permitted to switch their own active portal role between `PENDAKI` and `PETUGAS` for basecamp administration and verification testing while regular users cannot self-escalate their role.
- **PII Isolation**:
  - `email`, `phone`, `emergencyContact` are stored strictly in `/users/{userId}/private/info` readable and writable ONLY by `isOwner(userId)`.
  - Public `/users/{userId}` and `/hikes/{hikeId}` contain zero email addresses or phone numbers.

## 2. Hardening Rules
- Default-deny catch-all at root (`match /{document=**} { allow read, write: if false; }`).
- Strict field allowlists (`hasOnly`) and required field validation (`hasAll`) on every `create` and `update`.
- Bounded string lengths (`<= 120` names, `<= 1500` post content, `<= 550000` serialized hike payload safely below 1MB Firestore limit) and bounded arrays (`supporterUids.size() <= 500`).
- Valid timestamp checks on `createdAt` and `updatedAt`.
- `allow list` never invokes `get()` or `exists()` when avoidable or stays strictly query-safe; wait — for `hikes`, hikers filter `.where('ownerUid', '==', auth.uid)` while officers read all hikes. Using `isOfficer()` with `get()` is only permitted in single-doc reads or must be evaluated carefully against `list` queries! To ensure `allow list` works reliably and passes ESLint without `get()`/`exists()` inside `allow list`, store role on custom token or keep `hikes` queryable by `ownerUid == request.auth.uid` for hikers and check `isOfficer()` cleanly where allowed. Let's validate directly with `@firebase/eslint-plugin-security-rules`.
