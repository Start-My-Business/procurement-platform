# Supplier database and quotations update plan

Dec 11, 2026 · @Mansarim

## Summary

SMB becomes the only name a customer ever sees. Suppliers sit behind it, in a supplier database built three ways: imported files, three linked mailboxes, and self-registration. That database prices each service separately, so a customer's request instantly gets a quotation for just the services they asked for, with SMB's markup already included. Each job request goes to the supplier by email from **sarah.knight@startmybusiness.com**. The quotation shows as **Pending** until the supplier accepts, and the customer is then emailed that it's approved. Staff get a job board to set priorities by drag and drop, and to pass jobs round robin when a supplier is full.

The work splits into **6 stages (U1 to U6)**, built one at a time like the original phases. Seven questions in the "Questions for your boss" section need answers first. The most important is whether customers choose between named suppliers or anonymous options, because that affects every screen.

## How the new flow works

&#91;embedded content: quotation flow · request to approved job\]

The customer sees their request, the quotations, Pending and then Approved, or the SMB service page. Three things happen behind the scenes: the supplier database, the email from Sarah's address and the round robin.

## Supplier database

Every supplier record shows where it came from, and every service a supplier offers gets its own row with its own price. A supplier offering SEO and website development appears as **two rows**, so each service can be quoted on its own.

### Three ways suppliers get in

| Source label | How it works |
| --- | --- |
| **Self-registered** | As now: the supplier signs up, uploads documents and is verified by staff |
| **File import** | Staff upload any file on the staff dashboard (Excel, CSV, PDF, Word, a photo or scan, a saved email). Claude reads it and fills in the rows |
| **Email** | The system regularly reads info@uci-ltd.com, shoaib@uci-ltd.com and diane@uci-ltd.com, finds supplier details and prices, and adds or updates rows |

The system also detects each service's **type** (SEO, website development, bookkeeping and so on) and matches it to SMB's service list, so customer requests can be matched to it.

### The staff supplier table

One row per supplier service. Every cell can be edited in place, and each change is saved and logged.

| Column | Notes |
| --- | --- |
| Last updated | Date and time the row was added or last changed, by a person, an import or an email |
| Name / speciality | Supplier name and the service, for example "Rankwise: SEO" |
| Email | Supplier contact email |
| Phone | Left blank if not found |
| Description | A short preview; the full text shows when you hover over it |
| Price | The supplier's own price for this service |
| Currency | GBP, EUR, USD and so on |
| Timeline | How long the job takes, for example "10 working days" |
| Markup | 30% by default, editable per row |
| Customer price | Worked out automatically: price plus markup. This is what customers see |
| Service type | Detected automatically, editable |
| Source | Self-registered, File import (with the file name) or Email (with the mailbox) |

Staff can filter by source and service type, search, and sort.

### File import with AI

1. Staff drop in a file.
2. Claude extracts the suppliers, splits each one's services into separate rows, and fills in the columns.
3. Staff see a **preview**: new rows, rows that would change an existing supplier (old value beside new), and anything Claude wasn't sure about.
4. Staff tick what to keep and confirm. Nothing is saved without this step, because files can contain mistakes or misleading text.

### Mailbox sync and price changes

- The three mailboxes are connected once, with the mailbox owner's permission, through Google Workspace or Microsoft 365, depending on which one uci-ltd.com uses.
- The system checks for new emails on a schedule (every hour is a sensible start) and only reads emails that look like supplier information, such as price lists, quotes and rate cards.
- **A new supplier** found in an email goes into the preview queue for staff to approve.
- **A known supplier with a new price or timeline** is updated, and the **Last updated** time changes. The old value is kept in a **price history**, and staff get an alert: "Rankwise SEO price changed from £800 to £900".
- A price change never alters a quotation a customer has already received. Quotations keep the price they were given.

## Customer quotations

A customer only ever sees SMB, the services they asked for, and the customer price. They never see a supplier's name, email, phone, own price, other services or the markup.

### What happens when a customer requests a service

