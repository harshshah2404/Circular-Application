# Greige Intake & Mill Issue Workflow

## Purpose

Record greige received from a weaver against an open purchase order, update the PO balance, and issue the received material to a dyeing mill as a pending job.

## Roles

- **Admin / Management:** Can create Weaver POs, refresh data, and record intake and mill issues.
- **Floor:** Can view the screen but cannot create POs or record intake and mill issues. Rates are masked.
- **Unauthorized:** Must be granted access through `Access_Control` before using the screen.

## Workflow

```text
Start
  |
  +-- Admin / Management creates a Weaver PO if no suitable open PO exists
  |     -> RM_PO_Ledger row created with received = 0, balance = ordered qty, status = Open
  |
  +-- Select an open PO
        -> Weaver, quality, expected FG quality, RM rate, and pending balance populate
        -> Enter inward date, invoice/challan, billed meters, dyeing mill,
           dyeing rate, and mill FG lot
        -> Validate required fields and PO tolerance
        -> Record receipt & issue
              1. Append received greige to RM_Tracker
              2. Update received quantity, balance, and status in RM_PO_Ledger
              3. Append pending mill job to Job_Work_Ledger
              -> Refresh screen and show success
```

### 1. Prepare an open Weaver PO

1. If there is no suitable open PO, an Admin or Management user selects **+ New Weaver PO**.
2. Enter the weaver, greige quality, ordered meters, and agreed rate. PO number defaults to the next sequence; date may be entered if known.
3. Select **Save PO**.
4. On success, the PO is added to `RM_PO_Ledger` with received quantity `0`, balance equal to ordered quantity, and status `Open`. The screen refreshes.

### 2. Record the greige receipt and mill issue

1. Enter the inward date and select an open Weaver PO.
2. Confirm the populated weaver, greige quality, expected FG quality, RM rate, and pending balance.
3. Enter the weaver challan/invoice number, billed greige length, dyeing mill, dyeing rate, and mill FG lot.
4. Select **Record receipt & issue**.

The form requires all marked fields. Billed length must be greater than zero and must not exceed 105% of the current PO balance. Above that limit, the page displays a warning and disables submission. Rates and quantities are rounded to two decimal places by the server.

### 3. Successful recording and sheet updates

The server performs these writes in order:

1. **`RM_Tracker!A:I` — append the receipt.** Assign the next RM lot ID and record date, weaver, greige quality, meters, RM rate, invoice value, invoice number, and PO number.
2. **`RM_PO_Ledger!G:I` — update the PO.** Add received meters to the received total; recalculate balance and set status to `Complete` when the remaining balance is at most `0.01`, otherwise `Open`.
3. **`Job_Work_Ledger!A:I` — append the mill job.** Record the mill, RM lot ID, meters, mapped expected FG quality, dyeing rate, normalized FG lot number, and `Pending` status.

After all three writes succeed, caches are invalidated, the page is refreshed, and a success message is shown. The intake form clears its selected PO, billed length, and FG lot.

## Exception and recovery paths

- **Missing or invalid inputs:** Complete the required fields and correct the value before retrying. Client-side required-field checks and server-side validation both apply.
- **PO not found:** Refresh the page and select a currently open PO. If it is still missing, verify the PO exists in `RM_PO_Ledger`.
- **Duplicate PO number:** Choose an unused PO number. No new PO row is written for a duplicate.
- **Above tolerance:** Reduce the billed meters or resolve the discrepancy with the responsible manager; do not bypass the tolerance.
- **RM tracker append fails:** The action reports partial success and does not continue to the PO update or mill-job append.
- **PO update fails after RM tracker append:** The action reports partial success. An RM tracker row exists, but the PO balance was not updated and no mill job was appended.
- **Mill-job append fails after the PO update:** The action reports partial success. The RM tracker row and PO update exist, but the mill job is missing.

For either partial-success case, verify all three sheets using the RM lot ID and PO number before taking corrective action. Do not retry the whole intake blindly; a previous append may already have succeeded and a retry could create duplicate records. Escalate reconciliation to the spreadsheet/workflow owner.

## Completion checks

- The receipt is present in `RM_Tracker` with the expected invoice, PO, quantity, and RM lot ID.
- The PO's received total, balance, and status are correct in `RM_PO_Ledger`.
- A matching `Pending` mill job is present in `Job_Work_Ledger` with the same RM lot ID and the expected FG lot.
- The screen shows the success state and refreshed open PO / pending mill-job data.
