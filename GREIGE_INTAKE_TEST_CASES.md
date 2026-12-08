# Greige Intake & Mill Issue - Test Cases

## Scope

Manual functional and responsive QA for `/greige`: required-field validation, PO creation, greige receipt and mill issue, action buttons, Google Sheets persistence, and role-based access.

## Test setup

- Run against a non-production deployment and a dedicated test spreadsheet. Do not use production rows for write or failure-injection tests.
- Sign in as an `Admin` or `Management` user for write tests. Keep `Floor` and unlisted accounts available for access checks.
- Ensure the workbook has the expected headers:
  - `RM_PO_Ledger!A:I`: date, PO number, weaver, greige quality, ordered quantity, rate, received quantity, balance, status.
  - `RM_Tracker!A:I`: date, RM lot ID, weaver, greige quality, meters, RM rate, invoice value, invoice, PO number.
  - `Job_Work_Ledger!A:I`: date, mill, RM lot ID, meters, FG quality, dyeing rate, FG lot number, status, final column.
- Prepare an open PO with a known balance and rate, a greige-to-FG quality mapping, and at least one configured mill. Record the initial sheet values before running tests.
- Use a unique invoice number, PO number, and FG lot number for each successful write test. Confirm test rows in Sheets before cleaning them up per the test-data policy.
- Responsive viewport targets: desktop `1440 x 900`, tablet `768 x 1024`, mobile `390 x 844` and narrow mobile `320 x 700`.

## Test cases

| ID | Priority | Test | Steps | Expected result |
|---|---|---|---|---|
| GR-001 | High | Load page and initial data | Sign in as Admin or Management and open `/greige`. | Page title and intake form render. Open POs, pending mill jobs, and lookup values match the test workbook. Empty lists show their empty-state messages. |
| GR-002 | High | Required intake fields | Leave the intake form empty and activate **Record receipt & issue**. Repeat with one required field omitted at a time: date, open PO, invoice, billed length, mill, dyeing rate, and FG lot. | Browser required-field validation prevents submission and identifies the missing field. No action is recorded and no sheet values change. |
| GR-003 | High | Select open PO and populate read-only data | Choose a seeded open PO. | Weaver, greige quality, expected FG quality, RM rate, and pending balance populate from the selected PO. The billed-length hint shows the balance plus 5% tolerance. |
| GR-004 | High | Reject billed length above tolerance | Select an open PO and enter a billed quantity above `balance × 1.05`. Complete other required fields. | A tolerance warning is shown and **Record receipt & issue** is disabled. No sheet rows or PO balances change. |
| GR-005 | High | Accept billed length within tolerance | Submit valid intake at or below the displayed tolerance, using unique test values. Include a value slightly above the balance but no greater than the 5% tolerance if such a case is supported by test data. | Submission completes with a success alert. Intake fields reset and the page refreshes. Sheets show the receipt, PO balance update, and pending mill job with consistent RM lot ID, quantity, PO, invoice, and normalized FG lot number. |
| GR-006 | High | Verify PO balance and completion status | Use a test PO whose remaining balance will be fully received by the intake in GR-005. | `RM_PO_Ledger` received quantity increases by billed meters, balance is recalculated without going below zero, and status becomes `Complete` when balance is at most `0.01`; otherwise status remains `Open`. |
| GR-007 | High | Reject duplicate or missing PO on server | For integration testing, submit a payload referencing a non-existent PO, or repeat a PO number when creating a PO. | An error alert is shown; the relevant ledger is unchanged. The non-existent PO response states it was not found; duplicate PO response identifies that the number already exists. |
| GR-008 | High | Open and close new PO form | Activate **+ New Weaver PO**; then close it with **Close new PO**, the dialog close button, Escape, and backdrop click. Reopen it. | Dialog opens with the next PO number. Each close action dismisses it; reopening works. Dialog controls remain keyboard accessible. |
| GR-009 | High | Validate and create a Weaver PO | In the dialog, omit Weaver, Greige Quality, Ordered Mtrs, or Rate in separate attempts. Then submit valid values with a unique PO number. | Missing required values are rejected without a sheet write. A valid submission appends one `RM_PO_Ledger` row with received quantity `0`, balance equal to ordered quantity, and status `Open`; success feedback is shown, dialog closes, and the PO appears in the refreshed table/select. |
| GR-010 | Medium | Verify numeric boundaries | Try ordered quantity `0`, negative values, and rate `0`; for intake try billed length below `0.01`, negative dyeing rate, and zero dyeing rate. | Invalid minimums are rejected and create no rows. Note: the PO form currently permits rate `0` in the browser (`min="0"`), while the server requires rate greater than zero; this case should expose the mismatch as a UI validation defect if zero reaches submission. Zero dyeing rate is allowed by the server and should be accepted if the product rule permits it. |
| GR-011 | High | Refresh button behavior | Click **Refresh** while the page is idle, then click it again while a refresh is pending if the request duration allows. | Data refreshes and the page rerenders. The button shows **Refreshing…** and is disabled while pending, then returns to **Refresh**. |
| GR-012 | High | Pending state and duplicate-submit protection | Submit a valid PO or intake while observing the action button. Attempt a second activation before the request completes. | The button shows **Saving…** or **Recording…**, is disabled while pending, and only one action/write is made. |
| GR-013 | High | Read-only Floor role | Sign in as a `Floor` user and open `/greige`. | Intake form displays a read-only role warning; the record button and new-PO control are unavailable/disabled. No write can be performed. Sensitive rates are masked according to the existing role behavior. |
| GR-014 | High | Unauthorized role | Sign in with an identity not present in `Access_Control` and open `/greige`. | Authorization error is shown, no open data is exposed, and the intake submit button is disabled. No write can be performed. |
| GR-015 | High | Verify sheet writes after receipt | After a successful intake, inspect the three ledgers. | One row is appended to `RM_Tracker` and one to `Job_Work_Ledger`; the matching `RM_PO_Ledger` row is updated in columns G:I. RM lot ID matches across tracker and job rows; invoice value equals meters × RM rate; job status is `Pending`; expected FG quality uses the mapping; FG lot is normalized. |
| GR-016 | Medium | Empty and populated tables | Use a workbook with no open PO / pending jobs, then one with seeded records. | Empty tables show “No open purchase orders.” and “No pending mill jobs.” Populated rows display the corresponding PO and job data. |
| GR-017 | High | Partial-write recovery reporting | In a disposable integration environment, simulate failure of each write stage in turn: RM tracker append, PO ledger update, and job-work append. | The page reports an error or partial success identifying the completed step. Verify the sheet reflects only writes completed before the failure; do not retry blindly, as that can duplicate a prior successful append. |
| GR-018 | High | Desktop layout | At `1440 x 900`, inspect the header, intake form, both tables, and new-PO dialog. | Controls and labels are readable, both summary tables can display side-by-side, and no content overlaps or is clipped. |
| GR-019 | High | Tablet and mobile layout | Repeat at `768 x 1024`, `390 x 844`, and `320 x 700`. Open the new-PO dialog on mobile and scroll it. | Fields stack into a single column at widths up to 720px; the two summary sections stack vertically; tables scroll horizontally within their own containers; dialog fits the viewport and its content/actions remain reachable. No page-level horizontal overflow, clipped controls, or overlapping header actions. |

## Execution notes

- For browser-required validation, verify both the visible browser feedback and that no server action or sheet write occurs.
- Do not cause partial-write failures against a shared or production spreadsheet. Exercise GR-017 only with mocks or a disposable test workbook.
- Capture the test ID, role, browser/device, viewport, result, and any sheet row identifiers for each run.
