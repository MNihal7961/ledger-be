# AI review: what the AI got wrong, and how I caught it

I used Claude Code for most of the code in both repos. These are the mistakes in its output
that mattered: two security holes, money bugs, a crash, and a couple of bad tests. I went
back through the saved transcripts and the git history to get the details right. Each one
says which test guards it now, or says so when nothing does.

Backend tests are in `tests/integration/` (`npm test` in ledger-be). Frontend tests are
`src/**/*.test.ts` (`npm test` in ledger-fe).

## 1. Clerk could edit posted vouchers

The first role seed in `src/config/permissions.ts` gave Clerk `voucher.view`,
`voucher.create` and `voucher.edit`, and described `voucher.edit` as "Edit draft vouchers".
But the API used `voucher.edit` for editing posted vouchers too, which rewrites ledger rows.
So a Clerk could change posted books, and the brief treats that as a privileged action.

I found it when I gave the AI the assignment PDF and asked it to check the auth module
against it. Fixed before the first auth commit: `voucher.edit` now means editing a posted
voucher, a draft only needs `voucher.create`, and Clerk has `view` + `create`.

Test: `roles.test.ts` → "Clerk: can edit their own draft but not a posted voucher" (403, and
the version doesn't change). I put `voucher.edit` back on Clerk to check it, and the test
fails.

## 2. A one-branch Admin could change roles for the whole company

`requirePermission()` merged the user's role in the `X-Branch-Id` branch with their
company-wide roles on every route, role management included. Roles are company-wide, so
someone who is Admin only in Dubai could have given `voucher.post` to every Viewer in every
branch. That breaks branch isolation.

The same review as #1 found it. Role and permission routes now use
`requirePermission(key, 'global')`, which ignores the branch header and only counts
company-wide roles.

Test: `roles.test.ts` → "Admin of one branch only: can work in that branch but can't change
what a role may do". Switching the route back to a branch check makes it fail.

## 3. Two queries in parallel on one transaction session

In `period.service.ts` the AI wrote a `Promise.all` over
`CompanyModel.findById(…).session(session)` and
`FinancialYearModel.findOne(…).session(session)`. MongoDB doesn't allow parallel operations
on one session inside a transaction, and this check runs inside the posting transaction, so
posting would have failed at random.

No test caught this one, because by then I had told the AI to stop running tests (more on
that at the end). It spotted the problem when it re-read the code at the start of the
voucher phase. The fix is two awaits one after the other, with a comment saying why
(`13792fc`).

Test: nothing targets it on its own, but every API test that posts a voucher goes through it
inside a real replica-set transaction. The closest are `editCancel.test.ts` → "nothing dated
on or before the lock date can be posted or edited" and the 20 parallel saves in
`numbering.test.ts`.

## 4. The New voucher page went blank

`toVoucherInput()` in `voucherForm.ts` read `values.date` and `values.reference.trim()`
straight from `Form.useWatch`. Before the form mounts, `useWatch` gives `{}`, so the live
ledger preview threw `Cannot read properties of undefined (reading 'format')` and the page
went white. The AI's unit tests passed because they always used a filled-in form.

The browser check for the voucher phase showed it: the form never appeared. I had it write a
failing test first, then add the guard (`if (!values.date) return null`, and `?? ""` on text
fields). Commit `f1e3c79`.

Test: frontend `voucherForm.test.ts` → "previews nothing from the empty values a form gives
before it mounts".

## 5. "Books are locked" showed as a green success toast

I had asked for API messages to be shown as toasts. The axios interceptor showed any response
`message` as a success, GET requests included, so `GET /periods/check` answering "The books
are locked up to …" popped up as good news. I saw it in the screenshots from the
financial-year phase. Now only POST, PUT, PATCH and DELETE toast the server's message, and
the form shows the lock as a warning.

Test: none in the repo. I checked it with a browser script that I didn't commit, so this is
a gap.

## 6. Bad JSON gave a 500 and logged the password

The first error handler didn't recognise body-parser's JSON syntax error. It returned 500 and
wrote the whole error to `logs/error.log`. A client mistake looked like a server crash, and a
broken login body would have put the password in a log file. The AI found this itself while
testing the logger. It's now `400 INVALID_JSON`, and only real server errors get detailed
logs (`df76c38`).

Test: `errors.test.ts` → "malformed JSON is a 400 INVALID_JSON, not a server error" and "a
password in a malformed body never reaches the error log".

## 7. The numbering panel hid the real reason

The vouchers page took its error message from the Sales Invoice preview only. For a date with
no financial year, if another type failed first, you got a generic "Couldn't load the next
numbers" with no link to Financial years. The API sent `NO_FINANCIAL_YEAR` correctly and the
UI dropped it. I found it in the full end-to-end run I asked for on day 2. The page now looks
at all seven previews (`ba12343`).

Test: browser script only, not in the repo.

## 8. A wrong expected value in a money test

While writing `voucherMath.test.ts` before the code, the AI worked out the biggest case (qty
999999999.999 × rate 9999999999999.99) by hand and got `9999999999999989999999.99`. The test
failed against the BigInt code. I didn't trust either side, so I checked it with Python's
`Decimal` rounded half-up, which gave `9999999999989990000000.00`. The code was right and the
test was wrong. I fixed the expected value and left a comment saying how I checked it.

Test: frontend `voucherMath.test.ts` → "stays exact at the largest values".

## 9. A numbering test that couldn't fail

The first "a failed save leaves no gap" test ran 20 parallel journals, half of them
unbalanced, and checked that the good ones got 1–10. It looked fine, but unbalanced journals
are rejected before a number is taken, so the rollback never ran.

I caught it by breaking the code on purpose. I had the AI move the counter increment outside
the transaction, and every test still passed. The new test uses receipts that over-allocate
an invoice, which fails inside the transaction after the number is taken, so only a real
rollback keeps the sequence whole. With the bug back in, it fails. I did the same for edit
(add rows instead of replacing them) and for branch reads (drop the branch filter), and the
tests caught both.

Test: `numbering.test.ts` → "a save that fails after taking its number gives the number back".

## 10. Money compared as floats in the UI

Two places: `Number(creditLimit) !== Number(party.creditLimit)` to see if a credit limit
changed, and a Reports tile that added two amounts as JS numbers. The brief says no float
money, and the API stores integer fils. The AI caught these when reviewing its own diff
against the money rule I had set. I replaced them with a string compare of the formatted
amounts, and the BigInt helpers (`toSignedMinor` / `fromMinor`) for the sum.

Test: the helpers are covered (`voucherMath.test.ts` → "has none of float's drift"). The two
call sites aren't.

## What I'd do differently

The brief asks for tests on the risky parts before the code. I only did half of that.

On the frontend I did. From the voucher phase on, money maths, the voucher form, ledger,
allocations, audit, reports and the currency helpers each got a failing test first. The
transcripts show the order, for example `voucherMath.test.ts` at 18:53:51 and
`voucherMath.ts` at 18:54:12.

On the backend I didn't, apart from the dashboard helpers on day 2. Early on day 1 I told the
AI "after all changes I will test manually, you don't need to test" because I wanted to go
faster. The auth tests it had written were never committed and got lost from the folder.
Numbering, posting and edit/cancel were built with type-checks only. The AI asked twice,
before numbering and before posting, whether to bring the tests back first, and both times I
said to carry on. That was the wrong call.

I wrote the 8 required API tests at the end, against the real app and an in-memory replica
set (62 backend tests now, all passing). To make sure they test something, I put bugs back
on purpose (#1, #2, #9) and checked that the tests failed. They are regression tests, not
test-first. The readme also still claimed in-memory database tests that no longer existed,
which my pre-submission check caught. Next time I'd write the backend tests first, starting
with numbering and posting.
