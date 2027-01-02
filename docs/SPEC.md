# UDevs Hub Backend Specification

Version 1.1 (draft), 1 January 2027

This is the reference for building and reviewing the backend. Code comments that say "the spec" mean this file, and the section numbers match them. If the code and this file disagree, raise it with the team, then fix whichever is wrong.

Sources: the PERN Stack Development Workflow PDF, the existing Users module, and the frontend services. Items marked **(proposed)** come from none of these and need the team's confirmation. Open questions are in section 13.

## 1. Overview

UDevs Hub is a role-based portal that manages courses, classes, enrollments, attendance, recruitment and UDevs services (hosting, servers, cloud servers, VPS and domains). Every role also gets an AI Assistant.

| Module | Status |
|---|---|
| Users | Built |
| Auth and password requests | Next |
| Courses, classes | To build |
| Enrollments, attendance | To build |
| Recruitment, activity log API | To build (log entries are already written) |
| Services and orders | To build |
| AI Assistant, dashboards | To build |

Not included: online payments, automatic domain registration and automatic server setup. Prices show "Ask on WhatsApp".

## 2. Architecture

- Node.js, Express 4, PostgreSQL and Sequelize 6.
- REST API under `/api/v1`. JSON everywhere, except file uploads (`multipart/form-data`).
- Schema changes go through versioned migrations. Do not use `sequelize.sync()`, because it never changes an existing table.
- Settings and secrets come from `.env`, which is never committed. Development, staging and production each have their own.
- Uploaded files are stored outside `public/`.

### Folder structure

```
app.js          Express setup            server.js     starts the app and daily jobs
config/         env, database, storage   routes/       URL and middleware order
                                         controllers/  read request, send response
middleware/     auth, upload, errors     services/     business rules, transactions
validators/     request rules            models/       tables and associations
utils/          small helpers            migrations/   schema changes
scripts/        developer tools          tests/        automated tests
```

Each module adds one file per layer, for example `courseRoutes.js`, `courseController.js`, `courseService.js`, `courseModel.js` and `courseValidators.js`. Use the Users module as the pattern.

## 3. API conventions

Success (`meta` is only for lists):

```json
{ "success": true, "data": [], "message": "Users fetched", "meta": { "page": 1, "limit": 10, "total": 42 } }
```

Error:

```json
{ "success": false, "code": "VALIDATION_ERROR", "message": "A valid email is required", "errors": [{ "field": "email", "message": "A valid email is required" }] }
```

| Status | Codes |
|---|---|
| 400 | `INVALID_JSON`, `INVALID_FILE`, `NO_CHANGES` |
| 401 | `UNAUTHORIZED`, `TOKEN_EXPIRED`, `INVALID_CREDENTIALS` |
| 403 | `FORBIDDEN`, `CANNOT_MODIFY_SELF` |
| 404 | `NOT_FOUND`, `USER_NOT_FOUND`, `FILE_NOT_FOUND` |
| 409 | `DUPLICATE`, `LAST_ADMIN`, `HAS_HISTORY`, `CLASS_CONFLICT` |
| 413 | `PAYLOAD_TOO_LARGE`, `FILE_TOO_LARGE` |
| 422 | `VALIDATION_ERROR` |
| 423 | `ACCOUNT_LOCKED` |
| 429 | `TOO_MANY_REQUESTS` |
| 500 | `INTERNAL_ERROR` (details are logged, never sent) |

- Field names are camelCase in JSON and snake_case in the database.
- Lists accept `page` (from 1) and `limit` (default 10, maximum 100).
- Partial updates use `PATCH`.
- Dates are `YYYY-MM-DD`, class times are 24-hour `HH:MM` in Pakistan time, and timestamps are ISO 8601 UTC.

## 4. Database models

All primary keys are UUIDs. Every table has `createdAt`, and `updatedAt` unless it is append only. Foreign keys use `ON DELETE RESTRICT` and are indexed.

**users**

