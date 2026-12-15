# Prompts I used

These are the main prompts I gave Claude Code while building Ledger, in the order I sent them,
copied from the saved session transcripts. I fixed the spelling so they're readable; the
wording is what I sent. Times are IST.

I ran two Claude Code sessions side by side, one for `ledger-be` (the API) and one for
`ledger-fe` (the React app). From the dashboard work on day 2, the frontend session also made
some backend changes.

I left out around 40 "is it done" / "continue" style messages and a lot of small UI tweaks
(spacing, colours, wording). I mention those briefly where they happened. Anything with
secrets in it isn't shown.

## Day 1 (14 Dec): setup and auth

I started the API small on purpose and added one piece at a time.

- **12:48, API:** `create a simple api server express ts`, then `also follow strict folder
structure`. I wanted the layered folders (routes, controllers, services, models) from the
  first file, not bolted on later.
- **12:53, API:** `i mean just simple endpoint ping or something`. It started generating far
  more than I asked for, so I cut it back to a ping endpoint.
- **13:19, API:** `install mongodb and connect to db on server start`.
- **13:20, API:** `add proper logger like whichever request comes log that`, then `implement
swagger for api docs`. Request logs for debugging, and Swagger because the brief accepts it
  as the API link.
- **13:38, API:** a long auth spec I wrote myself (about 9,900 characters). It set the role
  ("Senior Backend Engineer"), gave the assignment context, and covered the models, JWT access
  tokens with rotating refresh tokens, permissions stored in the database per branch, CSRF,
  the seed script and 16 test cases. Every permission check depends on auth, so I didn't want
  the AI guessing any of it.
- **13:49, web app:** gave it the assignment PDF with `just understand the task dont implement
anything`, so the frontend session knew the whole brief before writing any UI.
- **14:01, API:** `after all changes i will test manually you dont need to test save it in
rules`. I wanted the phases to go faster. For the backend this was a mistake, and I explain
  why in [AI-REVIEW.md](AI-REVIEW.md).
