# Canvas integration (LTI 1.3: automatic accounts, enrollment and grade sync): design (for approval)

Status: **decisions final (2026-12-01); not implemented.** Implementation
starts after go-live (§2).

## 1. Goal

Students do everything from Canvas:

- opening a Mastery Lab assignment from Canvas **creates or finds their
  account and signs them in**, with no Mastery Lab password;
- it **enrolls them in the class** automatically;
- their mastery **flows into the Canvas gradebook**.

Teachers create the Canvas assignment from inside Canvas by picking the
Mastery Lab assignment.

### Decisions this design implements (2026-12-01)

| Topic | Decision |
|---|---|
| Mechanism | LTI 1.3 Advantage: launches, deep linking, and Assignment and Grade Services (AGS); installed by the Canvas admin |
| Student accounts | **Automatic.** A verified Canvas launch creates or finds the account and signs the student in. Canvas shares name and email. |
| Privileged key | The Supabase **service-role key** is used **only** in the server-side launch handler, **only** for Supabase Auth admin calls (§6) |
| Enrollment | **Automatic.** A student launching from a Canvas course linked to a Mastery Lab class is enrolled in it. |
| Teachers | **Automatic.** A verified launch with Canvas's *Teacher* role (LTI `Instructor`) grants the Mastery Lab teacher role. TAs and designers don't count. |
| Existing accounts | An existing account with the Canvas email is connected automatically |
| Launch target | **Always a new tab** (keeps full screen reliable; no Chromebooks at the school) |
| Graded Live mode | Sends the best mastery so far before the deadline |
| Canvas instances | One school's Canvas (configuration in environment variables) |
| Hosting | Vercel + the hosted Supabase project |
| When scores sync | After every practice session ends; also on finalization and grade adjustments |
| What syncs | Per assignment: *Live mastery* or *Final grade only* (graded only) |

## 2. Prerequisite: go live first

Canvas must reach Mastery Lab at a public HTTPS address:

1. Deploy to Vercel (environment variables in §9).
2. Push all migrations to the hosted Supabase project, and do the checks in
   `docs/database-design.md` §16.2.
3. Create the admin account.

## 3. How a launch works

```
Canvas ──(1) OIDC login initiation──▶ /lti/login       (state + nonce cookie)
Canvas ◀──(2) redirect to Canvas authorize_redirect──
Canvas ──(3) POST id_token (signed JWT)──▶ /lti/launch (verify)
          │   (4) find or create the Supabase Auth user  [service-role, Auth admin only]
          │   (5) create a session for that user; set the session cookies
          │   (6) as that user: link the Canvas identity, sync the name, enroll (ticket-verified RPCs)
          └──▶ redirect to the assignment (students) or the picker (deep linking)
Mastery Lab ──(7) client-credentials JWT──▶ Canvas token endpoint
Mastery Lab ──(8) POST score──▶ {lineitem}/scores
```

### 3.1 Verifying the launch

`/lti/launch` verifies the `id_token`:
- the signature, against Canvas's JWKS (fetched and cached);
- `iss`, `aud` (client id), `exp` and `iat`;
- the `nonce` and `state` against the single-use cookie set by `/lti/login`
  (`SameSite=None; Secure; HttpOnly`, 10 minutes);
- the deployment id;
- the LTI version and message type.

Nothing happens before all of these pass.

### 3.2 Finding or creating the account (`lib/supabase/admin.ts`, server-only)

From the verified claims, the handler uses `sub`, `email`, `name` and the
roles. The steps:

1. **Already connected:** look up the account whose Auth `app_metadata`
   records this `(iss, sub)`. Only the service role can set `app_metadata`,
   so it can't be forged by users. The mapping is also stored in
   `canvas_user_links` for the app's own use.
2. **Not connected, but an account with the same email exists** (e.g. a
   teacher who signed up earlier): connect it. Canvas vouches for the email.
3. **Otherwise:** create an Auth user with the Canvas email, marked confirmed
   (Canvas vouches for it), no password, and `app_metadata.canvas = {iss,
   sub}`. The existing sign-up trigger makes the profile and the `student`
   role as for every new account.
4. **Session:** generate a one-time sign-in token for that user with the Auth
   admin API and exchange it server-side for a normal Supabase session, which
   is set as the usual cookies. From here on the request is just a signed-in
   user.

Accounts created this way have no password and are entered through Canvas.
Visiting the site directly shows "Open Mastery Lab from your Canvas course."

### 3.3 Linking, names and enrollment, as the signed-in user

Database writes still go through RPCs as the user, never the service role.
The database must trust facts only the server verified (Canvas identity, the
course). So the server signs a short-lived **launch ticket** (HS256, 5
minutes, single-use `jti`) with `LTI_TICKET_SECRET`. The same secret is held
in **Supabase Vault**, and the RPCs verify it with `pgcrypto`.

