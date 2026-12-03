# Co-design sign-up

**Date:** 2026-10-19, updated 2026-12-03 · **Status:** open, with no dates (see the last section)

Peter, 2026-10-19. The co-design one-pager (November 2026) has a QR code to
floatcbt.com/codesign. That page becomes the whole sign-up: it carries the one-pager's content, a
teen signs up for one date from each week, and their parent is emailed for permission.

## What the one-pager says (the page matches it)

- Ages 13–17 · Virtual · Paid. Calling all students · November 2026.
- "Help design an app for teens. Get paid for your ideas." Two relaxed, virtual group chats.
- $60 for joining both sessions.
- What is Float? / What we'll chat about (three items).
- Pick one date from each week. 45–60 min · on video · open discussion.
  - Session one · your thoughts: Tue Nov 10, Wed Nov 11, Thu Nov 12.
  - Session two · your ideas: Tue Nov 17, Thu Nov 19, Fri Nov 20 (Wed Nov 18 moved to Fri Nov 20 on 2026-10-29, Peter).
  - (Moved one week later on 2026-10-28, Peter. First planned for Nov 3–5 and Nov 10–12.)
- Sign up by Friday, November 6 (was October 30; moved 2026-10-28). A parent or guardian's permission is needed. Questions?
  sally@floatcbt.com.

## Decided (Peter, 2026-10-19)

- Every session is at **12pm Eastern**.
- **Teen email is required**, so we can contact them. Parent name and email are required too.
- The permission text was a **placeholder** at first. Peter supplied the real form on 2026-10-21:
  see "Permission form" below.
- **No automatic reminders.** The team chases by hand.
- A sign-up **holds its two seats for 3 days**. If the parent has not given permission by then,
  the seats are free again.
- **Sally sends the meeting invites and the payment herself.** Float does not send video links or
  handle money.

## Seats per session

- **6 seats per session** (Peter, 2026-10-21). It was 8 as a placeholder. It is one value per date
  in the database, so it can change without code.

## What happens

1. The teen fills in the page: first name, last name, age (13–17), email, parent's name and
   email, one date from week 1 and one from week 2. Dates that are full cannot be picked.
2. Float saves the sign-up and emails:
   - the **parent** a permission request with a link;
   - the **teen**, saying they are signed up and their parent has been asked.
3. The parent opens the link: a page on floatcbt.com with the full permission form, the teen's
   first name and two dates filled in. The parent answers their part, and the teen's agreement is
   filled in below it (see "Permission form" below).
4. Float records every answer, the date and time, and which version of the form was shown. It
   emails the parent a copy of the form with all the answers, and emails the teen.
5. Sally sees every sign-up in the admin dashboard, grouped by date: teen, parent, status
   (waiting, confirmed, declined, or seats released after 3 days), and what was agreed.

Sign-ups close at the end of Friday, November 6, Eastern time. After that the form says so and the
server refuses new ones.

### Seats

A date's seats taken = confirmed sign-ups + sign-ups still inside their 3 days with no answer yet.
A declined sign-up frees its seats at once. A
permission that arrives after the 3 days is still recorded. If a chosen date has filled up in the
meantime, the admin list marks that sign-up as over the limit, and Sally sorts it out by hand.

## Data

Two new tables, kept apart from the waitlist and from patient records. These are not patients.

- `codesign_sessions`: week (1 or 2), starts_at (time zone aware), seats.
- `codesign_signups`: the teen's and parent's details, the two chosen sessions, a permission
  token, permission given at and the name typed, created at.

The six sessions are added by the migration. Additive only: two new tables, nothing dropped.

## Access

- Public, no login: list the dates with seats left; sign up; open and give permission with the
  link's token. The same anti-bot check as the waitlist (hidden field + time on page).
- The permission page shows only the teen's first name and the two dates. Not the teen's email,
  age or surname.
- The list of sign-ups is admin only.
- `/security-review` before merge: new public routes holding minors' contact details.

## Build

1. Backend: models, migration, routes, emails, tests.
2. floatcbt.com/codesign: new content and form; a permission page at /codesign/permission/.
3. Admin dashboard: a Co-design section.
4. Deploy: merge the backend (Railway runs the migration), then upload the website. floatcbt.com
   is a separate Netlify site uploaded by hand from `Float-website/`
   (docs/solutions/codesign-permission-form.md).