| Field | Rules |
|---|---|
| role | `admin`, `hr`, `instructor`, `student`, `customer`. Required, with no default |
| fullName, email | Required. Email is unique and stored in lowercase |
| passwordHash | bcrypt, cost 12. Never returned |
| phone, guardianPhone | `03001234567` or `+923001234567` |
| linkedinUrl | http or https, maximum 500 characters |
| cnicNumber | Unique. Accepts 13 digits with or without dashes, always stored as `XXXXX-XXXXXXX-X` |
| photoPath, cnicFrontPath, cnicBackPath | Random file names. Never returned |
| companyName, interest | Customers only. Interest is `services`, `courses` or `both` |
| status, deactivatedAt | `active` or `inactive`, and when the account was deactivated |
| failedLoginCount, lockedUntil, lastLoginAt | Login protection |
| tokenVersion | Raised to log the user out everywhere |
| createdBy | The admin who made the account. Empty for sign-ups and seeded admins |
| deletedAt | Soft delete. The email and CNIC stay reserved |

**Other tables**

| Table | Fields |
|---|---|
| refresh_tokens **(proposed)** | userId, tokenHash, expiresAt, revokedAt |
| password_change_requests | userId, status (`pending`, `done`, `rejected`), requestedAt, handledBy, handledAt |
| courses | code (unique, such as `FS`), name, description, duration, mode, price (empty means "Ask on WhatsApp"), status (`active` is public, `pending` is hidden), imagePath |
| classes | courseId, code (unique, such as `FS-01`), instructorId, mode, days (`Mon` to `Sun`), startTime, endTime, startDate, status (`active`, `completed`, `cancelled`) **(proposed values)** |
| enrollments | userId, courseId, classId (empty until approved), status (`pending`, `approved`, `rejected`), requestedAt, handledBy, handledAt |
| attendance | classId, studentId, date, status (`present`, `late`, `absent`), markedBy. Unique on class, student and date |
| candidates | name, position, stage, email, phone, notes (maximum 500), documentPath, appliedOn, hiredOn, addedBy |
| candidate_stage_history | candidateId, fromStage, toStage, changedBy, changedAt |
| services | type (`hosting`, `server`, `cloud_server`, `vps`, `domain`), name, description, isVisible |
| service_orders | customerId, serviceId, label (site or domain name), status (`pending`, `active`, `rejected`, `expired`), requestedAt, approvedBy, renewalDate, notes |
| ai_conversations, ai_messages | userId; conversationId, sender (`user`, `assistant`), content |
| activity_logs | actorId (empty when the system did it), module, action, entityType, entityId, message, meta, ip. Append only |

`mode` is `physical`, `online` or `both`. Candidate stages are `applied`, `screening`, `interview`, `offered` and `hired`.

## 5. File uploads

- JPG, PNG or WebP images, up to 5 MB each. The real file content is checked, not only its type header.
- Fields: `photo`, `cnicFront`, `cnicBack`.
- Candidate CVs are PDF, up to 5 MB **(proposed)**.
- File names are random. Files from failed requests are removed.
- Files are only sent through a route that checks the login and permission.
- CNIC images are permanently deleted 1 month after a user is deleted or deactivated. A daily job does this and logs it. Images of active users are never deleted. Nobody has to upload CNIC images a second time, even if they are reactivated after the month has passed.

## 6. Request pipeline

`authenticate → authorize → upload → validate → controller → service → model`

- **authenticate** checks the token, loads the user, and rejects inactive or deleted users and old `tokenVersion` values. The role always comes from the database, not the token.
- **authorize** checks the role. Ownership rules, such as "own class only", belong in the service.
- **Changes and their activity log entry** are saved in one transaction.
- Hiding something in the frontend is never enough. The backend enforces every rule.

## 7. Auth

| Endpoint | Access | Purpose |
|---|---|---|
| `POST /auth/login` | Public | Returns an access token and the user, and sets the refresh cookie |
| `POST /auth/register` | Public | Creates a customer. Any role sent by the client is ignored |
| `POST /auth/refresh` | Refresh cookie | Returns a new access token and replaces the refresh token |
| `POST /auth/logout` | Refresh cookie | Cancels the refresh token and clears the cookie |
| `GET /auth/me` | Logged in | Own profile |
| `PATCH /auth/me` | Logged in | Updates own `fullName` and `phone` **(proposed fields)** |
| `POST /auth/change-password` | Admin | Changes the admin's own password. Needs `currentPassword` and `newPassword` |
| `POST /auth/password-request` | Public | Asks an admin for a new password |

**Tokens**
- The access token lasts 15 minutes and carries `sub`, `role` and `tokenVersion`.
- The refresh token lasts 7 days **(proposed)**. It is kept in an `httpOnly`, `Secure` cookie, and only its hash is stored.