- `link_canvas_user(ticket)`: records `(iss, sub) ↔ profile`.
- `sync_canvas_name(ticket)`: sets the display name from Canvas, unless the
  user has since changed it themselves in Mastery Lab.
- `enroll_from_canvas(ticket)`: if the ticket's Canvas course is linked to a
  Mastery Lab class (§4), enrolls the student. It writes the same enrollment
  row and `joined` event as `join_class`, without a code or the code rate
  limit. A student the teacher removed **stays removed** (the teacher's
  decision wins, as with join codes).

### 3.4 Launches open in a new tab

The tool is configured to open in a **new tab** for every placement. Session
cookies are then ordinary first-party cookies on every browser (including
Safari and iPad), and full-screen practice works exactly as it does today.

## 4. Teacher flow (deep linking)

Teachers sign in through Canvas too, with the same automatic account. A launch
whose verified roles include Canvas's **Teacher** role (LTI
`…/membership#Instructor`) grants the Mastery Lab teacher role, through
`grant_teacher_from_canvas(ticket)`.

- **Roles are permanent** (as today): the role stays even if they're later
  removed from that Canvas course.
- **Admin invitations still work** for anyone not using Canvas.
- **Database change:** `user_roles` currently requires an `invitation_id` for
  teacher rows. The migration relaxes that to "an invitation **or** a Canvas
  grant". The Canvas grant records the issuer, Canvas user and course it came
  from (`canvas_teacher_grants`), so every teacher role still has a traceable
  source.
- **Checked with the Canvas admin (2026-12-01):** students can't create their
  own Canvas courses, so a Canvas Teacher role is a reliable signal.

1. In Canvas, a new assignment with submission type **External Tool**, then
   **Find**, then **Mastery Lab**. Canvas sends an `LtiDeepLinkingRequest`.
2. **Once per Canvas course:** choose which Mastery Lab class it is, or create
   one named after the course. This writes `canvas_course_links`, which is
   what makes automatic enrollment possible.
3. Pick one of that class's assignments and the **sync mode** (§5).
4. Mastery Lab returns a signed `LtiDeepLinkingResponse` (RS256, the tool's
   key) with one `ltiResourceLink`: title, `lineItem` with `scoreMaximum:
   100`, and `resourceId` = the assignment id. Canvas creates the gradebook
   column.
5. The first launch of the link records the resource link id → AGS line item
   URL → assignment mapping.

The Canvas due date is managed in Canvas. Mastery Lab's own deadline governs
grading. The teacher screen shows both.

## 5. What is sent, and when

**Score** = a percentage with `scoreMaximum: 100`. The Canvas column is worth
100 points.