## Permission form (Peter, 2026-10-21)

Peter supplied the form on 2026-10-21 as a Word document. This is its text with his edits of the
same day:

- "[Your child does not need any experience with anxiety to take part.]" is a plain sentence.
- "[Float / the school / the organization hosting the session]" is "Float".
- The two session dates are the ones this teen chose, at 12pm Eastern.
- "Group size: 5 other teens" is "Up to 5 other teens, ages 13 to 17".

Everything else is word for word. The text the page shows is kept in one place,
`backend/app/services/codesign_form.py`. The page fetches it from the server, and the copy emailed
to the parent is built from the same text. Each answered form stores a version label for the
wording it was shown.

### How the paper form becomes a web page

- **The parent says yes or no** to each of the three permission lines. All three must be answered.
- **"By signing, I confirm..."** becomes a checkbox the parent must tick.
- **The signature is the parent's typed full name.** The date and time are recorded by the server.
- **"Phone and email"** is two fields. The email field is optional on the page: blank means the
  address the link was sent to. The page cannot show that address, because the link alone must not
  reveal the parent's email (see Access).
- **"Child's name"** shows the teen's first name. **"Child's age"** is not shown, for the same
  reason. The emailed copy has both, because it goes to the parent who typed them.
- **The teen agreement is on the same page, below.** Peter: "The teen signs with the parent, or the
  parent signs on behalf of the teen. They're under 18, so there needs to be parental consent." So
  the page says who filled it in: the teen with their parent, or the parent on the teen's behalf.
  The teen's typed full name is their signature.

### What the answers mean

- **Confirmed:** the parent said yes to taking part and the teen said yes to taking part. The seats
  are kept.
- **Declined:** either said no. The seats are freed at once. The teen will not take part.
- **Recording allowed** only when the parent and the teen both said yes to recording.
- **Quotes allowed** is the parent's answer to the quotes line.
- One answer per link. A second submission changes nothing; the first one stands. To change an
  answer, the parent emails Sally.

### The form text

> **Float Co-Design Session: Parent/Guardian Permission**
>
> **About this session**
>
> We are asking your permission for your child to take part in a Float co-design session. Please
> read this form and ask us any questions before you decide.
>
> Float is a company building an app to help children and teens work through anxiety together
> with their therapist and parents. The app is still in development and is not yet used with
> patients.
>
> In a co-design session, young people share their ideas and opinions to help us design the app.
> Your child does not need any experience with anxiety to take part.
>
> The session is run by the Float team.
>
> **What your child will do**
>
> Your child will take part in two online focus groups with other teens their age, led by the
> Float team. We will ask for their opinions on:
>
> - The apps they love, and why
> - What feels supportive to them in stressful situations, and what doesn't
> - Their own ideas for how Float should look and work
>
> **Date and time:** Session 1: *(the teen's week 1 date)* at 12pm Eastern. Session 2: *(the
> teen's week 2 date)* at 12pm Eastern.
> **Location:** Online. We will email you the link before each session.
> **Length:** 45-60 minutes per session
> **Group size:** Up to 5 other teens, ages 13 to 17
> **Adults present:** Float team members
>
> Your child can share as much or as little as they like.
>
> **Taking part is voluntary**
>
> You decide whether your child can take part. Your child also decides. If either of you says no,
> your child will not take part.
>
> - Your child can skip any question or activity.
> - Your child can take a break or stop at any time, for any reason.
> - You can withdraw your permission at any time.
> - Saying no or stopping will not affect your child's relationship with Float.
>
> If your child stops, we will delete their notes and recordings if you ask us to.
>
> **Possible discomforts**
>
> Some teens may feel shy sharing ideas in a group. Your child can skip any activity or take a
> break, and a staff member will check in if they seem uncomfortable.
>
> **Recording and privacy**
>
> We will take written notes and photos of the work the group creates, such as sketches and sticky
> notes. We will only audio or video record the session if you and your child agree below.
>
> - Only the Float team will see notes, photos and recordings.
> - We use first names only during the session. We remove names from notes and anything we write
>   up.
> - We do not sell or share this information with anyone outside Float.
>
> We will ask everyone in the group to keep what others say private. We cannot promise that every
> participant will do so.
>
> **How we use your child's ideas**
>
> We will use the ideas, feedback and sketches from the session to design and improve Float. By
> agreeing to this form, you agree that Float may use these ideas in its products without further
> payment or credit beyond the thank-you gift.
>
> We will not use your child's name, face or voice in any public material. If you agree below, we
> may use short quotes with no name attached in presentations about Float.
>
> **Thank-you gift and questions**
>
> Your child will receive $60 at the end of the second session. They will receive it even if they
> stop early.
>
> If you have questions before, during or after the session, contact Sally McCarthy at
> sally@floatcbt.com.
>
> We will give you a copy of this form to keep.
>
> **Parent or guardian permission**
>
> Child's name: *(the teen's first name)*
>
> Please check one box for each line. *(Yes / No)*
>
> - I give permission for my child to take part in the co-design session.
> - The session may be audio or video recorded.
> - Float may use short quotes from my child, with no name attached, in presentations about Float.
>
> ☐ I confirm that I am this child's parent or legal guardian, I am at least 18 years old, I have
> read this form, and I have had the chance to ask questions.
>
> Parent or guardian name *(typed; this is the signature)* · Relationship to child · Phone · Email
> · Best number to reach you during the session
>
> **Teen agreement**
>
> To be read with your teen and signed by them.
>
> *(Added, Peter 2026-10-21:)* The teen fills this in with their parent, or the parent fills it in
> on the teen's behalf.
>
> We are asking you to help us design an app for young people. You will do some activities with a
> small group and share your ideas and opinions.
>
> - Your parent said it is OK to ask you, but it is your choice.
> - You can skip any question, take a break, or stop at any time. No one will be upset.
> - We will only record the session if you and your parent agree.
> - We keep what you say within the Float team and do not use your name. If you tell us that you
>   or someone else might be seriously hurt, we will have to tell your parent.
> - You can ask questions at any time.
>
> *(Yes / No)*
>
> - I want to take part in the co-design session.
> - It is OK to record the session.
>
> Your name *(typed; this is the signature)* · Completed by: the teen, with their parent / the
> parent, on the teen's behalf


