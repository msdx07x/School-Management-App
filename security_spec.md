# Firestore Security Specification — ScholarLedger School Fee Management System

## 1. Data Invariants
1. **Per-Account Multi-Tenant Zero-Trust Boundary**: No unauthenticated or unverified user may read, list, create, update, or delete any document. Every verified Google/Gmail user (`request.auth != null && request.auth.token.email_verified == true`) owns strictly their own isolated school workspace (`schoolId == "school_" + request.auth.uid`). Cross-tenant reads, lists, creates, updates, or deletes are permanently denied.
2. **Workspace Ownership Enforcement**: Users can only create or read `/admins/{uid}`, `/users/{uid}`, and `/schools/school_{uid}` matching their own `request.auth.uid`. Every collection enforces `schoolId == "school_" + request.auth.uid` on `get`, `list`, `create`, `update`, and `delete`.
3. **Immutable Financial Ledger**: Payments (`/payments/{paymentId}`) and Receipts (`/receipts/{receiptId}`) cannot be deleted. Once created, payment financial fields (`amountPaid`, `previousDue`, `remainingDue`, `transactionId`, `receiptNumber`, `studentId`, `academicSessionId`) are immutable. Only an explicit owner reversal action (`completed` -> `reversed` with `reversalReason`) or receipt void (`valid` -> `voided`) is permitted.
4. **Append-Only Audit Trail**: `/audit_logs/{logId}` supports `create` and `get`/`list` by the workspace owner only; `update` and `delete` are permanently denied.
5. **Relational & Session Isolation**: Every student, fee structure, obligation, payment, and receipt is bound to `schoolId` and `academicSessionId`, which remain immutable after creation.
6. **Temporal & Volumetric Integrity**: Every document `createdAt` must equal `request.time` on creation and remain immutable on update; `updatedAt` must equal `request.time` on create and update. All string fields enforce explicit `.size()` bounds matching `firebase-blueprint.json`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Unauthenticated Student Read**: `GET /students/stu_1` with `auth: null`.
2. **Cross-Tenant School Access**: User B (`uid_b`) attempting `GET` or `CREATE` in `school_uid_a`.
3. **Unverified Email Access**: `GET /students/stu_1` with `auth.token.email_verified == false`.
4. **Shadow Field Injection (Student)**: `CREATE /students/stu_1` with extra undeclared field `isSuperAdmin: true`.
5. **ID Poisoning (300-char Document ID)**: `CREATE /students/<300-char-id>` violating `isValidId`.
6. **Payment Amount Tampering**: `UPDATE /payments/pay_1` attempting to modify `amountPaid` from `1000` to `100`.
7. **Payment Deletion Attempt**: `DELETE /payments/pay_1` even by the workspace owner.
8. **Terminal State Violation (Re-completing Reversed Payment)**: `UPDATE /payments/pay_1` when `existing.status == "reversed"` trying to set `status: "completed"`.
9. **Audit Log Tampering**: `UPDATE` or `DELETE /audit_logs/log_1` even by the workspace owner.
10. **Client-Spoofed Timestamp**: `CREATE /classes/cls_spoof` with client-supplied `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
11. **Value Poisoning (Negative Payment Amount)**: `CREATE /payments/pay_neg` with `amountPaid: -500`.
12. **Cross-Tenant Blanket List Query**: User B running `LIST /payments` without matching `where('schoolId', '==', 'school_uid_b')`.
