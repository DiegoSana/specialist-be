# User/Profile State Audit — User ↔ Client/Professional/Company, status gates, canOperate()

**Date:** 2026-12-29
**Type:** Audit / findings (read-only investigation, no code change)
**Backlog item:** `TODO.md` → "🎯 Decisión / diseño pendiente" → *Auditoría de usuarios y perfiles + flujos de estado*

This is a point-in-time audit of how `User` relates to its profiles today, what each profile
status actually gates, and how verification composes with `ProfileActivationService.canOperate()`
math. It cites the real code paths read on 2026-12-29. Where the existing architecture docs
disagree with the code, that is flagged below as drift — **this document does not edit those
docs**; it recommends which side should change.

---

## 1. The `User` ↔ `Client`/`Professional`/`Company` relationship, as implemented

One `User` row can simultaneously back up to three profile rows — **not** a type hierarchy, pure
composition (ADR-001-DUAL-PROFILE-ARCHITECTURE):

- `prisma/schema.prisma`: `Client.userId`, `Professional.userId`, `Company.userId` are each
  `String @unique` foreign keys to `User.id`, and `User` declares the inverse as optional 1:1
  (`client Client?`, `professional Professional?`, `company Company?`). So a user can hold **0 or
  1** `Client` row, **0 or 1** `Professional` row and **0 or 1** `Company` row, all at once — e.g.
  a user with both a `Client` and a `Professional` row is simultaneously "a client" and "a
  professional". There is no row that says "this user is a client+professional"; it's just three
  independent optional 1:1s hanging off the same `userId`.
- `Professional`/`Company` each *also* have a `serviceProviderId String @unique` FK to a separate
  `ServiceProvider` row (`type: PROFESSIONAL|COMPANY`, `averageRating`, `totalReviews` — ADR-004).
  `ServiceProvider` is what `Request.providerId`, `RequestInterest.serviceProviderId` and
  `Review.serviceProviderId` actually point to, not `Professional.id`/`Company.id` directly. So
  "the provider on a request" is always a `ServiceProvider`, polymorphic over Professional/Company.
- `User.hasClientProfile` / `hasProfessionalProfile` / `hasCompanyProfile` are **not DB columns**.
  They're booleans computed at read time by the repository (`UserService.findById(id,
  includeProfiles=true)` → `UserRepository`, which does the Prisma `include` on the three optional
  relations and maps presence/absence to booleans) and passed into the `UserEntity` constructor
  (`src/identity/domain/entities/user.entity.ts:99-101`). `JwtStrategy` always calls `findById`
  with `includeProfiles=true`, so `request.user` on every authenticated request carries these
  flags already resolved.
- Contact data (`email`, `phone`, `emailVerified`, `phoneVerified`, `whatsappOptedOut`) lives
  **only** on `User` (confirmed in schema + `identity/CLAUDE.md`, since migration
  `20260206000000_remove_profile_contact_and_active`). `Client`/`Professional`/`Company` carry zero
  contact fields and zero `active` boolean — only `status`.
- Business-rule cross-cutting: `UserEntity.canCreateProfessionalProfile()` /
  `canCreateCompanyProfile()` encode "a pure client (has `Client`, no provider profile yet) cannot
  add a Professional/Company profile in MVP, but a user who already has one provider profile can
  always add the other" (`user.entity.ts:145-164`). Once a user has both `Professional` and
  `Company` rows, `ProfileActivationPolicy` (domain service in Profiles,
  `src/profiles/domain/services/profile-activation.policy.ts`) enforces that **only one of the two
  can `canOperate()` at a time** — activating one flips the other to `INACTIVE`
  (`resolveProfessionalActivation`/`resolveCompanyActivation`, "Company wins if both somehow
  operate" in `getActiveProfile()`). `Client` has no such mutual-exclusion rule; it coexists freely
  with either provider profile.

## 2. Status values per profile type and what each actually gates

| Model | Enum values | Where it's checked |
|---|---|---|
| `User.status` (`UserStatus`) | `PENDING`, `ACTIVE`, `SUSPENDED`, `BANNED` | **Only** inside `UserEntity` domain predicates that call `this.isActive()` (`status === ACTIVE`): `canCreateRequest()`, `canCreateProfessionalProfile()`, `canCreateCompanyProfile()`. See the gap in §4 — these predicates are not what actually gates request creation or activation. |
| `Professional.status` (`ProfessionalStatus`) | `PENDING_VERIFICATION` (default), `ACTIVE`, `VERIFIED`, `INACTIVE`, `REJECTED`, `SUSPENDED` | `canOperate()` = `status === ACTIVE || status === VERIFIED` (`professional.entity.ts:98`). Only `canOperate()` profiles show in the public catalog, can express interest, or count as the user's "active provider profile". `canBeActivated()` allows PENDING/INACTIVE/ACTIVE/VERIFIED (i.e. not REJECTED/SUSPENDED); MVP lets a Professional self-activate straight from `PENDING_VERIFICATION` (no admin step) per `ProfileActivationPolicy.resolveProfessionalActivation`. |
| `Company.status` (`CompanyStatus`) | same six values | Identical `canOperate()` formula (`company.entity.ts`). Unlike Professional, a `PENDING_VERIFICATION` Company **cannot** self-activate — `resolveCompanyActivation` returns `success:false, reason: "Company is pending verification. Admin must verify first."` until an admin calls `CompanyService.verifyCompany` (`POST /companies/:id/verify`), which runs `ProfileActivationPolicy.resolveCompanyVerification` and flips it straight to `ACTIVE` (deactivating an operating Professional if present). |

`INACTIVE` on either provider type means specifically "deactivated because the user's *other*
provider profile is the one currently operating" (mutual exclusion), not an independent status a
user chooses directly. `SUSPENDED`/`REJECTED` are terminal-ish — `canBeActivated()` is false for
both, so neither self-service nor the toggle flow can bring the profile back; only a direct status
write (e.g. an admin action not exposed in the code read for this audit) could.

## 3. How `emailVerified`/`phoneVerified` interact with `canOperate()` — the actual code path

Source of truth, read directly: `src/profiles/application/services/profile-activation.service.ts`
(`ProfileActivationService.getActivationStatus(userId)`), which is the **only** place these
compose (per `CLAUDE.md` non-negotiable rule #4 and `.claude/rules/03-authorization.md`):

```ts
const hasActiveClientProfile =
  user.hasClientProfile && user.isFullyVerified() && !user.whatsappOptedOut;