## Changes to the form (Peter, 2026-10-29)

- **No quotes.** The sentence "If you agree below, we may use short quotes with no name attached in
  presentations about Float." and the yes/no line "Float may use short quotes from my child, with no
  name attached, in presentations about Float." are removed. Sally's list no longer has a Quotes column.
- **No teen agreement.** It made the form too long. In its place, one box in the parent's part: "My
  child wants to participate in this initiative." Confirmed = the parent's yes to taking part and the
  box ticked. Unticked means the teen does not take part, and the seats are freed. Recording follows
  the parent's answer alone. "Completed by" is gone from the list.
- The quotes and teen-agreement columns stay in the database, empty from now on, for any form sent
  before.

The form text above under "Permission form (Peter, 2026-10-21)" is the original; the live wording is
in `backend/app/services/codesign_form.py`.

## Telling the team (Peter, 2026-10-29)

When a teen signs up, and when a parent sends the permission form (yes or no, first answer only),
Float emails a summary of every sign-up so far to the addresses in the `CODESIGN_NOTIFY_EMAILS`
setting. Peter sets it on Railway. Empty means nothing is sent.

- **Subject:** "New co-design sign-up: Maya R.", "Co-design: Maya R. confirmed" or "Co-design:
  Maya R. won't take part".
- **First line:** what happened, the teen as first name and last initial, and their two dates.
- **Then** "All sign-ups so far: N", and each session in date order: "X of 6 seats taken" (the same
  count as the list), and each teen on it with their status: waiting for permission, confirmed,
  declined, or seats released.
- **Then** a link to the full list in the app.
- **Never in it:** surnames beyond the initial, ages, emails, phone numbers, parent names, or any
  answer other than the status. The email goes to an ordinary inbox, so those stay behind the
  sign-in.
- It is sent after the sign-up or the answer is saved. If it fails, that is logged and nothing
  else changes.

## College students (Peter, 2026-11-02)

Peter: "I want to create two different sign up pages for high schoolers and college students. The
permissioning is different since college kids are over 18."

### What the college poster says (the page matches it)

- Calling all college students · November 2026. Ages 18–20 · Virtual · Paid.
- "Help design a mental health app. Get paid for your ideas." "Join a relaxed, virtual group meeting
  and tell us what you really think about how apps should look, feel and work."
