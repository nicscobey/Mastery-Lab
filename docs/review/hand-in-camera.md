# hand-in-camera: hand-in from a computer, webcam and phone

Queue H2, from `docs/hand-in-grader-calendar-design.md` (Part 1, "Ways to
add pages"). Branch `hand-in-camera`, **from `photo-hand-in` (H1)**, which
isn't live yet: H2 needs its tables and pages, so the two go live together,
H1 first.

Nothing here changes how existing items, attempts, scores or grades are
read. No stored data is changed.

## What's built

On a student's hand-in page, on a computer (a mouse or trackpad), two new
buttons sit under "Choose files":

- **Use this computer's camera**
  - Opens a live preview with a page outline and a sharpness meter (the same
    check as photos, at the hand-in's photo check level). A status line
    says what to do, for example "Too blurry. Hold the page still and
    closer to the light." or "Too dark. Turn toward the light or move
    somewhere brighter."
  - **Take picture** is on only when the picture is sharp enough.
  - **Take it by itself when it's steady** (on by default): it takes a
    picture after 1 second of sharp, then waits 3 seconds before the next.
  - Each picture becomes a draft page labelled "from this camera". It's
    checked and saved like any photo.
  - The camera stops when the panel is closed, when the page is hidden (a
    tab switch), and when the page is left.
  - If the camera isn't allowed or isn't there, a plain message says how to
    allow it, or to choose files or use a phone instead. "Try the camera
    again" retries.
- **Use your phone**
  - Shows a QR code and a short code (like "KX4 29P"), with "Or on your
    phone go to <site>/h and type" the code, and "It works for 15 minutes,
    and stops once you hand in. No sign-in on the phone."
  - The phone opens the link (or types the code at `/h`), with **no
    sign-in**. It sees "Taking photos for Avery", the hand-in's title, how
    many pages there are and how long the code works, then **Take photo**
    and **Choose photos**.
  - The phone shrinks and checks each photo itself. Blurry or dark ones are
    refused there ("Too blurry to read. Take it again."), with the tip.
  - Good photos appear on the computer within a few seconds, labelled
    "from phone", and are saved to the draft. The panel counts them.
  - Opening the panel makes a new code and stops any earlier one. Closing
    it stops the code. Handing in stops it too, and the phone then says the
    code has stopped.
  - Photos that arrive while the computer's page is closed are added the
    next time the student opens the hand-in.
- Every draft page now says where it came from: "from phone", "from this
  camera" or "chosen file".
- On a phone, the two buttons don't show: "Take photo" already uses the
  phone's camera.

## Migration

`20270115120000_mastery_lab_hand_in_phone.sql` (applied to the local
database only; adds only, can be undone by dropping what it makes):

- Tables, all with row security:
  - `hand_in_phone_codes`: one row per code. Stores only **hashes** of the
    long link token and of the short code, the student, the hand-in period,
    when it ends (15 minutes) and when it was stopped. A student can read
    their own rows.
  - `hand_in_phone_pages`: photos sent by a phone, waiting for the
    student's computer to save them (photo, thumbnail, size and sharpness).
    A student can read their own rows.
  - `hand_in_code_guesses`: wrong short-code guesses, for the limit. No one
    can read it (no policy); the catalog test lists it as an exception, like
    `enrollment_code_attempts`.
- Student functions (signed in): start a code, stop it, pick up waiting
  phone pages (at most 4 at a time), drop one once saved, and the code's
  state.
- Phone functions (no sign-in needed, so granted to `anon`):
  - turn a short code into a link token;
  - read what the phone may show: first name, title, photo check, page
    count, end time;
  - add a page: JPEG only (checked by its first bytes), 4 MB at most,
    20 pages at most counting the draft.
- A code works only while: not stopped, not past 15 minutes, nothing
  handed in since it was made, and the hand-in is still open to that
  student (assigned, not archived, before its last time, student still in
  the period). Otherwise the phone functions refuse it.
- Every function is security definer with an empty search path; the
  student ones check the caller is that student; grants are revoked from
  everyone and given only where needed.

**The database can go live before the code.** Nothing reads the new tables
until H2's pages do. Order: GS3 → C1 → H1 → H2.

Spot check after pushing (expect `3`, `8`, `0`):

```sql
select count(*) from pg_tables where schemaname = 'public' and (tablename like 'hand_in_phone%' or tablename = 'hand_in_code_guesses');
select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname in ('start_hand_in_phone','stop_hand_in_phone','claim_hand_in_phone_pages','drop_hand_in_phone_page','hand_in_phone_state','redeem_hand_in_phone_code','hand_in_phone_info','add_hand_in_phone_page');
select count(*) from public.hand_in_phone_codes;
```

## Decisions

1. **How the phone's photos get to the draft, without a new key or a new
   sign-in kind.** The phone sends each photo to the database through a
   function that accepts only that code's draft. The student's computer
   picks it up (every 2.5 seconds while the panel is open, and once when
   the page opens), uploads it to the private bucket as the student, and
   adds it to the draft. The other ways (anonymous sign-ins, or a server
   key that can write any student's files) would both change permissions
   beyond the design, so I didn't use them. The cost: the computer has to
   be open for the photos to land; if it isn't, they land the next time
   the student opens the hand-in.
2. **Polling, not Realtime.** A short poll (2.5 s) is simpler and works
   without Realtime set up for these tables. It stops while the page is
   hidden.
3. **The short code:** 6 characters from letters and digits that can't be
   confused (no 0/O, 1/I/L), shown as "KX4 29P"; typed in any case, with
   or without the space.
4. **The guess limit is for everyone together:** 100 wrong guesses in 10
   minutes, then "Too many tries. Wait a few minutes, or scan the QR code
   on your computer instead." There are about 900 million codes, so guessing is hopeless.
   The phone has no sign-in to limit by, and IP addresses aren't visible to
   the database. The downside: someone typing codes on purpose could block
   *typing* codes for 10 minutes. The QR code still works.
5. **One code per student and hand-in at a time:** opening the panel again
   makes a new code and stops the old one.
6. **The phone checks photos too,** with the same check and level as the
   computer. A refused photo is never sent.
7. **A photo that arrives just as the student hands in** stays waiting and
   is added to the next draft ("Hand in again") when they open it. It's
   never lost and never added to work already handed in.
8. **A photo that was picked up but not saved** (the computer closed
   mid-upload) can be picked up again after 2 minutes.
9. **The buttons show only with a mouse or trackpad** (CSS `pointer:
   fine`). On phones and tablets, "Take photo" is the camera already.
10. **Webcam pictures are full camera size** (up to 1920 × 1440), then
    shrunk like any photo (2000 px, JPEG).
11. **Taking pictures by itself is on by default,** because holding a page
    up to a laptop leaves no hand free to click.

## Checks

Node 26. All run after the last change (H1 merged in).

- Typecheck, lint and build: clean.
- Unit tests: 534 passed, 0 failed (2 new: the photo bytes and the short
  code's spelling).
- Database suite: 438 passed, 0 failed. New: `hand-in-phone.test.mjs` (4
  tests: one draft only and only the first name and title; expired,
  stopped, replaced and used codes, and a closed or archived hand-in or a
  removed student, refused; the code typed any way and the guess limit; at
  most 20 pages). The catalog test counts the new tables and functions.
  `student-home.test.mjs`'s list of what a signed-out visitor may call now
  has the three phone functions; the first full run failed on that list
  until I added them.
- Spec 53 (`53-hand-in-camera.both.spec.ts`), Chromium and WebKit: 13
  passed. Its first run failed one check of mine that looked for "@" in the
  phone page's text and found it in the framework's scripts; it now checks
  the whole page for the student's email and last name instead.
- Full browser suite (`npm run test:e2e`): every lane passed (a 134, b 56,
  c 129, labs 36) except lab speed spec 41 in the quiet lane: titration
  and density in Chromium missed 30 frames a second. **Rerun once** on a
  quieter computer: 7 passed. Spec 41 is load-sensitive (it failed the same
  way on C1's run); rerun it on a quiet computer before deploying.

## Hand test

Use a student account with an open hand-in.

1. **On a laptop, Chrome:** open the hand-in and click **Use this
   computer's camera**. Allow the camera. Hold a page of handwriting up to
   it. **See:** the meter fills green and the status says it's sharp; a
   picture is taken after about a second, and a page "from this camera"
   appears. Is the outline helpful? Is the status line clear?
2. Move the page around, or tilt the screen away from the light. **See:**
   the meter drops, Take picture turns off, and the status says what to do.
   Does the meter agree with what you can read?
3. Switch to another tab and back. **See:** the camera light goes off while
   you're away; the panel says the camera stopped and offers to try again.
4. **Same in Safari on a Mac.** In the browser's settings, block the
   camera for the site and try again. **See:** a plain message that says
   how to allow it, or to choose files or use a phone.
5. **Use your phone, from the laptop:** click **Use your phone**. **See:**
   a QR code and a short code. Scan the QR code with an **iPhone**. **See:**
   no sign-in; "Taking photos for <first name>" and the title; nothing else
   about the student.
6. On the iPhone, take a good photo and a shaky one. **See:** the shaky one
   is refused on the phone with the tip; the good one shows up on the
   laptop within a few seconds, "from phone".
7. **On an Android phone,** go to the site's `/h` and type the short code
   (try lower case, no space). Take a photo. **See:** it shows up on the
   laptop.
8. On the laptop, hand in. On the phone, try to take another photo or
   reload. **See:** "This code has stopped working" and to make a new one on
   the computer.
