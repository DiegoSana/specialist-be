# Notifications

## Overview

The notification system supports multiple delivery channels:
- **IN_APP**: Stored notifications visible in the app
- **EMAIL**: Sent via SMTP or Mailgun API
- **WHATSAPP**: (Planned)

Notifications are stored as:
- `notifications`: The notification intent (type/title/body/data) for a user
- `notification_deliveries`: Per-channel delivery attempts (IN_APP/EMAIL/WHATSAPP)

In-app read/unread is represented by `notification_deliveries.readAt` for the `IN_APP` channel.

---

## API Endpoints

### List Notifications
```http
GET /api/notifications?take=20&unreadOnly=true
Authorization: Bearer <token>
```

### Mark as Read
```http
PATCH /api/notifications/:id/read
Authorization: Bearer <token>
```

### Mark All as Read
```http
PATCH /api/notifications/read-all
Authorization: Bearer <token>
```

### Get Preferences
```http
GET /api/notifications/preferences
Authorization: Bearer <token>
```

### Update Preferences
```http
PUT /api/notifications/preferences
Authorization: Bearer <token>
Content-Type: application/json

{
  "inAppEnabled": true,
  "externalEnabled": true,
  "preferredExternalChannel": "EMAIL"
}
```

---

## Preferences

User preferences are stored in `notification_preferences`:
- `inAppEnabled`: Enable/disable in-app notifications
- `externalEnabled`: Enable/disable email/whatsapp notifications
- `preferredExternalChannel`: `EMAIL` (default) or `WHATSAPP`
- `overrides`: Per notification type overrides

---

## Email Providers

The system supports three email providers, configured via `EMAIL_PROVIDER` environment variable.

### SMTP (Default)

Used for local development with Mailpit or production SMTP servers.

```env
EMAIL_PROVIDER=smtp
NOTIFICATIONS_SMTP_HOST=localhost
NOTIFICATIONS_SMTP_PORT=1025
NOTIFICATIONS_SMTP_USER=
NOTIFICATIONS_SMTP_PASS=
NOTIFICATIONS_SMTP_FROM=noreply@specialist.local
```

For Gmail SMTP:
```env
EMAIL_PROVIDER=smtp
NOTIFICATIONS_SMTP_HOST=smtp.gmail.com
NOTIFICATIONS_SMTP_PORT=587
NOTIFICATIONS_SMTP_USER=your-email@gmail.com
NOTIFICATIONS_SMTP_PASS=your-app-password  # NOT your Gmail password!
NOTIFICATIONS_SMTP_FROM=your-email@gmail.com
```