**Login protection**
- Five failed attempts lock the account for 15 minutes. A successful login resets the count.
- A wrong email and a wrong password give the same message.
- Login, register and password-request are rate limited.

**Passwords**
- 8 characters minimum and 72 **bytes** maximum, which is the bcrypt limit.
- Only admins can change passwords: their own, and those of other users. Everyone else sends a request, and an admin sets a new one.
- An admin changes their own password through `change-password`, which checks the current password **(proposed)**. The reset endpoint is only for other users. An admin who forgets their password needs another admin to reset it.
- `password-request` takes an email and always gives the same reply, so it does not reveal who has an account. A user can have one pending request at a time.
- Any password change logs the user out everywhere. A generated password is shown to the admin once and is never stored or logged.

**Masking**

| Data | Admin | HR | Owner | Others |
|---|---|---|---|---|
| CNIC number | Masked in lists, full on the detail page | No | Masked **(proposed)** | No |
| CNIC images | Yes | **No** | Yes | No |
| Photo | Yes | Yes | Yes | No |
| Guardian phone | Yes | No | Yes **(proposed)** | No |
| Password hash, token version, file paths | Never | Never | Never | Never |

The masked format is `35202-xxxxx-0`.

## 8. Roles

| Area | Admin | HR | Instructor | Student | Customer |
|---|---|---|---|---|---|
| Users | Full | View | – | – | – |
| Courses | Full | View | View | View | View |
| Classes | Full | – | Own | Own | – |
| Enrollments | Full | – | Own students | Request, view own | Request, view own |
| Attendance | View all | – | Mark own classes | View own | – |
| Recruitment | Full | Full | – | – | – |
| Activity log | View | View | – | – | – |
| Services | Full | – | – | – | Order, view own |
| AI Assistant | Yes | Yes | Yes | Yes | Yes |

- Only an admin creates admin, HR, instructor and student accounts.
- Public sign-up creates customers only.
- Three admins are seeded: Usama, UDevs HR and UDevs Admin.

## 9. Module rules

### Users

| Endpoint | Access |
|---|---|
| `GET /users` (filters: `role`, `status`, `q`), `GET /users/:id` | Admin, HR |
| `POST /users`, `PATCH /users/:id`, `DELETE /users/:id` | Admin |
| `PATCH /users/:id/status`, `POST /users/:id/reset-password` | Admin |
| `GET /users/:id/documents/:type` (`photo`, `cnic-front`, `cnic-back`) | See Masking, section 7 |
| `GET /password-requests`, `PATCH /password-requests/:id` | Admin |

- Students and instructors need a CNIC number, LinkedIn URL, photo and both CNIC images. Students also need a guardian phone.
- Admins cannot delete, deactivate or change the role of their own account.
- The last active admin cannot be deleted, deactivated or given another role.
- A user with history cannot be deleted, only deactivated. History means logged actions, created users, enrollments, attendance, classes taught, candidates or service orders.
- To make a customer a student, an admin changes the role on the existing account and adds the required student details. The email, password and past orders stay the same.
- Customers are left out of the default user list and shown under Services.

### Courses

- `GET /courses` and `GET /courses/:id` are public and return active courses. Admins see all.
- `POST`, `PATCH` and `DELETE` are for admins. A course with classes or enrollments cannot be deleted, only hidden.
- The WhatsApp inquiry link uses 03249351851 with a message naming the course.

### Classes

- `GET /classes` returns all classes for admins, and own classes for instructors and students. `GET /timetable` returns the student's timings.
- `POST`, `PATCH` and `DELETE` are for admins.
- A student can be in several classes at the same time.
- An instructor cannot have two active classes that overlap on the same day. This returns `CLASS_CONFLICT`.
- `endTime` must be after `startTime`.

### Enrollments

- `POST /enrollments` is for students and customers. The same course cannot be requested twice while a request is pending or approved.
- `GET /enrollments` returns all for admins, own students for instructors, and own for students and customers.
- `PATCH /enrollments/:id/approve` (needs `classId` for students) and `/reject` are for admins. The class must belong to the requested course, and must not overlap with another active class the student is in **(proposed)**.
- Approving a customer does not make them a student or give access to classes. An admin first changes their role to student (see Users), then assigns a class to the approved enrollment with `PATCH /enrollments/:id` **(proposed)**.