...
const profileCanOperate =
  (professional?.canOperate?.() ?? false) || (company?.canOperate?.() ?? false);
const hasActiveProviderProfile =
  user.isFullyVerified() && profileCanOperate && !user.whatsappOptedOut;
```

(`user.isFullyVerified()` = `emailVerified && phoneVerified`, both booleans live only on `User`.)

**Answer to the audit question: verification is a per-User gate, applied identically to every
profile that User holds — not a per-profile requirement.** There is exactly one
`isFullyVerified()` call per user, and it is ANDed into *both* `hasActiveClientProfile` and
`hasActiveProviderProfile`. A user cannot have "client active, provider not active due to
verification" or vice versa based on *different* verification requirements — if the user isn't
fully verified, **neither** of their profiles is active, period. The only thing that can make
client-active and provider-active diverge for the same user is the profile-specific term
(`hasClientProfile` vs. `profile.canOperate()`), never verification.

A third, undocumented-in-the-architecture-doc term is also ANDed into both flags:
`!user.whatsappOptedOut`. Per the service's own doc comment, "WhatsApp is the mandatory channel for
coordinating requests, so they cannot create or take on new work until they opt back in" — opting
out of WhatsApp deactivates *every* profile the user holds, same as failing verification. This
does not touch requests already in flight (only gates new creation/interest/assignment paths that
read `hasActiveClientProfile`/`hasActiveProviderProfile`).

`activeServiceProviderId` resolves to the Professional's `serviceProviderId` if
`professional.canOperate()`, else the Company's — consistent with `ProfileActivationPolicy`'s
"Company wins if both somehow operate" except this picks Professional first when both
simultaneously `canOperate()` (shouldn't happen given the mutual-exclusion policy, but the two
pieces of code don't literally agree on tie-break order if it ever did).

## 4. Gaps, drift and edge cases found (audit-only — not fixed here)

### 4a. `User.status` (SUSPENDED/BANNED) is not enforced by the actual authorization path — real gap, not just a doc issue

This is the most significant finding. `UserStatus` exists (`PENDING|ACTIVE|SUSPENDED|BANNED`) and
admins can set it: `AdminService` (`src/admin/application/admin.service.ts:81`) calls
`UserService.updateStatusForUser`, presumably reachable via an admin "suspend/ban user" endpoint.

But tracing every consumer of `UserStatus`/`isActive()` outside tests:
- `UserEntity.isActive()` is used only inside `canCreateRequest()`, `canCreateProfessionalProfile()`,
  `canCreateCompanyProfile()` — domain predicates that **nothing in the live request-creation path
  calls**. `RequestService.create()` (`src/requests/application/services/request.service.ts:71-72`)
  checks `(await this.profileActivationService.getActivationStatus(clientId)).hasActiveClientProfile`
  exclusively — and that formula (§3) never references `user.status`/`isActive()` at all. Verified
  directly: `request.service.ts`'s `create()` only throws on `!user.isClient()` and
  `!activation.hasActiveClientProfile`, no `status`/`isActive()` check anywhere in that path.
- `AuthenticationService.validateUser` (local login) checks only password validity;
  `validateUserById` (called by `JwtStrategy` on **every** authenticated request) is confirmed to be
  a bare `return this.userRepository.findById(id, true)` (`authentication.service.ts:146-148`) — no
  status check.
- No guard (`JwtAuthGuard`, `AdminGuard`, or any other) was found checking `UserStatus` either.

Net effect as read: an admin can set a user to `SUSPENDED` or `BANNED` via
`updateStatusForUser`/the admin endpoint, and that user can still log in (JWT still issues/
validates), and — if `emailVerified && phoneVerified && hasClientProfile && !whatsappOptedOut` —
`ProfileActivationService` still reports `hasActiveClientProfile: true`, so `RequestService.create()`
still lets them create a request. The same applies to provider-side actions gated by
`hasActiveProviderProfile` (express interest, appear in `GET /providers`, since that filter is also
`canOperate() && isFullyVerified()`, not `user.status`).

**Recommendation:** this looks like an actual enforcement bug, not a doc problem — `UserStatus`
should almost certainly be ANDed into `ProfileActivationService.getActivationStatus()` (both flags)
and/or checked in `JwtStrategy`/`validateUserById`, the same way `whatsappOptedOut` already is. Flagging
for the PO/eng to decide whether to file this as a bug now or treat suspension as currently a
"soft" admin signal (e.g. only used for an admin-facing badge, not real enforcement) — the code as
it stands does the latter, whether or not that was intended.

**Fixed 2026-12-30** (`fix/enforce-user-status-authorization`, branched off this PR's merge
commit `fd58f91`): PO decision was to cut a SUSPENDED/BANNED user off at login **and** at request
creation, with a generic user-facing message. Chose the `validateUserById`/`JwtStrategy` option
from this doc's own recommendation over ANDing into `ProfileActivationService`, since this is a
more fundamental identity/authentication-layer gate than "active profile" — it has nothing to do
with profile activation math and should block the user before that's even consulted. Added
`UserEntity.isBlocked()` and checked it in `AuthenticationService.validateUserById` (called by
`JwtStrategy` on *every* authenticated request, not just login); this one change structurally
covers both login (on a fresh token) and every subsequent action including request creation
(`@CurrentUser()` is resolved through this same path before any controller/service code runs), so
no separate check was added to `RequestService.create()`. `login`/`googleLogin`/`facebookLogin`
already had their own ad hoc `status === 'SUSPENDED' || status === 'BANNED'` checks (predating
this audit, commit `d1835ba4`) — those now call the same `isBlocked()` method instead of
duplicating the string comparison, and their message was localized to Spanish per repo convention
(was English). Scope was kept to login + request creation per the PO's decision; other write
paths gated only by `hasActiveProviderProfile`/`hasActiveClientProfile` (express interest, leave a
review, etc.) are *not* separately re-checked here, but don't need to be — they're all behind
`JwtAuthGuard` too, so they already inherit the same `validateUserById` cutoff.

### 4b. Doc drift: `whatsappOptedOut` term missing from two architecture docs

Both `docs/architecture/PROFILE_ACTIVATION_ORCHESTRATION.md` (§2, the formula table) and
`docs/architecture/DOMAIN_MODEL.md` (the "Definition of 'active'" table, lines ~565-566) state the
formulas as:

```
hasActiveClientProfile   = user.hasClientProfile && user.isFullyVerified()
hasActiveProviderProfile = (professional.canOperate() || company.canOperate()) && user.isFullyVerified()
```

— omitting the `&& !user.whatsappOptedOut` term that is actually in
`profile-activation.service.ts` today (and is explicitly load-bearing per the service's own doc
comment, §3 above). Both docs predate the WhatsApp-opt-out work (per `identity/CLAUDE.md`'s
description of `UserWhatsAppOptedOutEvent`/`setWhatsAppOptedOut` as a dedicated later feature) and
were not updated when that term was added to the canonical service — consistent with
`.claude/rules/08-docs-and-backlog.md`'s note that architecture docs were last refreshed
2026-09-15 and code may have moved since. **Recommendation:** update both docs' formula tables to
add the `whatsappOptedOut` term (code is correct; the docs are stale) — left undone here per this
audit's read-only scope.

### 4c. `Company` self-activation asymmetry is implemented but not called out in `PROFILE_ACTIVATION_ORCHESTRATION.md`'s formula section

`PROFILE_ACTIVATION_ORCHESTRATION.md` §6 does mention "Company activation requires admin
verification" in passing (table row for `/companies/me/activate`), and `profiles/CLAUDE.md`
documents it clearly too, so this is minor/already adequately documented elsewhere — noting only
that a reader of the `PROFILE_ACTIVATION_ORCHESTRATION.md` formula table (§2) alone would not infer
this asymmetry; no action recommended beyond what's already written in `profiles/CLAUDE.md`.

### 4d. Tie-break order between the two orchestration pieces of code is inconsistent, but currently unreachable

`ProfileActivationService.getActivationStatus` picks **Professional** first when resolving
`activeServiceProviderId` (`professional?.canOperate?.() ? professional.serviceProviderId :
company!.serviceProviderId`), while `ProfileActivationPolicy.getActiveProfile()` picks **Company**
first ("Company wins if both somehow operate"). Today `ProfileActivationPolicy`'s mutual-exclusion
rule should make "both operate simultaneously" unreachable through normal activation flows, so this
is a latent inconsistency rather than an observed bug — worth a one-line code comment or a shared
constant if either service is touched next, not urgent enough to be its own backlog item.

## 5. Request state-diagram documentation — already exists, not duplicated here

Checked `docs/decisions/ADR-006-REQUEST-STATE-MACHINE.md` and
`docs/architecture/EspecialistBRC — Estados del pedido.md` (the file ADR-006 itself names as "the
source of truth for the state table, transition diagram and WhatsApp templates instead of
duplicating them here"). That file already contains:

- A `mermaid stateDiagram-v2` of the seven-state main path (`Borrador → Publicado|Enviado →
  Contacto → EnCurso → Terminado → Cerrado`, plus the `Terminado → Revision → Cerrado` support
  detour) — lines 15-31.
- A table of each main-path state's owner / exit action / expiry.
- A second table of all seven terminal alternates (`Vencido`, `Sin respuesta`, `Rechazado`,
  `Cancelado`, `No se concretó`, `Interrumpido`, and presumably `Abandonado` — matching the 15-value
  `RequestStatus` enum's `EXPIRED|NO_RESPONSE|REJECTED|CANCELLED|NOT_COMPLETED|INTERRUPTED|ABANDONED`).

This is adequate and already linked from `docs/README.md` and from `ADR-006`'s References section.
**No new Request state diagram was added by this audit** — the TODO item's "puede incluir los
diagramas de estado de `Request` que faltan" branch does not apply; nothing is missing there.

## 6. Summary for quick reference

| Question | Answer |
|---|---|
| Can one User hold multiple profiles at once? | Yes: up to one `Client` + one `Professional` + one `Company`, independent optional 1:1s on `userId`. Only Professional/Company are mutually exclusive on `canOperate()` (policy-enforced, not schema-enforced). |
| Is verification per-profile or per-User? | Per-User. One `isFullyVerified()` call gates both `hasActiveClientProfile` and `hasActiveProviderProfile` for that user identically. |
| Does `UserStatus` (SUSPENDED/BANNED) block `canOperate()`/activation? | **No** — confirmed gap, see §4a. Not referenced by `ProfileActivationService`, `RequestService.create()`, or JWT validation. |
| Is `whatsappOptedOut` part of the canonical "active" formula? | Yes, in code (§3); missing from `PROFILE_ACTIVATION_ORCHESTRATION.md` and `DOMAIN_MODEL.md` (§4b, doc drift, not fixed here). |
| Is the `Request` state diagram missing? | No — already in `docs/architecture/EspecialistBRC — Estados del pedido.md`, cross-referenced by ADR-006. |