| Assignment | Mode | After each session ends | After finalization or an adjustment |
|---|---|---|---|
| Practice | Live (only option) | Current mastery % | — |
| Graded | **Live mastery** | Best mastery before the deadline so far (the grade they're on track for; it never goes down) | Final grade (the adjusted grade if any) |
| Graded | **Final grade only** | Nothing | Final grade (the adjusted grade if any) |

**Request:** `POST {lineitem}/scores` with:
- `userId`: the LTI `sub`;
- `scoreGiven`, `scoreMaximum: 100`;
- `activityProgress`: `InProgress`, or `Completed` once finalized;
- `gradingProgress: FullyGraded`;
- an increasing `timestamp`;
- Canvas's "not a new submission" extension.

The token comes from the client-credentials grant (a JWT signed with the
tool's private key, AGS score scope) and is cached until it expires.

**Triggers:**
- **Session end:** `complete_attempt`, or an idle close noticed on return. It
  runs in the student's own request. A failure never blocks the session.
- **Finalize, adjust, or remove an adjustment:** the teacher's request.
- **Failures** show in the teacher's gradebook with **Resend to Canvas**.

Every enrolled student has launched from Canvas at least once (that's how they
got in), so every student can be synced.

## 6. The service-role key: scope and safeguards

- It's stored only as a **server-side** Vercel environment variable
  (`SUPABASE_SERVICE_ROLE_KEY`), never `NEXT_PUBLIC_`, and never in git or
  logs.
- It's used by **one module**, `lib/supabase/admin.ts`. That module imports
  `server-only`, so the build fails if any browser code imports it.
- That module is used only by the `/lti/launch` route handler, after the
  launch is verified.
- It's used only for **Supabase Auth admin** operations: look up a user, create
  a user, generate a sign-in token.
- **It can't reach Mastery Lab data.** The grants migration revokes every
  table, view, sequence and function privilege from `service_role`, and the
  catalog test enforces that. Even a leaked key couldn't read or change
  classes, questions, responses or grades through the API. It could only
  manage sign-in accounts. That's still serious, so it's treated like a
  password.
- A new catalog test re-checks that `service_role` has no privileges on
  anything created by the Canvas migration.

**What doesn't change:** RLS, the RPC-only writes and every audit trail.

## 7. Database (one new migration)

| Table | Purpose | RLS (SELECT) |
|---|---|---|
| `canvas_user_links` | profile ↔ (issuer, `sub`), unique both ways; whether the name came from Canvas | own; teachers: their classes' students |
| `canvas_course_links` | Mastery Lab class ↔ Canvas context id (one each way) | the class's teacher |
| `canvas_assignment_links` | assignment ↔ resource link id, line item URL, sync mode | the teacher; enrolled students |
| `canvas_score_syncs` | append-only log: assignment, student, score, trigger, status, HTTP status, short error, time | the teacher; own rows |
| `canvas_teacher_grants` | the source of each Canvas-granted teacher role: issuer, Canvas user, course, time | own; admins |
| `private.lti_ticket_uses` | used ticket `jti`s (replay protection) | none |

**RPCs** (`SECURITY DEFINER`, `authenticated` only; "ticket" = verified with
the Vault secret):

| RPC | Caller | Notes |
|---|---|---|
| `link_canvas_user(ticket)` | the launching user | Refuses if the Canvas user is linked to another profile |
| `grant_teacher_from_canvas(ticket)` | the launching user | Ticket must carry the Instructor role and a course; records `canvas_teacher_grants` |
| `sync_canvas_name(ticket)` | the launching user | Skips if the user renamed themselves |
| `enroll_from_canvas(ticket)` | student | Course must be linked; removed students stay removed |
| `link_canvas_course(ticket, class_id)` | teacher (owner) | Also creating a class from the course name |
| `link_canvas_assignment(ticket, assignment_id, sync_mode)` | teacher (owner) | Deep linking |
| `record_canvas_line_item(ticket)` | any launcher | Fills in the line item URL |
| `set_canvas_sync_mode(assignment_id, mode)` | teacher (owner) | |
| `canvas_scores_to_send(assignment_id, student_id)` | the student (self) or the teacher | Computes values under §5 |
| `record_score_sync(...)` | the student (own row) or the teacher (their class) | Log |

Mastery, grading and the integrity features are unchanged.

## 8. Testing

- **An LTI platform simulator** in the test suite acts as "Canvas". It has its
  own keys and JWKS, and issues login initiations, launches (student and
  teacher), deep linking requests, and a token and score endpoint. Tests
  cover:
  - every verification failure (signature, issuer, audience, nonce, state,
    deployment, expiry, replay);
  - ticket forgery and replay;
  - account creation, finding and connection;
  - name sync;
  - automatic enrollment (including removed students staying removed);
  - the deep linking response;
  - score values for each mode and trigger;
  - retries and the sync log;
  - **`service_role` having no data privileges**.
- **Browser (local):** the full student and teacher flows against the
  simulator, in a new tab.
- **Real Canvas** (after go-live): a sandbox course with the admin-installed
  developer key.

## 9. Configuration

Vercel environment variables (server-only unless noted):
- `SUPABASE_SERVICE_ROLE_KEY`;
- `LTI_ISSUER` (`https://canvas.instructure.com`);
- `LTI_CLIENT_ID`, `LTI_DEPLOYMENT_ID`;
- `LTI_AUTH_URL` (`https://sso.canvaslms.com/api/lti/authorize_redirect`);
- `LTI_TOKEN_URL` (`https://sso.canvaslms.com/login/oauth2/token`);
- `LTI_JWKS_URL` (`https://sso.canvaslms.com/api/lti/security/jwks`);
- `LTI_PRIVATE_KEY`, `LTI_KEY_ID`;
- `LTI_TICKET_SECRET` (also stored in Supabase Vault).

All values must be confirmed against the school's Canvas during setup.

**For the Canvas admin:** a JSON configuration URL (`/lti/config.json`) and a
one-page guide:
- create an LTI developer key from the URL;
- **privacy level "Public"**, so Canvas sends name and email;
- placements: assignment selection (deep linking);
- scopes: AGS line item and score;
- enable the key;
- install the app by client id.

**New dependencies:** `jose` (JWTs and JWKS) and `server-only`.

## 10. Decisions log

1. Launch target: **always a new tab**.
2. Teachers: **Canvas Teacher role ⇒ Mastery Lab teacher**, automatically.
3. Existing accounts with the same email: **connected automatically**.
4. Graded Live mode: **best mastery so far before the deadline**.

## 11. Out of scope (later)

- Pre-creating accounts for the whole roster before students launch (Names and
  Role Provisioning Service), and removing students who leave the Canvas
  course.
- Several schools' Canvas instances.
- Canvas reminder assignments for review and decay (tabled idea).
- Syncing Canvas due dates into Mastery Lab.