### Attendance

- `GET /classes/:id/attendance?date=` and `POST /classes/:id/attendance` are for the class instructor. One request saves the whole class. Saving again updates that day.
- Only students approved for the class can be marked. Future dates are rejected.
- `GET /attendance/me` returns a student's records and percentage. `GET /attendance` and `GET /attendance/report?classCode=&from=&to=` are for admins.
- Percentage = (present + late) ÷ all marked days **(proposed)**.

### Recruitment

- `GET`, `POST`, `PATCH` and `DELETE /candidates` are for admins and HR. `GET /candidates/board` groups candidates by stage.
- `PATCH /candidates/:id/stage` changes the stage and saves the history. Moving to `hired` sets `hiredOn`.

### Activity log

- `GET /activity` is for admins and HR, with filters for actor, module and date.
- Every create, update, delete, approve, reject and stage change is logged. Entries cannot be changed or deleted.
- Never log passwords, tokens or CNIC numbers.

### Services and orders

- `GET /services` is public and returns visible services. `POST`, `PATCH` and `DELETE /services` are for admins.
- `POST /service-orders` and `GET /service-orders/me` are for customers.
- `GET /service-orders`, `PATCH /service-orders/:id`, `/approve` and `/reject` are for admins. Approval makes the order active.

### AI Assistant

- `POST /ai/chat`, `GET /ai/conversations`, `GET /ai/conversations/:id`. Users see only their own conversations.
- The provider key stays on the server. The assistant receives only data the user's role may see.
- Requests are limited per user, and messages have a maximum length. If it cannot answer, it points to WhatsApp or an admin.

### Dashboards

- `GET /dashboard/admin`, `/hr`, `/instructor`, `/student` and `/customer`, each for its own role only.

## 10. Security requirements

- CORS allows only the frontend's address, with credentials enabled for the refresh cookie.
- Helmet is on. Login, register, password-request and AI routes are rate limited.
- All input is validated. Queries go through Sequelize or use parameters.
- Branches need a reviewed pull request before merging.
- The server refuses to start if a required setting, including `JWT_SECRET`, is missing.

## 11. Definition of done

1. It works for the right roles and is blocked for all others.
2. Input is validated, and errors use the format in section 3.
3. Changes write an activity log entry in the same transaction.
4. Schema changes have a migration.
5. Automated tests cover the main path, wrong roles and invalid input.
6. The code is reviewed, and this file is updated if behaviour changed.

### Build order

1. Users module, migrations and test setup (done)
2. Auth and password requests
3. Courses and classes
4. Enrollments and attendance
5. Recruitment and activity log API
6. Services and orders
7. AI Assistant
8. Dashboards
9. Testing, security review and deployment

## 12. Changes still needed in existing code

The Users module now follows this spec. These two items are part of the Auth work:

| # | Now | Change to |
|---|---|---|
| 1 | No rate limiting | Follow section 10 |
| 2 | Admins have no way to change their own password | Add `POST /auth/change-password` |

### Frontend differences to settle when connecting

| Frontend now | This spec |
|---|---|
| `name`, `guardian`, `cnic`, `linkedin` | `fullName`, `guardianPhone`, `cnicNumber`, `linkedinUrl` |
| `PUT` for edits | `PATCH` |
| `PATCH /users/:id` to change status | `PATCH /users/:id/status` |
| `/me`, including changing email | `/auth/me`, without email |
| `POST /me/password`, for every role | `POST /auth/change-password` for admins only. Other roles see a "Request new password" button that uses `POST /auth/password-request` |
| `/activity-log`, `/admin/services`, `/customer/services` | `/activity`, `/services` and `/service-orders`, `/service-orders/me` |
| Candidate `status` | Candidate `stage` |

## 13. Decisions and open questions

### Decided on 1 January 2027

| Question | Decision |
|---|---|
| Who can change passwords? | Only admins, for other users and for themselves |
| How does a customer become a student? | An admin changes the role on the existing account |
| Can a student be in more than one class? | Yes |
| How long are CNIC images kept after a user is deleted or deactivated? | 1 month for now. Review before launch |

### Still open

| # | Question | Needed before |
|---|---|---|
| 1 | Where will the backend and frontend be hosted? This affects cookies and file storage. | Auth on staging |
| 2 | Which AI provider, what monthly limit, and which data may it see? | AI Assistant |