1. **Work out what they asked for.** Claude turns the request into one or more service types. "I need SEO and a new logo" becomes two services.
2. **For each service, look in the supplier database** for matching rows from approved suppliers who have capacity.
3. **Show one quotation per service.** Each is built only from the matching row, so a supplier who also does website development shows nothing about that if the customer only asked for SEO.
4. **Customer price = supplier price + markup**, worked out behind the scenes. If several suppliers match, the customer sees several options to choose from (see question 1 in "Questions for your boss").
5. **No matching supplier, but SMB sells this service itself:** the customer is sent to that service's page on startmybusiness.com.
6. **No supplier and no SMB page:** it becomes a custom request for staff, using the existing Claude-drafted scope.

### After the customer chooses

1. The quotation shows **Pending** to the customer.
2. The system emails the supplier **from sarah.knight@startmybusiness.com**. The email has the job details and **Accept** and **Decline** buttons. Supplier replies go to Sarah's inbox.
3. **Supplier accepts:** the quotation changes to **Approved**, and the customer gets an email saying it's approved. The job then continues through the existing steps: milestones, sign-off and ratings.
4. **Supplier declines, or doesn't answer in time** (a deadline staff set, for example 48 hours): the job goes to the next matching supplier (round robin), and the customer still sees Pending. Staff are alerted.

Customers with several services see several quotations, each with its own status.

## Staff job board

Staff see every job as a card on a board, and drag cards to change priority or move them between stages.

