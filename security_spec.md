# NEXUS AI Firestore Security Specification

## 1. Data Invariants
1. **Strict Tenant Isolation**: Every document, chunk, conversation, message, collection, citation, query log, team member, knowledge base, and study deck lives under `/users/{userId}/...` and requires `request.auth.uid == userId` AND `request.auth.token.email_verified == true`.
2. **Identity Integrity**: Every created/updated resource must set `ownerId == request.auth.uid` (or `uid == request.auth.uid` for `/users/{userId}`), and `ownerId`/`uid` and `createdAt` are immutable after creation.
3. **Path Variable Hardening**: Every single-document target (`get`, `create`, `update`, `delete`) validates its path IDs with `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).
4. **Strict Keys & Size Bounds**: Every write validates required + allowed keys via `hasAll` and `hasOnly` (no shadow fields), bounds all string lengths, bounds all array lengths (`embedding.size() <= 4096`, `documentIds.size() <= 100`, `sources.size() <= 20`), and enforces server timestamps (`request.time`).
5. **Parent Existence Invariant**: Chunks must reference an existing parent document under `/users/{userId}/documents/{documentId}`; messages must belong to an existing parent conversation.

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Return PERMISSION_DENIED)
1. **Cross-tenant read**: User B attempts `get` on `/users/userA/documents/doc1`.
2. **Cross-tenant list**: User B attempts `list` on `/users/userA/chunks`.
3. **Unverified email write**: Authenticated user with `email_verified: false` attempts `create` on `/users/userA/documents/doc1`.
4. **Identity spoofing**: User A creates `/users/userA/documents/doc1` with `ownerId: "userB"`.
5. **Shadow field injection**: User A creates `/users/userA/documents/doc1` with extra field `isAdmin: true`.
6. **ID poisoning**: User A creates `/users/userA/documents/../../../evil` or a 200-char doc ID.
7. **Immutable createdAt tampering**: User A updates `/users/userA/collections/col1` modifying `createdAt`.
8. **Client-forged timestamp**: User A creates `/users/userA/queryLogs/log1` with a past timestamp instead of `request.time`.
9. **Oversized text DoW**: User A creates a chunk with `text` length > 4000 chars.
10. **Unbounded array DoW**: User A creates a collection with > 100 `documentIds`.
11. **Orphaned chunk write**: User A creates a chunk referencing a non-existent `documentId`.
12. **Privilege escalation on user profile**: User A updates `/users/userA` adding `role: "superadmin"` or changing `uid`.