- $60 for joining the session.
- "Build real experience. Get hands-on experience co-designing an app: great for resumes and job
  interviews, and real-world experience for a career in tech."
- What is Float? ("…we want teenagers and young adults to help shape it") and What we'll chat about
  (the same three items as the high school poster).
- Pick one date · 60–90 min · on video · open discussion. One session: "Your thoughts and ideas, all
  in one relaxed meeting". Tue Nov 10, Wed Nov 11, Thu Nov 12.
- Sign up by Sunday, November 8. The QR code is floatcbt.com/codesign, the same address as the high
  school poster. "You'll be asked to agree to our terms and conditions when you sign up." Questions?
  sally@floatcbt.com.

### Decided (Peter, 2026-11-02)

- **Two pages.** floatcbt.com/codesign becomes a short "Which are you?" page, because both posters
  point there. High school is at /codesign/high-school/ (the old page, moved, unchanged). College is
  at /codesign/college/.
- **No parent for college.** The student reads Peter's agreement text and ticks two boxes: "I agree
  to the session being recorded as described above." and "I have read this information and agree to
  take part." Both are required to sign up. Signing up confirms them at once: no permission link,
  no 3-day hold.
- **Age 18 to 20.** Someone who enters under 18 is told the college sessions are for ages 18 to 20,
  with a link to the high school page.
- **Separate sessions, separate seats.** College is one session, Tue Nov 10, Wed Nov 11 or Thu Nov
  12, 12pm Eastern, 6 seats each. The same times as high school week 1: "we will do one or the
  other". An adult and a 13-to-17-year-old are never on the same session record.
- **College sign-ups close at the end of Sunday, November 8**, Eastern. High school stays Friday,
  November 6.
- The agreement text lives on the server (`backend/app/services/codesign_agreement.py`), like the
  permission form. Each college sign-up stores both answers, when, and which version of the wording.

### Emails

- The student: their date at 12pm Eastern, that Sally will send the video invite, and a copy of what
  they agreed to.
- Sally's summary (`CODESIGN_NOTIFY_EMAILS`) covers both groups under "High school" and "College".
  The subject says which group. Still first name and last initial only, no contact details.
- No parent email for college.

### Data

- `codesign_sessions.audience` and `codesign_signups.audience`: `high_school` or `college`. Existing
  rows are high school.
- A college sign-up uses the student columns (`teen_*`) and `session1_id`. Its parent, second session
  and permission link are empty, so those columns become nullable. A database check keeps them
  required for high school.
- New columns for college: `agrees_to_recording`, `agrees_to_take_part`, `agreed_at`,
  `agreement_version`.
- The database refuses a sign-up on a session of the other group.
- The old page's calls (`GET /codesign/sessions`, `POST /codesign/signups`) stay high school only, so
  the live page keeps working until the new website is uploaded. College uses
  `/codesign/college/sessions` and `/codesign/college/signups`.

## Open, with no dates (Peter, 2026-12-03)

Peter: "we need to update the codesign page to make it available again for signup. We should remove
the sign up deadline and change so that people can just sign up for a session (without mentioning
dates)."

- **No deadline.** Both sign-ups are open with no closing date. The server checks no date either.
- **No dates to pick, anywhere.** The pages, the emails and the confirmation say nothing about dates,
  deadlines or times. They say Sally will email to arrange the sessions.
- **Still two groups.** High school is still two sessions with a parent's permission. College is
  still one session, agreed to by the student. Only the date choice is gone.
- **No seats for a new sign-up.** It has no session, so it takes no seat and is never "released".
  It waits for the parent's answer with no time limit.
- **The permission form.** For a sign-up with no dates, the "Date and time" line reads "We will email
  you to arrange the dates and times." That is the only change to Peter's wording. It changes the
  form's version, so a page left open since before must be reloaded.
- **November sign-ups are kept as they were**, with their dates, seats and statuses. Sally's list
  shows the new sign-ups first under "No dates yet", then the November dates.
- **Routes.** `GET /codesign/sessions` and `GET /codesign/college/sessions` are gone. The college page
  gets its agreement from `GET /codesign/college/agreement`. The old pages read the missing route as
  "sign-ups have closed", which is what they show today, until the new pages are uploaded.
- **Data.** `codesign_signups.session1_id` becomes nullable. A database check allows a high school
  sign-up with both dates or none, never one. Nothing is dropped.
