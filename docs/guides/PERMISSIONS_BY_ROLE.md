# Permisos por Rol - Specialist

> Resumen de qué puede hacer cada tipo de usuario en la API. La validación se implementa con el [patrón AuthContext + dominio](../architecture/AUTHORIZATION_PATTERN.md). El concepto **"perfil activo"** (cliente o proveedor) se obtiene desde un único punto de orquestación: [ProfileActivationService](../architecture/PROFILE_ACTIVATION_ORCHESTRATION.md).

---

## Roles y perfiles

| Rol / Perfil | Descripción |
|--------------|-------------|
| **Usuario autenticado** | Cualquier usuario con JWT válido |
| **Cliente** | Usuario con perfil de cliente activo (`hasClientProfile`) |
| **Profesional** | Usuario con perfil profesional (`hasProfessionalProfile`); puede estar activo o inactivo |
| **Empresa** | Usuario con perfil de empresa (`hasCompanyProfile`); puede estar activa o inactiva |
| **Proveedor** | Quien ofrece servicios: **Profesional o Empresa**. Solo uno puede estar “activo” (operando) a la vez. Incluye expresar interés, job board, ser asignado, calificar al cliente. |
| **Admin** | Usuario con `isAdmin: true` |

Un mismo usuario puede ser Cliente y tener además perfil Profesional o Empresa (solo uno activo a la vez). Ver [Company Profiles](./architecture/COMPANY_PROFILES.md).

**Restricción MVP (multi-perfil):** un usuario "cliente puro" (`hasClientProfile: true` y sin
ningún perfil de proveedor todavía) **no puede** crear un perfil Profesional ni de Empresa
(`POST /professionals/me`, `POST /companies/me` responden `403 Forbidden`). Un usuario que ya
tiene **cualquier** perfil de proveedor (Profesional o Empresa) sí puede crear el otro tipo de
proveedor, aunque también tenga perfil de cliente. Ver `UserEntity.canCreateProfessionalProfile()`
/ `canCreateCompanyProfile()`.

### Usuario suspendido o baneado (`UserStatus`)

Gate independiente de "perfil activo", chequeado a nivel identidad/autenticación, **antes** de
que se consulte `ProfileActivationService`: un usuario con `User.status` en `SUSPENDED` o
`BANNED` (`UserEntity.isBlocked()`) no puede autenticarse ni usar ningún endpoint protegido por
`JwtAuthGuard`, sin importar el estado de sus perfiles.