- **Columns:** New, Pending supplier, Approved, Underway, Completed.
- **Priority:** the card's position in a column is its priority. Dragging a card up makes it more urgent. This order is saved, and suppliers' job lists follow it.
- **Each card shows:** customer, service, customer price, the supplier currently assigned (staff can see this; customers can't), how long it's been waiting, and a warning if it's overdue.
- **Supplier capacity:** each supplier has a maximum number of active jobs, which staff can edit. A supplier at their maximum gets no new jobs.
- **Round robin:** if the assigned supplier is full, declines or doesn't respond, staff click "Pass to next supplier" (or drag the card onto another supplier). The system offers the next matching supplier in turn and sends them the email from Sarah's address. The system can also do this automatically when the response deadline passes.
- Every move is recorded in the event log.

## Changes to what's already built

This update changes parts of Phases 1, 2 and 5, so those screens need updating as well as the new ones being added.

- **Hide supplier identity everywhere a customer looks.** That covers procurement quotes, the award screen, milestones, change requests, ratings, the customer dashboard, emails to customers and the AI concierge. Customers deal with SMB only. This must be enforced in the **database security rules** as well as on screen, so supplier details can't leak through any page, and it needs tests like the existing markup tests.
- **Markup default goes from 15% to 30%,** editable per supplier service (decision B1 becomes "30% default").
- **The three ways to buy are kept, but supplied differently.** Ready-priced quotations from the supplier database replace most of the RFQ process. Custom requests (Path C) stay for anything the database can't price.
- **Supplier messages change.** Requests, reminders and awards to suppliers are sent from sarah.knight@startmybusiness.com, with Sarah's inbox for replies.
- **Supplier ratings still count:** customers rate the work, and the scores still decide which supplier is offered next, but customers never see who did the work.
- **Self-registered suppliers** keep their portal. Their services now also appear in the new supplier table, labelled Self-registered.

## Build order

Six stages, in this order. Each ends with checks, your review and a commit, as before.

| Stage | What gets built | Done when |
| --- | --- | --- |
| **U1** Supplier table | One row per supplier service; source labels; service types; 30% markup and customer price; inline editing with history; filters | Staff can edit any cell, the change is saved with a new timestamp, and customers can't read any of it (database test) |
| **U2** File import | Upload any file type, Claude extraction, preview with new and changed rows, confirm | A CSV, an Excel file, a PDF and a photo of a price list each import correctly after review |
| **U3** Mailbox sync | Connect the three uci-ltd.com mailboxes, scheduled checks, supplier-email filter, updates, price history and change alerts | A test email with a new price updates the row, keeps the old price in history, and alerts staff |
| **U4** Customer quotations | Split requests into services, match, one quotation per service, customer price, SMB service page fallback, supplier identity hidden on every customer screen | A request for "SEO and a logo" shows two quotations with only those services, and no customer screen or email contains a supplier's details |
| **U5** Supplier emails and Pending | Emails from Sarah's address with Accept and Decline, Pending and Approved statuses, approval email to the customer, response deadline | A supplier clicks Accept and the customer's quotation becomes Approved and they get an email |
| **U6** Job board | Drag-and-drop board, priority order, supplier capacity, round robin by hand and automatic | A full or silent supplier's job passes to the next supplier, and the new supplier receives the email |

U1 comes first because everything else reads from the supplier table. U4 to U6 can't be fully tested until U1 has real data, from imports (U2) or email (U3).

## Questions for your boss

These need answers before or during the stage shown. Claude Code can build with the suggested default until they're settled.

| # | Question | Suggested default | Needed by | Answers |
| --- | --- | --- | --- | --- |
| 1 | The brief says customers "don't know anything about suppliers" but can also "choose the person to work with". When several suppliers match, what does the customer see? | Anonymous options, such as "Option A: £950, 10 working days, rated 4.6", with no names | U4 | Yes go with suggested but fetch their names as well just keep hide until I confirm. |
| 2 | May the system send emails as sarah.knight@startmybusiness.com? This needs Sarah's agreement and a one-off DNS setting on the startmybusiness.com domain, so emails don't land in spam | Yes, with replies going to Sarah's inbox | U5 | Yes this is out own dummy email for marketing and it is on Microsoft so I can provide Entra ID etc. |
| 3 | Do the three uci-ltd.com mailboxes use Google Workspace or Microsoft 365, and will their owners give the app read access? | Read only, and only emails that look like supplier information | U3 | They are Microsoft and yes owneres will give this. |
| 4 | Reading staff mailboxes and storing supplier contacts is personal data. Is this covered by SMB's privacy notice, and does legal need to approve it? | Add it to the legal review (B6) | Before U3 goes live | Yes it is. |
| 5 | Suppliers quote in different currencies. Show customers prices converted to pounds, or in the supplier's currency? | Convert to GBP at the day's rate, and lock the price when the quotation is shown | U4 | in supplier's currencies. |
| 6 | How long does a supplier have to accept before the job moves to the next one? | 48 hours, then automatic round robin with a staff alert | U5 | 48H |
| 7 | Should suppliers found in emails or imports get jobs straight away, or only after staff check their documents, like self-registered suppliers? | They're listed straight away, but get jobs only after staff approve them | U1 | yes they must be approved suppliers  |

## Prompt for Claude Code

First, export this doc as Markdown and save it in the project as `docs/UPDATE_SUPPLIERS.md`. Add your boss's answers to the questions table before you save it. Then start a new Claude Code session, switch to Plan mode, and paste:

```
We're adding the supplier database and quotations update described in
docs/UPDATE_SUPPLIERS.md. Read it, plus CLAUDE.md, docs/BUILD_SPEC.md, docs/PROGRESS.md
and docs/DECISIONS.md.

Then:
1. Add stages U1 to U6 to docs/PROGRESS.md and the questions in the "Questions for your
   boss" table to docs/DECISIONS.md, using the answers I've filled in, or the suggested
   defaults where a question is still blank.
2. List every existing screen, email, API route and database policy where a customer can
   currently see supplier details (name, email, phone, supplier price, other services,
   markup). These all need changing in U4.
3. Plan stage U1 only: database changes and RLS (customers must never read the supplier
   table), the staff table with inline editing and history, and the tests you'll add.

Show me the plan and wait for my go-ahead. After U1 is built, run npm run check and
npm run build, update docs/PROGRESS.md and stop for my review. Then we'll do U2 to U6
one at a time in the same way.
```

For each later stage: "U1 is approved and committed. Plan U2 from docs/UPDATE\_SUPPLIERS.md the same way, wait for my go-ahead, build it, verify it against its done-when test and stop for review."