- **14:05, API:** the assignment PDF again, with `just understand my task and understand well
create a md file only dont do anything ... also verify current auth module which matches
the task if not modify`. Checking the auth code against the brief found two real security
  problems (AI-REVIEW #1 and #2).
- **14:15, web app:** `for front end implement the auth system use antd form two col layout
should be responsive use scss dont use &__ that kind of selector use class name like
auth-form auth-form-header like for apis add axios create apiclient service and all for
apis refer the backend ledger-be and http://localhost:4000/api-docs/`. This set my CSS
  conventions, and made it build against the real Swagger spec instead of made-up endpoints.
- **14:25, web app:** `install react toastify and after all api error success toast the
message`. One place for user feedback. Later it showed read messages as success toasts,
  which I had to fix (AI-REVIEW #5).
- **14:30, web app:** `for api calls add hooks` and `use antd typography for texts antd button
like only for structure use div`. API calls go through TanStack Query hooks; antd for text
  and buttons, plain divs for layout.
- **14:52, web app:** `make the home layout like header as current sidebar with menu items
based on my task ...`. The app shell, with the brief's modules as the menu.

At **15:36** I wrote [PLAN.md](PLAN.md), phases 1 to 14. After that I sent two more prompts
about the profile page:

- **15:38, web app:** `make the profile page looks good ... also on rules dont use antd card
and all use divs instead`. This added a rule the AI keeps for the rest of the project.
- **15:41, web app:** `still not looking good capture an ss and do the needful things and
enhancements`. I had it take screenshots of its own UI and fix what it saw, rather than
  guess.

## Day 1, evening: building the plan phase by phase

From here every phase followed the plan. I ran each phase in the API first, then the same
phase in the web app against the finished endpoints.

- **16:14, API:** `@docs/TASK.md @docs/plan.md start phase 3`. The brief and my plan as
  context, then one phase at a time.
- **16:19, web app:** `start phase 3`. Company and branch screens, and the branch switcher.
- **16:35, web app:** `Header is not looking good make branch switcher on sidenav bottom
above collapse`, and later `... make it on top of the sidebar with good ui and ux`. My call:
  the switcher lives at the top of the sidebar, not in the header.
- **17:07, API:** `start phase 4`. Roles, permissions, users, and a role per branch.
- **17:12, web app:** `start phase 4 backend changes are done`. Users page, the permission
  tick grid, menus built from permissions.
- **17:40, API:** `start phase 5`. Masters: accounts, parties, items, taxes. Money stored as
  integer fils.
- **17:50, web app:** `start phase 5 backend changes are already done`.
- **18:04, API:** `start phase 6`. Financial years and the lock date.
- **18:22, API:** `start phase 7`. Voucher numbering, one counter per branch, type and year,
  taken inside the transaction.
- **18:36, API:** `start phase 8`. Creating vouchers, the money maths and posting rules.
- **18:52, web app:** `start phase 8 backend changes are done`. Voucher forms for all 7
  types. From here the frontend money maths was written test-first.
- **19:04, API:** `start phase 9`. Account and party statements.
- **00:44, web app:** `make the all voucher sale invoice page instead of form make it as a
drawer from antd`. The voucher form opens in a drawer so the list stays in view.
- **01:02, API:** `start phase 10`. The voucher console: edit, cancel, delete, copy, bulk
  post, receipt allocations.
- **01:17, API:** `start phase 11`. Audit trail with before / after, and the History tab.
- **01:43, API:** `start phase 12`. Reports: trial balance, P&L, balance sheet, day book,
  ageing, VAT, CSV export.
- **02:14, API:** `start phase 14`. The L3 extras: multi-currency parties, maker-checker,
  voucher PDF.
- **02:32, web app:** `start phase 14 backend changes are done`.

Somewhere around 25 small UI prompts went in between these, about sidebar behaviour, switcher
spacing, drawer scrolling, and things like `on error scroll to first error smoothly on all
forms`.

## Day 2 (15 Dec): testing, deploying, polish

- **12:02, web app:** `run full end to end test`. It went back over every phase's browser
  checks on the finished app and found two real bugs, one of them AI-REVIEW #7.
- **14:14, web app:** `https://ledger-fe-delta.vercel.app/login this is the deployed one,
sanity test it`. Testing the live site, not only local, turned up the deep-link 404, CORS
  and cookie problems.
- **14:27, web app:** `what i need to add it on render env`. The cross-site cookie settings
  for the API on Render.
- **14:36, API:** a pasted build log with `... manual deploy on render is failing`. It was
  `TS2688`: Render skipped devDependencies. Fixed with `.npmrc`.
- **14:51, web app:** `now start phase of UI improvements and cleaner version of UI with good
dashboards and graphs like genuine good looking SaaS style`. The dashboard and charts; I had
  its backend helpers written test-first.
- **15:42, both repos:** a refactor prompt I wrote (about 3,700 characters). It told the AI to
  make the generated code follow my own style, using my earlier projects as the reference,
  with strict rules: no change to behaviour, APIs or dependencies. I wanted code I can explain
  line by line.
- **15:47, web app:** `committed, start the refactor`. I committed first so the refactor
  could be reviewed as its own diff.
- **16:16, web app:** `for my understanding split the app to modules dashboard explain what
it is vouchers masters reports audit trail administration and profile ...`. Plain-language
  notes on each module, for recording the video.
- **16:21, web app:** `clear db and add few genuine like valid data and products like things
like a steel shop ...`. Demo data for a steel trader, posted through the API so every rule
  still applies.
- **17:23, web app:** `dashboard loading is not good`. The cause was database round trips
  between regions.
- **17:29, web app:** `also on all tables on page change scroll to top for better ux also
current branch and company name on viewer perspective its not looking good improve the
UI`. Table scrolling, and a clearer branch card with a read-only badge.
- **21:39, web app:** the assignment PDF with `So based on the given document, check the task
is ready for submission.` A check against the brief before sending. It showed the required
  backend tests and these docs were still missing.
- **21:43, web app:** `do the docs and the backend tests, add mongodb-memory-server`. The 8
  required API tests and the review docs.

## Prompts I reused

- `start phase N` in the API session and `start phase N backend changes are done` in the web
  app session were my main loop for phases 3 to 14. The first one also had
  `@docs/TASK.md @docs/plan.md`. That way every phase got the same context: the brief, the
  plan, and, for the web app, a finished backend to build against.
- I wrote the style refactor prompt once and ran it in both repos on day 2.
- `run seed` after any phase that added permissions or master data, five times in all.
- The rules the AI follows in every session are in [CLAUDE.md](CLAUDE.md) for the API. The
  frontend rules (antd Typography and Button only, no antd Card, flat class names, API calls
  through TanStack Query hooks, toasts for messages) came out of the prompts above.