> ⚠️ Gmail requires an [App Password](https://support.google.com/accounts/answer/185833) with 2-Step Verification enabled.

### Mailgun API

For production use with Mailgun:

```env
EMAIL_PROVIDER=mailgun
MAILGUN_API_KEY=key-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
MAILGUN_DOMAIN=mg.yourdomain.com
MAILGUN_FROM=Specialist <noreply@yourdomain.com>
```

### Ethereal (dynamic test SMTP)

For the pre-launch Fly.io testing deploy (`fly.toml`) only - **not** local dev, which uses
Mailpit (below):

```env
EMAIL_PROVIDER=ethereal
```

No other configuration needed. On first send, `EtherealEmailSender`
(`src/notifications/infrastructure/email/ethereal-email-sender.ts`) provisions a throwaway
Ethereal (ethereal.email) test account via `nodemailer.createTestAccount()`, memoized for the
process lifetime (a fresh account is created on every app boot - fine, since nothing needs to
persist beyond each send's own preview link). Every send's preview URL is logged
(`[Ethereal] preview: https://ethereal.email/message/...`) and stored on the notification
delivery's `providerMessageId`, visible to admins via `GET /admin/notifications` /
`GET /admin/notifications/:id`. Emails are never really delivered - never use this once real
users/real email testing exist.

Because the account is re-created on every boot, there is no static, documented set of Ethereal
login credentials - `GET /admin/notifications/email-status` (Admin only) reports the currently
active `EMAIL_SENDER` provider and, when it's Ethereal, the live account's login URL/user/pass
(lazily provisioning the account via `describe()` on the `EmailSender` port if `send()` hasn't
been called yet in this process). Response shape:
`{ provider: 'smtp' | 'mailgun' | 'ethereal', ethereal?: { loginUrl, user, pass } }`.
The account-ready boot log line also includes the password now
(`[Ethereal] test account ready: ... (user=..., pass=...)`), matching nodemailer's own examples -
these are throwaway fake-mailbox credentials with zero real-world value.

---

## Local Development with Mailpit

Docker Compose includes Mailpit for local email testing:

```yaml
mailpit:
  image: axllent/mailpit:latest
  ports:
    - "8025:8025"  # Web UI
    - "1025:1025"  # SMTP
```

Access the web UI at: http://localhost:8025

---

## Background Dispatch (External Channels)

External deliveries (EMAIL/WHATSAPP) are processed by a cron job running every minute.

### Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `NOTIFICATIONS_DISPATCH_ENABLED` | Enable background dispatch | `false` |
| `NOTIFICATIONS_DISPATCH_BATCH_SIZE` | Deliveries per tick | `25` |
| `NOTIFICATIONS_DISPATCH_MAX_ATTEMPTS` | Max attempts before FAILED | `5` |
| `NOTIFICATIONS_DISPATCH_RETRY_BASE_SECONDS` | Exponential backoff base | `60` |
| `NOTIFICATIONS_DISPATCH_RETRY_MAX_SECONDS` | Backoff cap | `3600` |

### Retry Behavior

- Failed attempts are rescheduled with exponential backoff + jitter
- After max attempts, the delivery is marked `FAILED`
- `nextAttemptAt` determines when retry is allowed

---

## Retention

A daily job deletes notifications older than:
- `NOTIFICATIONS_RETENTION_DAYS` (default: 90)

---

## Notification Types

| Type | Trigger | Recipients |
|------|---------|------------|
| `REQUEST_STATUS_CHANGED` | Request status update | Client & Service Provider |
| `REQUEST_INTEREST_EXPRESSED` | Provider shows interest | Client |
| `REQUEST_PROFESSIONAL_ASSIGNED` | Provider assigned | Service Provider |
| `REQUEST_INTEREST_NOT_CHOSEN` | A `RequestInterest` transitions to `NOT_CHOSEN` (`requests.request_interest.status_changed`, `toStatus === NOT_CHOSEN` — the client chose a different provider) | The non-chosen Service Provider (`providerUserId`); no-op if it's null |
| `REQUEST_MATCHING_TRADE_CREATED` | A public Request is created with a trade (`requests.request.created`, `isPublic && tradeId`) | Every Professional with `notifyOnNewMatchingRequest=true` and `canOperate()`, in-app only (`includeExternal: false`) — WhatsApp is sent directly via `WhatsAppMessagingPort`, bypassing the generic dispatch pipeline (its WhatsApp branch isn't implemented yet) |
| `REVIEW_APPROVED` | Admin approves review | Service Provider |
| `REQUEST_ATTENTION_FLAGGED` | A request is flagged `AT_RISK`/`ABANDONED`/`ESCALATED` | Every admin |
| `COMPANY_VERIFIED` / `COMPANY_REJECTED` / `COMPANY_SUSPENDED` | An admin moves a Company to ACTIVE/VERIFIED, REJECTED or SUSPENDED (`profiles.company.status_changed`, via verify or `PUT /admin/companies/:id/status`; only if the status changed) | The company owner, forced to `EMAIL` |
| `WHATSAPP_OPTED_OUT` | `User.whatsappOptedOut` transitions `false -> true` (WhatsApp reply "STOP", admin override via `PUT /admin/users/:id/whatsapp-opt-out`, or self-service via `POST /users/me/whatsapp-opt-out`) | The opted-out user, forced to `EMAIL` regardless of their `preferredExternalChannel` (see below) |
| `WHATSAPP_REACTIVATED` | `User.whatsappOptedOut` transitions `true -> false` (today only via admin override, `PUT /admin/users/:id/whatsapp-opt-out`) | The reactivated user, forced to `EMAIL` regardless of their `preferredExternalChannel` (see below) |
| `SUPPORT_CONVERSATION_NEEDS_ATTENTION` | A `SupportConversation` (Support context) is created, or reopened by a new inbound message after being `RESOLVED` - never on message 2..N of an already-`OPEN` conversation | Every admin, in-app only (`includeExternal: false`) |

> **Note**: Service Provider can be either a Professional (individual) or a Company.
> The notification system uses `providerUserId` to send notifications to the correct user.

---

## Event-Driven Architecture

Notifications are created via domain events:

```typescript
// When a review is approved
await this.eventBus.publish(new ReviewApprovedEvent({
  reviewId: review.id,
  serviceProviderId: review.serviceProviderId,
  providerUserId: provider.userId,       // For direct notification
  providerType: ProviderType.PROFESSIONAL, // or COMPANY
  // Backward compat
  professionalId: review.serviceProviderId,
}));

// Handler creates the notification using providerUserId directly
@OnEvent(ReviewApprovedEvent.EVENT_NAME)
async handleReviewApproved(event: ReviewApprovedEvent) {
  await this.notifications.createForUser({
    userId: event.payload.providerUserId,
    type: 'REVIEW_APPROVED',
    title: '¡Tenés una nueva reseña!',
    includeExternal: true,
    data: {
      serviceProviderId: event.payload.serviceProviderId,
      providerType: event.payload.providerType,
    },
  });
}
```

### Event Payload Structure

All provider-related events include:

| Field | Type | Description |
|-------|------|-------------|
| `serviceProviderId` | string | The ServiceProvider ID |
| `providerUserId` | string | The user ID to notify |
| `providerType` | `PROFESSIONAL` \| `COMPANY` | Type of provider |
| `providerName` | string | Display name for notifications |
| `professionalId` | string | (Deprecated) Backward compatibility |

### Forcing the external channel

`NotificationService.createForUser` normally derives the external channel from the recipient's
own `preferredExternalChannel` preference (`EMAIL` by default, or `WHATSAPP` if they opted into
it). Pass `forceExternalChannel: NotificationChannel.EMAIL` (or `.WHATSAPP`) to bypass that and
guarantee a specific channel — used by both `WHATSAPP_OPTED_OUT` and `WHATSAPP_REACTIVATED`
(`UserWhatsAppOptedOutHandler`,
`src/notifications/application/handlers/user-whatsapp-opted-out.handler.ts`) so neither notice is
ever itself routed through WhatsApp: unusable by definition for the opted-out case, and the whole
point being communicated in the reactivation case.

```typescript
// Identity context: UserService.setWhatsAppOptedOut publishes one of these on each transition
// (never both, never when the value doesn't change), whether triggered by the WhatsApp reply
// classifier or the admin override (UserService.updateWhatsAppOptOutForUser).
await this.eventBus.publish(new UserWhatsAppOptedOutEvent({ userId })); // false -> true
await this.eventBus.publish(new UserWhatsAppReactivatedEvent({ userId })); // true -> false

// Handler (Notifications context) forces EMAIL for either:
await this.notifications.createForUser({
  userId,
  type: 'WHATSAPP_OPTED_OUT', // or 'WHATSAPP_REACTIVATED'
  title: 'Te diste de baja de WhatsApp', // or 'Volviste a habilitar WhatsApp'
  includeExternal: true,
  requireExternal: true,
  forceExternalChannel: NotificationChannel.EMAIL,
});
```