- **Login** (`POST /auth/login`, `/auth/google/callback`, `/auth/facebook/callback`):
  `AuthenticationService` rechaza con `401 Unauthorized` y un mensaje genérico ("Tu cuenta fue
  suspendida. Contactá a soporte para más información.") si `user.isBlocked()`. `PENDING` sigue
  pudiendo loguearse (no es un bloqueo).
- **Cualquier request autenticado posterior, incluida la creación de solicitudes**
  (`AuthenticationService.validateUserById`, invocado por `JwtStrategy` en cada request con JWT):
  mismo chequeo y mismo mensaje. Esto cubre el caso en que un admin suspende a un usuario que ya
  tenía un JWT válido emitido — ese JWT deja de servir en la siguiente request, sin esperar a que
  expire ni a un nuevo login. No hace falta un chequeo aparte en `RequestService.create()`: al
  llegar ahí, `@CurrentUser()` ya viene resuelto por el guard, que corta antes.
- Un admin cambia `User.status` vía `PUT /admin/users/:id/status` (`UserService.updateStatusForUser`).

### Perfiles: activo y verificado

Un perfil **opera** (aparece en catálogo, puede recibir asignaciones) cuando:

- **Professional**: `status` es `ACTIVE` o `VERIFIED` (y usuario con email y teléfono verificados para aparecer en GET /providers).
- **Company**: igual: `status` es `ACTIVE` o `VERIFIED` (y usuario verificado para GET /providers).

**Estados:**

- **Professional**: `PENDING_VERIFICATION` → (en MVP puede auto-activarse y pasar a `ACTIVE`) → `ACTIVE` o `VERIFIED`. `INACTIVE` = el usuario eligió operar con Company.
- **Company**: `PENDING_VERIFICATION` → **solo admin** puede verificar → `ACTIVE` o `VERIFIED`. No se puede auto-activar mientras esté pendiente. `INACTIVE` = el usuario eligió operar con Professional.

**Activar perfil** (`POST /professionals/me/activate` o `POST /companies/me/activate`): elige qué perfil está “operando” (el otro se desactiva). Professional en `PENDING_VERIFICATION` puede activarse en MVP; Company **solo** si ya está `ACTIVE` o `VERIFIED` (verificado por admin).

---

## Cliente

### Puede

- Ver y editar su perfil (`GET/PATCH /users/me`).
- Activar perfil de cliente (`POST /users/me/client-profile`).
- Crear solicitudes (`POST /requests`). **Requiere perfil de cliente activo:** usuario con email y teléfono verificados (aplica tanto a solicitud pública como a solicitud directa). Ver [Perfil activo](../../architecture/PROFILE_ACTIVATION_ORCHESTRATION.md).
- Ver sus propias solicitudes y las que le asignaron (como proveedor).
- Ver solicitudes públicas disponibles si además es proveedor.
- Editar, agregar/quitar fotos y cambiar estado de **sus** solicitudes (dentro de las reglas de negocio).
- Ver interesados **solo en sus propias solicitudes** (`GET /requests/:id/interests` — el backend valida que sea el dueño del request; si no, 403).
- Asignar un proveedor a una solicitud pública (`POST /requests/:id/assign-provider`; el admin también puede, ver `canAssignProviderBy`).
- Crear, editar y eliminar **su** reseña de un request completado (estado PENDING hasta moderación).
- Ver notificaciones propias y gestionar preferencias.
- Solicitar y confirmar verificación de email y teléfono.
- Subir archivos y acceder a archivos privados propios.

### No puede

- Ver solicitudes de otros clientes (salvo las públicas sin asignar si es proveedor).
- Asignar proveedor en solicitudes que no le pertenecen.
- Moderar reseñas (aprobar/rechazar).
- Acceder a endpoints de admin.
- Ver datos sensibles de otros usuarios (email, teléfono de otros proveedores en listados públicos).
- Crear un perfil Profesional o de Empresa si es "cliente puro" (sin ningún perfil de proveedor
  todavía) — restricción MVP, ver arriba.

---

## Profesional / Empresa (Proveedor)

### Puede

- Todo lo que puede un usuario autenticado (perfil, notificaciones, verificación, etc.).
- Crear y editar su perfil profesional o de empresa (`/professionals/me` o `/companies/me`).
- Activar perfil profesional o empresa (`POST /professionals/me/activate`, `POST /companies/me/activate`). Ver reglas en [Perfiles: activo y verificado](#perfiles-activo-y-verificado).
- Ver catálogo unificado de proveedores (`GET /providers`): lista profesionales y empresas en una sola respuesta; filtro `providerType=PROFESSIONAL|COMPANY|ALL`. Usado en el frontend en la página de listado de especialistas y al crear una solicitud (elegir proveedor).
- Ver solicitudes disponibles (job board) (`GET /requests/available`).
- Expresar interés en solicitudes públicas (`POST /requests/:id/interest`).
- Ver y retirar su interés (`GET/DELETE /requests/:id/interest`).
- Ver solicitudes en las que está asignado (avanzar el estado: aceptar/rechazar `SENT`, `IN_PROGRESS`, marcar `FINISHED`/`INTERRUPTED`, agregar fotos).
- Calificar al cliente al finalizar el trabajo (`POST /requests/:id/rate-client`) **solo en solicitudes donde está asignado** (el backend valida con `canRateClientBy`; solo el proveedor asignado puede calificar). Desde el rediseño de reviews bidireccional (2026-09-30) esto crea un `Review(direction: PROVIDER_TO_CLIENT, status: PENDING)` — pasa por la misma moderación de admin que la reseña cliente→proveedor, y solo puede hacerse una vez por solicitud (`ConflictException` en el segundo intento).
- Gestionar galería de su perfil (agregar/eliminar fotos).

### No puede

- Ver interesados en una solicitud (solo el cliente dueño).
- Asignar proveedor a una solicitud (solo el cliente).
- Ver solicitudes privadas de otros (solo las propias o las públicas sin asignar).
- Moderar reseñas.
- Ver datos sensibles de otros proveedores en búsquedas (ej. en listados públicos no se exponen whatsapp/dirección completa).

---

## Admin

### Puede

- Todo lo anterior según los perfiles que tenga el usuario.
- Listar y ver usuarios (`GET /admin/users`, `GET /admin/users/:id`).
- Cambiar estado de usuarios (`PUT /admin/users/:id/status`).
- Ver y forzar manualmente el opt-out de WhatsApp de un usuario (`GET /admin/users` /
  `GET /admin/users/:id` incluyen `whatsappOptedOut`/`whatsappOptedOutAt`;
  `PUT /admin/users/:id/whatsapp-opt-out`). Marcarlo en `true` dispara una notificación
  (`WHATSAPP_OPTED_OUT`, forzada por email) avisándole al usuario que no podrá crear solicitudes
  ni mostrar interés hasta revertirlo; limpiarlo no notifica.
- Listar y ver profesionales y empresas.
- Cambiar estado de profesionales y empresas (verificar, suspender, etc.).
- Verificar empresas (`POST /companies/:id/verify`).
- Listar requests con filtros (`GET /admin/requests`) y ver el detalle completo de cualquier
  request, sin el chequeo de `canBeViewedBy` de participantes (`GET /admin/requests/:id`).
- Actuar como **Soporte**: resolver requests en `UNDER_REVIEW` -> `CLOSED`
  (`POST /admin/requests/:id/resolve-review`). MVP: no existe un rol de soporte separado, lo hace
  cualquier admin (TODO: rol dedicado si hace falta). Los actores del modelo de estados son
  Cliente, Especialista, Sistema (vencimientos/cierre automático) y Soporte.
- Listar notificaciones y ver estadísticas de delivery (`GET /admin/notifications`, `GET /admin/notifications/stats`).
- Reenviar notificaciones fallidas (`POST /admin/notifications/:id/resend`).
- Ver el visor de conversaciones de WhatsApp: listar conversaciones y ver el hilo completo de una
  solicitud (`GET /admin/whatsapp/config`, `GET /admin/whatsapp/conversations`,
  `GET /admin/whatsapp/conversations/:requestId`). Requiere solo `isAdminUser()`.
- Forzar el disparo inmediato de una regla de follow-up para una solicitud
  (`POST /admin/whatsapp/conversations/:requestId/trigger-followup`). Requiere solo
  `isAdminUser()` - funciona con cualquier proveedor de WhatsApp (Twilio o local); solo programa
  una interacción `PENDING`, el envío real sigue pasando por el dispatch job/adapter normal.
- Simular una respuesta entrante de WhatsApp
  (`POST /admin/whatsapp/conversations/:requestId/simulate-reply`). Además de `isAdminUser()`,
  esta ruta requiere que el backend esté en **dev mode** (`NODE_ENV !== 'production'` **y**
  `WHATSAPP_PROVIDER=local`); si no, responde 404 (no 403) tanto porque el controller que la
  expone no se registra en producción como porque el servicio vuelve a validar en runtime.
- Ver reviews pendientes de moderación, ambas direcciones (`GET /reviews/admin/pending`).
- Aprobar o rechazar reviews (`POST /reviews/:id/approve`, `POST /reviews/:id/reject`). Aprobar una
  `CLIENT_TO_PROVIDER` recalcula `ServiceProvider.averageRating/totalReviews`; aprobar una
  `PROVIDER_TO_CLIENT` recalcula `User.clientAverageRating/clientTotalReviews` del cliente.
- Destacar/quitar destaque de una reseña aprobada (`POST /reviews/:id/feature`, body
  `{ isFeatured: boolean }`) — curaduría manual para los "featuredReviews" que ve el proveedor en
  el detalle de una solicitud/interés, no hay algoritmo automático.
- Ver y responder el canal de soporte por WhatsApp: listar conversaciones, ver el hilo completo,
  responder, resolver y reabrir (`GET /admin/support/conversations`,
  `GET /admin/support/conversations/:id`, `POST /admin/support/conversations/:id/reply`,
  `POST /admin/support/conversations/:id/resolve`,
  `POST /admin/support/conversations/:id/reopen`). Requiere solo `isAdminUser()` - a diferencia
  de las dos rutas dev-only de WhatsApp arriba, responder acá **no** está dev-gated (es una
  capacidad real de producción); su red de seguridad es el chequeo de la ventana de 24hs (400
  `WHATSAPP_WINDOW_EXPIRED` si expiró) y el límite de 1500 caracteres por mensaje.

### No puede (en el MVP)

- No hay roles intermedios (ej. “soporte” sin acceso total).
- La auditoría de acciones admin está en backlog.

---

## Resumen por recurso

| Recurso | Cliente (dueño) | Proveedor (asignado) | Proveedor (otro) | Admin |
|---------|------------------|----------------------|------------------|-------|
| **Request** (propia) | Ver, editar, fotos, estado, asignar, ver interesados | — | — | Ver, listar |
| **Request** (pública sin asignar) | — | Ver, expresar interés | Ver, expresar interés | Ver |
| **Request** (asignada a otro) | — | — | No ver | Ver |
| **Review** (propia PENDING, cualquier dirección) | — | — | — | Moderar, destacar |
| **Review** (propia) | Crear, editar, eliminar (si PENDING) | Crear (`rate-client`, si PENDING) | — | Ver, moderar |
| **Review** (aprobada pública) | Ver | Ver | Ver | Ver |
| **Review** (contenido de la contraparte, no revelada) | Oculto hasta reveal (doble-ciego) | Oculto hasta reveal | — | Ver siempre |
| **Rating de cliente** (`User.clientAverageRating/totalReviews`) | — (visible al proveedor "en contexto", sin perfil propio) | Ver en detalle de solicitud/interés | Ver en detalle de solicitud/interés | Ver |
| **Perfil profesional/empresa** | — | Editar el propio | Ver público | Ver, cambiar estado |
| **Notificaciones** | Propias | Propias | Propias | Listar todas, reenviar |
| **Usuarios** | Ver/editar el propio | Idem | Idem | Listar, ver, cambiar estado |

---

## Referencias

- [Patrón de autorización](./architecture/AUTHORIZATION_PATTERN.md)
- [Estructura de la API](../API_STRUCTURE.md)
- [Company Profiles](./architecture/COMPANY_PROFILES.md)

## Request contact data and photos (2026-09)

- Client/provider phone (and provider email) appear in request responses only for the client owner and the assigned provider once contact is released (`CONTACT_RELEASED` through `CLOSED`); admins always see them. Never in `DRAFT`/`PUBLISHED`/`SENT` or terminal no-agreement states, and never in the limited view for interested providers.
- `IN_PROGRESS -> INTERRUPTED`: client or assigned provider.
- Request photos can be added/removed on active states and on `CLOSED`; not on `EXPIRED|NO_RESPONSE|REJECTED|CANCELLED|NOT_COMPLETED|INTERRUPTED|ABANDONED`.
