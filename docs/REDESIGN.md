# Redesign blueprint: one event page

Status: decided on 30 October 2026. Section 5 records the decisions. The build on branch `irsal-next` implements this blueprint. The clickable prototype is `docs/redesign/prototype.html`.

Irsal becomes one list of events and one event page. Guests and hosts see the same page. Everything else a host does opens from that page and returns to it. Chat, voice, poster generation and Share keep their current behaviour, review rules and backends; only where they open changes.

## 1. App map

```
Home (#events)                       one list of every event you host or attend
└─ Event page (#event/:id, /e/:slug)  the same page for guests and hosts
   ├─ Guest: Register → You're in → Ticket
   └─ Host:  Publish | Share | Check in   ·  Invite  ·  Message  ·  Manage
      ├─ Poster        (#event/:id/poster)    today's Canvas
      ├─ Share         (#event/:id/share)     today's Accounts → Post types → Review
      ├─ Invite        (#event/:id/invite)
      ├─ Message       (#event/:id/message)
      ├─ Guests        (#event/:id/guests)    List | Scan
      ├─ Plan          (#event/:id/plan)      Checklist, Run of show, Budget, Notes
      ├─ Manage        (#event/:id/manage)    one grouped list; every other event tool
      └─ Chat panel    (?chat=open on any event screen) one conversation per event
Create (sheet over Home)              one sentence fills a new event page
Inbox (#inbox)                        Messages, Activity, Contacts
Settings (#settings)                  Account, Organizations, Accounts, Appearance, Keybinds, Archived
```

Three places exist at the top level: Home, Inbox and Settings. An event adds one page and the tools it opens. The seven-icon Studio switcher, the event sidebar and the outer rail are replaced.

**Desktop shell (above 640px).** A 56px top bar in the Studio navigation colour (`#F4F3EF` / `#121110`) holds the Irsal mark (Home), the event title when one is open, and at the right the event's own actions (View as guest), New event (+), Search, Inbox and the profile picture (Settings); on Home, Home's own New event replaces the bar's and the rest keep their place. Search and ⌘K open one palette, where an event that matches appears once, first, as itself and its tools follow without an Event page row. Content sits on `#FFFFFF` / `#1A1917`. There is no sidebar. The host's event screens keep the slim composer at the bottom.

**Phone shell (640px and below).** Home has one 56px header: profile picture at left; Search, Inbox and + at right. An event screen has one 56px header with Back, the event title, Search and More at right; Inbox's has Back and "Inbox". A screen with its own search field (the Inbox views, Invite) leaves Search out of its header. There is no bottom tab bar: the event page is the hub, so the seven destinations become the page's actions and Manage rows. The host composer sits at the bottom above the safe area. Every target stays at least 44px.

**One event, two audiences.** The page has one template. Only two slots change with the viewer and the moment: the status line under the date, and the main button. Guests see the public reviewed snapshot. Hosts see their private saved event, with the host action row, the moment's live rows and the composer. A draft shows Ready to publish; from publishing until event day, This week carries the next Plan task. A host can press View as guest to see exactly what is public.

**Where the four kept systems live.**

| System | Where it opens | What stays unchanged |
| --- | --- | --- |
| Chat | The composer at the bottom of every host event screen. Send, or the conversation icon at its left, opens the event's one conversation as the Chat panel, docked beside the screen on desktop and a sheet on phones. Closing returns to the same screen. The Running panel sits top right, and under the panel's header while Chat is open. | One continuous conversation per event, Luna dispatcher, native adapters, exact native reviews, child agents, append-only history, no automatic navigation, the 100-message bound. See [CHAT-AGENT.md](CHAT-AGENT.md). |
| Voice | The microphone in the same composer. The orb replaces the composer on the current screen and stays visible on the event page. | Explicit start, Grok Voice with GPT-Live fallback, the navigation-only lane, spoken stop, spoken agreement never approving a review. |
| Poster generation | The poster on the event page opens Poster (today's Canvas). In Create, the cover slot is Make poster. Chat and voice still request posters. | Runware Sunburst, the Astra commission, durable jobs and queue, one image request per accepted request, the 12-poster limit, explicit additional sizes, complete images. |
| Share | The host's main button when the event is live, and Share in the page's More menu at other times. It opens today's three steps as one full-height sheet. | Eight platforms, separate account choices, account-default resolution, per-post review, Schedule schedules, Skip removes, receipts and replay. |

## 2. Screens

Each screen below names its one major thing, its main action in each state, what sits one step away, its exact wording and its success moment. Wording is final copy unless it is shown in angle brackets. Buttons and headings use sentence case. Toasts are past tense, end in a full stop and replace the screen title for 2.2 seconds.

### Shared grammar

- **One filled button per screen.** It uses `--studio-brand-fill` `#5266EB` with white text and turns solid only when it can act. Until then it stays at 40% opacity, and no required markers or error text appear before the person tries.
- **Two sheet families.** Typing happens in a large sheet (desktop: a 760px centred card; phone: full height). Decisions and results use a short card: a mark, a title, at most one line, and one or two buttons.
- **Value rows.** A setting shows its value in its row ("Free · 150 spots"). A trailing chevron opens it. Manage's rows lead with their tool's icon; no row carries a badge or zero count.
- **Status lines.** One line under the date says where things stand. It is neutral unless it needs the person: blue ink (`--studio-brand-text`) for something to act on, green ink for a confirmed booking, amber for the waitlist.
- **Irreversible actions.** Deleting, cancelling and refunding keep today's exact native review with the red confirmation.
- **Reward progress.** A counted thing climbs in place (checked-in count, tasks done, posts sent). A completed task ticks, strikes through and gives way to the next one. Reduced motion removes the movement but keeps the change.
- **Events have no poster tint behind text.** Pages stay on the shared neutrals. Design v2 (31 October) lets the poster cast a soft blur of its own pixels beneath its frame; see [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md).

### Home

| | |
| --- | --- |
| Major thing | One list of every event you host or attend. |
| Main action | New event (desktop: filled button beside the title; phone: the + in the header). |
| One step away | Search (header icon), the filter control (with two or more organizations the "All organizations ⌄" menu, ending in Filter by name; with one, the Filter events icon), Past (n), Inbox, Settings. |
| Success → next | A new event appears at the top under its date with its poster; its row reads Draft or its live count. |

Rows are grouped by day under sticky headers: **Today** Friday, **Tomorrow**, then "3 November Tuesday" with the weekday in muted ink. Each row is the poster thumbnail (56 × 70, uncropped 4:5 frame), the name, "7:00 PM · Student Union Courtyard" (followed by the organization while every organization is listed and there are two or more, or by the team inside one organization), and one trailing word or number:

| Relationship | Trailing text |
| --- | --- |
| Hosting, draft | Draft |
| Hosting, live | 42 going |
| Hosting, event day | 28 of 42 in |
| Hosting, ended | 118 came |
| Invited | Invited (blue ink) |
| Going | Going |
| On the waitlist | Waitlist |

Past events sit under a plain **Past (n)** heading with a divider and chevron, collapsed by default. Today's Settled section moves here. A past row has no Reopen arrow: the whole row opens its event page, whose main button is Run it again and whose More menu holds Reopen. Empty Home shows one ghost row and "No events yet" beside the New event button.

### Event page: one template

Poster (left on desktop, top on phones), then name, date line, place line, status line, main button, quieter actions, and then About, Location with map and Get directions, and Hosted by. Only the status line and the main button change with the state. The poster always shows the newest complete image, uncropped.

### Event page for guests

| State | Status line | Main button | Beside it |
| --- | --- | --- | --- |
| Invited | "Sara Ahmed invited you" (blue), then the host's note quoted | Accept | Decline (outlined) |
| Open | "Free", or "From $10" for paid tickets | Register | More (…) |
| Few spots left (10 or fewer) | "8 spots left" (blue) | Register | More |
| Full, waitlist open | "Full · waitlist open" | Join waitlist | More |
| On the waitlist | "You're on the waitlist" (amber) | none | More |
| Going | "You're going" (green, with a tick) | My ticket | More |
| Past | "Ended · you went", or "Ended" | More from <organizer> | More |

- **Major thing:** the event itself.
- **One step away (More):** Add to calendar, Share link, Contact host, Cancel registration (only once registered), Leave waitlist (only while waiting), Report (the only red item).
- **Register sheet.** Signed-out guests see Name and Email, then only the host's questions. A signed-in guest sees only the questions. One line names who sees the answers: "Northgate Student Union sees your name, email and answer." The Register button turns solid when the form is valid.
- **Success.** Every way in ends on the same card: the blue `SuccessCheck`, **You're in**, "Welcome Back Night · Friday 30 October, 7:00 PM", then Add to calendar (outlined) and View ticket (filled). A waitlist ends on an amber card: **You're on the waitlist**, "The host can offer you a spot." and Done. Paid checkout keeps today's Stripe flow and ends on the same You're in card.
- **After success.** The page swaps in place: the status reads "You're going" and Register becomes My ticket.
- **Wording that never appears:** "an email was sent" unless an email was accepted for this guest, and any count of guests unless the host made the list visible to registered guests.

### Ticket

- **Major thing:** one large code on a white panel.
- **Content:** poster thumbnail, event name, "Friday 30 October · 7:00 PM", venue, the code, "<name> · <ticket type>", a small map of the pinned spot with the host's entrance note ("Enter by the east side door").
- **Main action:** Directions (opens the reviewed public pin in the device's maps app). Beside it, as an outlined equal: Add to calendar, for any published start (without an end the entry marks the start alone), built only from the reviewed public schedule.
- **One step away:** Cancel registration and the private management link (More), Add to Apple Wallet (later).
- **Rules kept:** the code is the admission code and never a management link. Checking in still needs the host's own action.

### Event page for hosts

The host sees the private saved event in the same template, with three additions: the action row, one next-step row, and the composer at the bottom. View as guest (eye icon in the top bar) shows the reviewed public page and keeps the host page's poster size and place, on phones too.

| State | Status line | Main button | Next-step row |
| --- | --- | --- | --- |
| Draft | "Draft · not public" | Publish | Next Plan task |
| Live | "42 going · 108 left · 3 posts live" (posts appear once a platform confirms one) | Share | Next Plan task |
| Event day (from midnight in the event's time zone until it ends) | "Today · 28 of 42 checked in", with a thin blue progress bar | Check in | The current or next run-of-show item ("Food trucks open · 7:30 PM") |
| Settled | "Ended · 38 of 42 came" | Run it again (opens Copy event). Reopen sits in the More menu. | "Write what worked" (opens Notes) |

- **Beside the main button:** the moment's quieter actions as outlined buttons on desktop. Phones show the main button full width and those actions below it as one row of equal outlined 44px buttons.
- **Next Plan task row.** An empty circle, the task title, its value and a chevron. The value is the due day ("Overdue", "Due today", "Due tomorrow", "Due Thu", "Due 20 Nov"), else the owner; a task with neither shows its stage in quiet ink under its title instead of a value. When the saved date, time or place no longer matches what the poster was made from, the rows lead with "Poster says … · Update", and Update opens Poster with the edit in the composer, unsent. Tapping the circle completes it in place: the circle fills, the title strikes through, the value becomes the plan's progress ("4 of 9 done"), and after 1.3 seconds the next task slides in. Tapping the title opens Plan at that task.
- **Poster.** The poster is a button with a pencil mark in its corner. It opens Poster.
- **Publish.** Opens today's publication review as one sheet (title, schedule, place and pin, poster, capacity, visibility) with "Name, date, place, poster and tickets go on a public page." beside the button. Success card: the `SuccessCheck`, **Event published**, the link with Copy, then Share (filled) and View page.
- **Share.** Opens the Share sheet. Its success leaves "3 posts live" in the status line once the platforms confirm them.
- **Check in.** Opens Guests in Scan.
- **Run it again.** Opens today's Copy event dialog with the reset consequences stated. Success opens the new draft's event page.

### Create

- **Major thing:** a new event page, already filled with defaults, with one large field at the top.
- **The field.** Placeholder "Name it, or describe it…", with a microphone and a send arrow inside it. A short entry becomes the name. A sentence, typed or spoken, goes to the assistant, which fills the page.
- **Defaults shown as values:** Date "Fri 30 Oct, 8:00 PM" (the next evening at 7:00 PM: today before 5:00 PM, otherwise tomorrow), Place "Add place", Tickets "Free · Unlimited", Plan "Add plan", Visibility "Unlisted", Organization <last-used active organization>.
- **Cover slot.** A quiet typographic placeholder on the neutral fill showing the name, date and place as entered, with **Make poster** as its one outlined button. A name typed into the field fills the sheet's title and the slot together before Send, in one size; without a name the title reads Untitled event and the slot prints none. Home's New event button hides while Create, or any other dialog, is open.
- **One sentence fills the page.** Name, date, place, tickets and a first plan fill in turn. Each new value appears in blue ink and settles to normal ink; no line repeats what was filled, and the status line speaks only for what is still missing; running work shows as the send button's spinner. The poster slot shows a spinner with "Making poster" until the one durable job completes, then the poster. The sentence and the assistant's reply are saved as the start of the event's conversation.
- **Main action:** Publish, solid once the page has a name, a date and a place. There is no Save draft: a typed draft keeps itself, and closing says nothing; its Home row shows it. What goes public is said in the publish review. Publishing waits for the poster only if the host chose one.
- **Success.** The card shows the poster with the `SuccessCheck`, **Event published.**, "Welcome Back Night is live.", the link with Copy, then View page (outlined) and **Share** (filled).
- **Rules kept:** an empty field creates nothing. Closing an untouched sheet creates nothing. Closing after input keeps a draft. The organization rule is unchanged: with no active organization, Create first asks for one name. The assistant fills the page through today's native reversible operations. Publish is the exact native publication review, never a model action.

### Share

- **Major thing:** today's three steps in one sheet: **Where should this go?** (eight platform circles in one row, with no poster), **What should each post be?** (one row per chosen account with its types), then one post at a time on one 560 column with one left edge: the named account with its pager, the post as one card (caption, link, poster with its own corner actions, then Rewrite, Copy and the count as the footer) and one action row of Skip, a Schedule icon and Share, the only filled button (on phones that row is the sheet's footer).
- **Main action per step:** Continue, then Review <n> posts, then Share on each post.
- **One step away:** connect another account (an unconnected platform circle opens its native connection setup), event account defaults (Manage → Share accounts), carousel groups (Poster).
- **Success.** The title follows the receipts and never reads done while one spins: **Sending <n> posts** with "Going live on <platform>" (or "Live on 2 of 3") while any is accepted but unconfirmed, then **<n> posts live.** only after each provider confirms, **2 of 3 posts live.** with "1 failed", or **1 post failed.** Scheduled posts read **<n> posts scheduled.** Each account circle carries its own receipt mark (clock, spinner, `SuccessCheck` or failure). Next step: Invite guests (filled) while email can go out, otherwise Copy link, or Done.
- **Unchanged:** account-default resolution, captions starting only after account choice, per-post review, scheduling, receipts and replay, eight platforms and their capability gates.

### Invite (new)

- **Major thing:** a picker of people to invite: past guests of this organization, contacts, or pasted emails.
- **Main action:** "Invite <n> people", showing the count before sending. Already-invited people show muted with "Invited · Today, 12:16 AM".
- **Success:** "<n> invitations are on their way." in the title area. The invited guests appear in Guests under Invited, and their Home shows Invited.
- **Needs a build:** invitation email through the verified sender (see the build plan). While sending is off, one value row reads "Email · Off"; its popover says invitations send once the email sender is verified and offers Copy link. The picker still works and offers "Copy N emails".

### Message (new)

- **Major thing:** one message to a chosen group of guests.
- **To row:** a value picker, "Going · 42 guests" by default. The other groups are Checked in, Not checked in, Waitlist and Invited, each with its live count.
- **Main action:** "Send to 42 guests". The count in the button is the exact recipient set under review. The review shows the exact text and recipients, and it expires if the guest list changes.
- **Success:** **Sent to 42 guests**, then "41 delivered · 1 waiting" as provider receipts arrive. "Delivered" means a provider delivery receipt, not acceptance. The message also appears in Manage → Guest emails with its per-recipient receipts.
- **Field:** the message is an unboxed 16px document, as Notes is. While it is on screen the composer folds to its conversation button, so the screen has one text input. The review's Cancel is quiet text.
- **While email is off:** one value row reads "Email · Off"; its popover says messages send once the email sender is verified and offers Post an update (Share); the editor still works and offers "Copy message" (the text followed by the public link).
- **Rules kept:** sending requires the host's explicit native confirmation. Chat can draft a message but cannot send one.

### Guests: List and Scan

- **Major thing:** the guest list as a working tool.
- **Filters:** Going 42 · Checked in 28 · Not yet 14 · Waitlist 3 · Invited 5. A filter appears only when its count is not zero. Going always equals Checked in plus Not yet.
- **Rows:** initials, name, email, and one trailing state: "Checked in", "Checked in · Now", "Going", "Waitlist". Tapping a row opens the guest sheet.
- **List | Scan:** one segmented control (top right on desktop, floating at the bottom on phones).
- **Scan.** Choosing Scan starts the camera. Leaving Scan, closing, or recognizing a ticket stops it. The well stays in ink with the code field ready until camera frames arrive. The top shows "28 of 42 checked in". The bottom reads "Point at a ticket", then "Ticket found".
- **Guest sheet:** the same sheet for a scan and a tapped row. It shows initials, name, "General admission · Registered 14 October", the host's question answers, and **Check in** (filled). After check-in the initials give way to the `SuccessCheck` and the card reads "Checked in · Now · By <host>" in ink above Undo check in for 2 seconds; "By" names only this host's own check-in, and a guest checked in earlier reads "Checked in · 1:17 PM". On desktop the card centres on the scan well.
- **Success.** The card closes; the title stays "Guests" and a visually hidden live region announces "Guest checked in.". The count climbs with a short pop. The scanner returns to "Point at a ticket".
- **One step away (header):** View QR code, Search, Add guest, Import CSV, Export CSV, and Check-in setup (readiness, staff and express mode). List and Scan share this header, and its controls stay mounted in both. Promote from waitlist is an explicit row action.
- **Rules kept:** admission is always an explicit host action. A ticket code only looks up a ticket, and Find ticket needs the full code: the guest's ticket shows a shortened code ("3152 ef4b … f07d") and copies the exact code on tap. Whole-party admission and Undo stay named. A pending admission blocks the next ticket.

### Plan

- **Major thing:** the Checklist board: To do, In progress, Done.
- **Tabs:** Checklist, Run of show, Budget, Notes. Summary is removed; the event page is the summary.
- **Main action:** Add task. On Run of show it is Add item, on Budget Add cost, and Notes has none. An empty Run of show or Budget lists its usual first entries as suggestions (quiet ink, an open dashed ring and Add at the right) and ends in Add item or Add cost; the header's Add appears with the first item, and Draft run of show and Estimate costs sit in the view's ··· menu. Every view starts its first box 32px under the tabs.
- **One step away:** templates, stage filters, CSV export, the task editor with Status.
- **Success.** A moved or completed card updates at once and saves quietly. The Done column count climbs, and the event page's next-task row shows the next one.
- **Unchanged:** the Kanban board, drag, keyboard and touch moves, revision-checked saves with retry and reload, move_task, and legacy done flags.

### Manage

- **Major thing:** one grouped list of everything else about this event.
- **Rows show their value** and open their existing native tool as a screen with Back. Design v2 (AGENTS.md) regroups the rows by job with icons and live values; every job heading shares one treatment; another job shows only when two or more of its rows have something to report or one needs the host, and every other row folds into More tools (n) with its value. Reports shows a number of its own ("N came of M", "N of M in", "N this week", "N sources"), never the going count. A published event leads with Get ready only until its first guest, then Bring people. Plan reads "N to do" until a task is done, then "N of M done".

| Group | Rows (value shown) |
| --- | --- |
| Event | Details (Fri 30 Oct · Student Union Courtyard), Poster (4 sizes), Branding (Northgate Student Union) |
| Registration | Tickets (Free · 150), Questions (1), Event page (Live · Unlisted), Discounts, Orders (paid events only), Guest emails |
| Promote | Posts (3 live), Share accounts (Organization default) |
| Plan | Checklist (3 of 9 done), Run of show (6 items), Budget ($420 of $600), Notes |
| On the day | Check-in setup, Sessions & agenda, Attendee hub |
| Results | Reports |
| More | Copy event, Repeat dates, Mark as ended / Reopen, Archive, Delete event (red text, no chevron) |

- **Event page** holds today's Form & page: the public page, Publish/Close/Unpublish, the custom alias, organizer profile, and View QR code. Its button reads Review and publish for a draft and Review changes once published, solid only when guests would see something new; a published page's state line opens the same review.
- **Posts** joins delivery history and post metrics on one screen, newest first. Each post shows its account, receipt state and only the metrics reported.
- **Success** moments stay inside each tool: "Saved." in its title area on save, and Back returns to Manage with the row's new value.

### Poster

Today's Canvas, opened from the poster. It keeps one centred complete poster, point and region comments that queue until Send, + for one explicit additional size, the pager and chooser, Poster options, and the composer. Its title row is the poster name and ratio. Back returns to the event page.

### Chat and voice

- **Composer.** It sits at the bottom of every host event screen (event page, Manage, Guests list, Plan, Poster, Share, Invite, Message). Placeholder "Ask Irsal…". From left: Conversation, the field, Voice, Send.
- **Conversation panel.** Sending, or tapping Conversation, opens the one event conversation. On desktop it docks beside the current screen as a second content frame, `clamp(360px, 30vw, 420px)` wide, and the screen narrows, with no overlay and no dim; on phones it is a sheet. Its title sits at the left on the screen's title baseline with × at the right. It holds today's transcript, tool rows, inline posters (each its own link to Poster with ↗), native review cards, child agents, and copy actions (none under a poster). A finished run shows only its rows. Closing returns to the same screen and scroll position.
- **Running work** shows in the Running panel, top right while Chat is closed and under the panel's header while it is open, and returns to its row in the panel.
- **Voice.** The microphone turns the composer into the orb on the current screen. Spoken navigation opens the new destinations (section 3).
- **Unchanged:** the composer never navigates on its own. Reviews still render as native cards that need a tap.

### Inbox

- **Major thing:** messages and replies from connected accounts.
- **Views:** Messages | Activity | Contacts, as a segmented control.
  - **Messages** is today's Monitoring → Inbox.
  - **Activity** joins the bell notifications, Needs attention rows (with their dismiss action), publishing activity, and the publishing calendar (a List | Calendar toggle). A row is one event's posts that day, never merged across events, with the newest post's time; each day lists newest first. Only scheduled and failed posts carry a mark, and removed posts open from the ··· menu. Its filters read All, Upcoming and Live. In the month each post is a dot on its day (up to three, blue when one needs attention) and each event day rings its date. Every view uses the 1040 column with one left edge: at 900px and wider Activity's month sits in the 384px left pane beside the posts, Messages keeps its 384px list beside the thread, and Contacts lists people in two columns. Messages, Contacts and Invite use the one `SearchField`.
  - **Contacts** is today's Monitoring → Contacts.
- **Badge:** a blue dot on the Inbox icon when something is unread. There is no count badge, and no bell.
- **Main action:** Reply in a thread. Activity has none.
- **Success:** a sent reply appears in the thread with its receipt state. "Dismissed." appears when an alert is cleared.

### Settings

- **Major thing:** a grouped list like Manage.
- **Groups:**
  - **Account:** Profile, Security, Sign out, Delete account.
  - **Organizations:** one row per organization. Each opens Branding, Teams, Accounts, Public page, Payments and Saved places.
  - **Connected accounts.**
  - **Appearance:** Light, Dark or System; Reduce motion.
  - **Keybinds.**
  - **Archived events.**
- **Success:** "Saved." in the title area. Sensitive changes keep their reauthentication and confirmation flows.

## 3. Where every current destination goes

The 51 keys in `STUDIO_NAVIGATION_DESTINATIONS` stay. Each key gets a new place and a new hash. The `New place` text becomes the key's `STUDIO_NAVIGATION` label, so Chat, voice and the classifier all read the same words. `:id` is the event ID. `:org` is the event's organization ID. `:team` is the selected team ID.

| Destination | Today | New place | New hash | Notes |
| --- | --- | --- | --- | --- |
| `overview` | Events | Home | `#events` | `#studio` also opens Home. |
| `plan.overview` | Overview > Summary | Event page | `#event/:id` | Merges Overview and Summary. Facts, poster, next task and host actions are the event page. |
| `plan.checklist` | Overview > Checklist | Plan > Checklist | `#event/:id/plan?view=checklist` | Checklist is Plan's default view now that Summary is gone. |
| `plan.run-of-show` | Overview > Run of show | Plan > Run of show | `#event/:id/plan?view=run-of-show` | |
| `plan.budget` | Overview > Budget | Plan > Budget | `#event/:id/plan?view=budget` | |
| `plan.notes` | Overview > Notes | Plan > Notes | `#event/:id/plan?view=notes` | |
| `chat` | Chat | Chat | `#event/:id?chat=open` | A screen becomes a sheet over the event page. `?chat=open` also works on any event hash. |
| `canvas` | Canvas | Poster | `#event/:id/poster` | Renamed. |
| `canvas.history` | Canvas > Version history | Poster > Version history | `#event/:id/poster?panel=history` | |
| `canvas.size` | Canvas > Additional size | Poster > Additional size | `#event/:id/poster?panel=size` | Opens the chooser only. Never generates. |
| `canvas.groups` | Canvas > Carousel groups | Poster > Carousel groups | `#event/:id/poster?panel=groups` | Panel value `carousel-groups` becomes `groups`. |
| `share` | Share | Share | `#event/:id/share` | Full-height sheet. Opens at the remembered step. |
| `share.accounts` | Share > Accounts | Share > Accounts | `#event/:id/share?step=0` | |
| `share.types` | Share > Post types | Share > Post types | `#event/:id/share?step=1` | |
| `share.review` | Share > Review | Share > Review | `#event/:id/share?step=2` | |
| `share.activity` | Share > Delivery history | Manage > Posts | `#event/:id/manage/posts` | Merges with `monitoring.posts`. New build: one list with delivery receipts and metrics. Keeps failed-only retry, scheduled cancel, platform deletion and comments. |
| `guests.list` | Guests > Guest list | Guests > List | `#event/:id/guests` | |
| `guests.orders` | Guests > Orders | Manage > Orders | `#event/:id/manage/orders` | Refund review stays native. Chat's `order_payment` control opens here. |
| `guests.tickets` | Guests > Tickets | Manage > Tickets | `#event/:id/manage/tickets` | Discounts move out of this view into their own row. |
| `guests.form` | Guests > Form & page | Manage > Page | `#event/:id/manage/page` | Merges with `guests.form.page`. Form & page splits into the Questions, Page and Tickets rows. |
| `guests.form.questions` | Guests > Form & page > Questions | Manage > Questions | `#event/:id/manage/questions` | |
| `guests.form.page` | Guests > Form & page > Event page | Manage > Page | `#event/:id/manage/page` | Public page, visibility, publish/close and View QR code. |
| `guests.form.registration` | Guests > Form & page > Registration | Manage > Tickets > Registration | `#event/:id/manage/tickets?section=registration` | Capacity, waitlist, registration window and closed message. Registration and ticket settings keep separate revisions and separate saves. |
| `guests.check-in` | Guests > Check-in | Guests > Scan | `#event/:id/guests?mode=scan` | Renamed. Camera still starts only from an explicit tap. |
| `guests.reports` | Guests > Reports | Manage > Reports | `#event/:id/manage/reports` | Opens the remembered section. |
| `guests.reports.attendance` | Guests > Reports > Attendance | Manage > Reports > Attendance | `#event/:id/manage/reports?section=attendance` | |
| `guests.reports.payments` | Guests > Reports > Ticket payments | Manage > Reports > Ticket payments | `#event/:id/manage/reports?section=payments` | |
| `guests.email` | Guests > Attendee email | Manage > Emails | `#event/:id/manage/emails` | Receipt email setup and outbox. Writing a reminder moves to Message. See summary. |
| `guests.readiness` | Guests > Check readiness | Guests > Scan > Readiness | `#event/:id/guests?mode=scan&panel=readiness` | Lives in Scan's setup. |
| `guests.hub` | Guests > Attendee hub | Manage > Attendee hub | `#event/:id/manage/hub` | |
| `guests.sessions` | Guests > Sessions & agendas | Manage > Sessions | `#event/:id/manage/sessions` | |
| `monitoring.posts` | Monitoring > Posts | Manage > Posts | `#event/:id/manage/posts` | Merges with `share.activity`. With no event in context it opens Inbox > Activity. |
| `monitoring.inbox` | Monitoring > Inbox | Inbox > Messages | `#inbox?view=messages` | Account-level, as today. |
| `monitoring.contacts` | Monitoring > Contacts | Inbox > Contacts | `#inbox?view=contacts` | |
| `settings.account` | Settings > Account | Settings > Account | `#settings/account` | Profile, security, sign-out and deletion. |
| `settings.appearance` | Settings > Appearance | Settings > Appearance | `#settings/appearance` | |
| `settings.keybinds` | Settings > Keybinds | Settings > Keybinds | `#settings/keybinds` | |
| `settings.archived` | Settings > Archived events | Settings > Archived | `#settings/archived` | |
| `event.details` | Event details > Details | Manage > Details | `#event/:id/manage/details` | The date and place on the event page also open it. Repeat dates move to their own row. |
| `event.branding` | Event details > Branding | Manage > Branding | `#event/:id/manage/branding` | |
| `event.accounts` | Event details > Accounts | Manage > Share accounts | `#event/:id/manage/share-accounts` | |
| `organization.branding` | Organization > Branding | Settings > Organizations > Brand | `#settings/organizations/:org/brand` | Today it opens over the current event. The new hash must carry the organization ID. |
| `organization.teams` | Organization > Teams | Settings > Organizations > Teams | `#settings/organizations/:org/teams` | |
| `organization.accounts` | Organization > Accounts | Settings > Organizations > Default accounts | `#settings/organizations/:org/accounts` | Renamed to avoid a clash with Settings > Accounts. |
| `organization.public` | Organization > Public page | Settings > Organizations > Public page | `#settings/organizations/:org/public` | Organizer profile editor. |
| `organization.payments` | Organization > Payments | Settings > Organizations > Payments | `#settings/organizations/:org/payments` | Stripe connection stays a human action. |
| `library.places` | Organization > Saved places | Settings > Organizations > Saved places | `#settings/organizations/:org/places?team=:team` | Today the scope is organization plus team. Keep the team in the hash. |
| `accounts` | Connected accounts | Settings > Accounts | `#settings/accounts` | |
| `organizations` | Organizations | Settings > Organizations | `#settings/organizations` | Today's page also lists events by organization. Event listing moves to Home with an organization filter. |
| `publishing.activity` | Publishing > Activity | Inbox > Activity | `#inbox?view=activity` | All events. |
| `publishing.calendar` | Publishing > Calendar | Inbox > Activity > Calendar | `#inbox?view=activity&layout=calendar` | |

51 rows, in enum order. A script compared the first column with `STUDIO_NAVIGATION_DESTINATIONS` and found the same 51 keys in the same order, with no extra or missing key. Four keys share a place with another key: `share.activity` and `monitoring.posts` both open Manage > Posts. `guests.form` and `guests.form.page` both open Manage > Page.

New keys, for screens that do not exist today:

| New key | Place | Hash |
| --- | --- | --- |
| `manage` | Manage | `#event/:id/manage` |
| `invite` | Invite | `#event/:id/invite` |
| `message` | Message | `#event/:id/message` |
| `manage.discounts` | Manage > Discounts | `#event/:id/manage/discounts` |
| `manage.series` | Manage > Repeat dates | `#event/:id/manage/series` |

Copy, Settle/Reopen, Archive and Delete are Manage rows but not destinations. They open a native review, and the voice rules already exclude unlisted dialogs.

Capabilities that are not a destination today but must keep a home:

| Capability | Today | New place |
| --- | --- | --- |
| Notifications bell, per-item dismiss and Clear all | Outer rail popover | Inbox icon in the top bar shows an unread dot. Notices list at the top of Inbox > Activity with dismiss and Clear all. Session lifetime stays. |
| Needs attention rows and their dismiss | Events page (`studio-overview.tsx`) | Inbox > Activity at `#inbox?view=activity&filter=attention`, with the dismiss action. An event's own problem (for example a failed post) also shows as orange trailing text on its Home row and in its event page status line. The Inbox icon carries the unread dot. Delivery dismissal stays per receipt. |
| Events page summaries: scheduled posts, inbox preview, 30-day metrics, accounts | Events page | Inbox > Activity (scheduled and metrics), Inbox > Messages, Settings > Accounts. |
| Event search (Mod+K) | Sidebar and command menu | Search field on Home. Mod+K opens it from anywhere. |
| New event (Mod+Shift+O) | Sidebar | Top bar `+`. Create sheet at `#events?create=1`. An unsaved draft has no ID until its first save, then moves to `#event/:id`. |
| Organization and team chooser | Event sidebar | Home filter for organization and team. Create sheet defaults to the last-used active organization. |
| Settled list (collapsible, Reopen arrow) | Sidebar bottom | Home, collapsible Past (count) group at the bottom. Its rows open the event page and carry no Reopen arrow. Reopen sits in the event page's More menu and in Manage. |
| Archived list and restore | Settings | Settings > Archived. Unchanged. |
| Copy event | Event menu, Chat | Manage > Copy event. Chat copy is unchanged. |
| Settle, reopen, archive, delete | Event menu | Manage, last group. Destructive rows keep red confirmation. |
| Inline rename | Event title | Event page title. Same caret-only editing. |
| View QR code | Guests > Guest list, Form & page | Manage > Page (beside the public link field) and an icon in Guests' header. Drafts still hide it. |
| Repeat dates and timed entry | Inside Event details | Manage > Repeat dates (`manage.series`). |
| Discounts | Inside Guests > Tickets | Manage > Discounts (`manage.discounts`). |
| Organizer profile | Organization > Public page | Settings > Organizations > Public page. |
| Saved-pin editor (rename, move, delete) | Inside the place picker | The same place picker, in Manage > Details and Settings > Organizations > Saved places. |
| Keybind help and editing | Settings > Keybinds | Settings > Keybinds. Saved command IDs (`chat`, `design`, `publish`, `analytics`, `settings`) stay. Their labels and targets change: Chat sheet, Poster, Share, Manage > Posts, Settings. |
| Profile and sign-out | Rail profile menu | Top bar profile picture opens Settings > Account. |
| Running panel | Top right | Top right. A row opens the Chat sheet at that row. |
| Poster pager and complete-poster chooser, Poster options, export | Canvas | Poster. |
| Guest import, export, guest detail, waitlist promotion | Guests > Guest list | Guests > List. |
| Ticket lookup and admission | Guests > Check-in | Guests > Scan. Admission still needs its own host action. |
| Post detail and comment replies or moderation | Monitoring > Posts, Publishing > Activity | Manage > Posts and Inbox > Activity, with `?post=`. |
| Account connection (OAuth) | Connected accounts, Share | Settings > Accounts and the Share platform row. |
| View as guest | None | Event page host menu. Shows the public reviewed snapshot. |
| Swipe between screens | Studio switcher order | Removed. There is no switcher order. Nested scrollers and Kanban keep their own gestures. |

### Legacy hashes

Old links keep working through one function, `redirectLegacyStudioHash(hash, context)`. It parses the old hash with today's `studioNavigationFromHash` into a destination key. It then builds the new hash with `studioNavigationHref(destination, { eventId, organizationId, teamId })` and copies the carried query values. It uses `history.replaceState`, so Back does not return to the old form. It runs on boot, on every `hashchange`, on the cached `studio:last-route` and `studio-route:*` values, and on notice links. The old parser stays as the single place that knows old page words.

The event ID comes from the old path (`#plan/:id`, `#guests/:id`, `#chat/:id`, `#design/:id`, `#write/:id`, `#publish/:id`) or from `?event=` on `#analytics`, `#inbox` and `#audience`. The organization ID is not in any old hash. The redirect reads it from the loaded event, or from the current selected organization, and waits until that is known.

| Old hash | Destination | New hash |
| --- | --- | --- |
| `#studio`, `#overview` | `overview` | `#events` |
| `#` (empty), `#design`, `#design/draft`, `#design/example` | none (new draft) | `#events?create=1`. `#design` with a loaded saved event goes to `#event/:id/poster`. |
| `#plan/:id`, `#plan/:id?view=overview` | `plan.overview` | `#event/:id` |
| `#plan/:id?view=checklist\|run-of-show\|budget\|notes` | `plan.*` | `#event/:id/plan?view=…` |
| `#plan/:id?view=overview&panel=event-details&section=details\|branding\|accounts` | `event.*` | `#event/:id/manage/details\|branding\|share-accounts` |
| `#plan/:id?view=overview&panel=organization&section=brand\|teams\|accounts\|public\|payments` | `organization.*` | `#settings/organizations/:org/brand\|teams\|accounts\|public\|payments` |
| `#plan/:id?view=overview&panel=places` | `library.places` | `#settings/organizations/:org/places?team=:team` |
| `#chat`, `#chat/:id` | `chat` | `#event/:id?chat=open` |
| `#design/:id` | `canvas` | `#event/:id/poster` |
| `#design/:id?panel=history\|size\|carousel-groups` | `canvas.*` | `#event/:id/poster?panel=history\|size\|groups` |
| `#write/:id`, `#publish/:id` | `share` | `#event/:id/share` |
| `#publish/:id?view=compose&step=0\|1\|2` | `share.*` | `#event/:id/share?step=0\|1\|2` |
| `#publish/:id?view=activity` | `share.activity` | `#event/:id/manage/posts` |
| `#guests/:id`, `?view=guests` | `guests.list` | `#event/:id/guests` |
| `#guests/:id?view=orders` | `guests.orders` | `#event/:id/manage/orders` |
| `#guests/:id?view=tickets` | `guests.tickets` | `#event/:id/manage/tickets` |
| `#guests/:id?view=form`, `&section=page` | `guests.form`, `guests.form.page` | `#event/:id/manage/page` |
| `#guests/:id?view=form&section=questions` | `guests.form.questions` | `#event/:id/manage/questions` |
| `#guests/:id?view=form&section=settings` | `guests.form.registration` | `#event/:id/manage/tickets?section=registration` |
| `#guests/:id?view=check-in` | `guests.check-in` | `#event/:id/guests?mode=scan` |
| `#guests/:id?view=reports[&section=attendance\|payments]` | `guests.reports*` | `#event/:id/manage/reports[?section=…]` |
| `#guests/:id?view=guests&panel=guest-tools&section=email` | `guests.email` | `#event/:id/manage/emails` |
| `…&section=readiness` | `guests.readiness` | `#event/:id/guests?mode=scan&panel=readiness` |
| `…&section=hub` | `guests.hub` | `#event/:id/manage/hub` |
| `…&section=sessions` | `guests.sessions` | `#event/:id/manage/sessions` |
| `#analytics`, `#analytics/posts?event=:id[&post=]` | `monitoring.posts` | `#event/:id/manage/posts[?post=]`. Without `event`: `#inbox?view=activity`. |
| `#analytics/accounts`, `#analytics/performance` | `monitoring.posts` (fallback) | Same as the row above. |
| `#analytics/inbox?…`, `#inbox?account=&status=&conversation=` | `monitoring.inbox` | `#inbox?view=messages&account=&status=&conversation=` |
| `#analytics/contacts?account=`, `#audience[/<kind>]?account=` | `monitoring.contacts` | `#inbox?view=contacts&account=`. The `<kind>` path word and `create=1` are dropped. |
| `#analytics/activity`, `#publishing`, `#publishing/activity?filter=&post=&section=` | `publishing.activity` | `#inbox?view=activity&filter=&post=&section=` |
| `#analytics/calendar`, `#publishing/calendar?day=` | `publishing.calendar` | `#inbox?view=activity&layout=calendar&day=` |
| `#settings`, `#settings/account`, `#settings/security`, `#settings/automation` | `settings.account` | `#settings/account` |
| `#settings/preferences`, `#settings/appearance` | `settings.appearance` | `#settings/appearance` |
| `#settings/keybinds`, `#settings/archived` | `settings.*` | Same hash. |
| `#accounts` | `accounts` | `#settings/accounts` |
| `#campaigns` | `organizations` | `#settings/organizations` |
| `#campaigns/:org` | `organizations` | `#settings/organizations/:org` |

What happens to each query value:

- `?panel=` keeps its meaning on Poster (`history`, `size`, `groups`) and Scan (`readiness`). The `event-details`, `organization`, `places` and `guest-tools` panel values become path segments under Manage or Settings. Closing a routed panel still removes `panel` and `section` (`studioNavigationWithoutPanel`).
- `?section=` keeps its meaning for Reports (`attendance`, `payments`), Tickets (`registration`) and Activity post detail (`post`, `comments`). Old Event details and Organization `section` values become path segments.
- `?step=` keeps `0`, `1`, `2` on Share. `?view=compose` is dropped because Share has no other view.
- `?view=` on Plan stays. On Guests it becomes `?mode=scan` or a Manage path. On Inbox it is new: `messages`, `activity`, `contacts`. `#inbox` without `view` opens Messages, so every old `#inbox` link already works.
- `?event=` moves into the path (`#event/:id/...`). Inbox stays account-level and takes no event.
- Monitoring deep-link context carries through unchanged: `post`, `account`, `status`, `conversation`, `filter`, `day`.
- Guest list search, status filter and cursor are not in the hash today. They live in the session cache under `event-guests-context:<eventId>`, so they survive with no change. The same is true for `event-plan-tab:`, `event-report-view:`, `event-report-filters:` and `event-finance-filters:`. The remembered Guests subview (`event-guests-view:`) can now only be List or Scan. Old remembered values such as `orders` fall back to List. `view:monitoring-tab:` becomes unused.

Public routes do not change: `/e/:slug` (with its private `#order=` and `#confirmation=` fragments), `/events` (`q`, `location`, `category`, `from`, `to`, `price`, `page`, `view=saved`), `/o/:slug`, `/payments/return`, `/contact`, `/?auth_error=…#studio` and `/?account=closed`. The host view stays at `/#event/:id`. It must not move under `/e/`, because `/e/` fragments carry private capabilities.

The boot gate must learn the new words. `STUDIO_HASHES`, `isStudioLocation`, `STUDIO_ROUTE_BOOT_SCRIPT`, `studioBootView`, `useCampaignRouteId`, `studioResumeHref` and `studioDocumentTitle` all key on old page words. Add `events`, `event` (and keep `inbox` and `settings`). Keep every old word so old links still mount Studio and reach the redirect. No landing anchor uses `events`, `event`, `inbox` or `settings`, so there is no collision.

Keep the key names. Today's keys appear in saved data that cannot be rewritten: `navigate_studio` arguments in append-only Chat and tool history (migration `0019`), voice journal entries, and session cache values. The classifier output schema (`studioVoiceNavigationDecisionSchema`) also accepts them. Renaming would need a translation layer for old history with no user benefit. Add only the five new keys above. The keybind command IDs are a separate saved list and also stay.

`studioNavigationHref(destination, eventId)` becomes `studioNavigationHref(destination, { eventId, organizationId, teamId })`, because organization and saved-place hashes now carry IDs.

### Voice and written navigation

The navigation-only lane keeps its safety rules unchanged. It accepts only one explicit open, go to, take me to, switch to or show request. It returns none for questions, negation, quotes, hypotheticals and any request combined with other work. It has no tools and no write authority, never confirms a review, never admits a guest, never starts a payment or refund, and never connects an account. Archived events still permit no navigation. The existing guards in `applyStudioNavigation` carry over. The saved-event guard now covers every Manage row, Invite and Message. The active-organization guard covers every `organization.*` key and `library.places`. The poster guard still covers Additional size and Carousel groups.

**Labels.** Each `STUDIO_NAVIGATION` label becomes the `New place` text from the table, for example `Manage > Orders`, `Guests > Scan` and `Inbox > Activity > Calendar`. Jev and Luna both receive these labels through `Object.entries(STUDIO_NAVIGATION)`. The five new keys use `Manage`, `Invite`, `Message`, `Manage > Discounts` and `Manage > Repeat dates`.

**Merged keys.** `explicitStudioNavigation` returns a key only when exactly one key matches. Two keys that share a label or alias would return null. Add a `canonical` field: `share.activity` → `monitoring.posts`, and `guests.form` → `guests.form.page`. The command schema still accepts all keys. `applyStudioNavigation` resolves a key to its canonical key. Alias matching and the classifier choice list use canonical keys only. The merged key's aliases move to its canonical key.

**Aliases to add.**

| Key | Add |
| --- | --- |
| `overview` | `home`, `my events` |
| `plan.overview` | `event page`, `this event`, `event home` |
| `plan.checklist` | `plan`, `planning` |
| `chat` | `conversation` |
| `canvas` | `posters` |
| `monitoring.posts` | `posts`, `post performance` (plus `delivery history`, `share history` from `share.activity`) |
| `guests.check-in` | `scan`, `scanner`, `scan tickets`, `check in guests` |
| `guests.form.page` | `page settings`, `public page`, `rsvp page settings` (plus `form`, `form and page`, `rsvp`, `public rsvp page settings` from `guests.form`) |
| `guests.form.registration` | `capacity`, `waitlist` |
| `guests.email` | `receipt email` |
| `monitoring.inbox` | `messages`, `direct messages` |
| `publishing.activity` | `activity` |
| `manage` | `manage`, `manage event`, `event settings`, `event tools` |
| `invite` | `invite`, `invites`, `invite guests`, `invitations` |
| `message` | `message`, `message guests`, `email guests`, `guest messages` |
| `manage.discounts` | `discounts`, `discount codes`, `promo codes` |
| `manage.series` | `repeat dates`, `series`, `timed entry` |

`check in guests` matches only after an explicit open verb, as in "open check in guests". "Check in this guest" has no open verb and stays none. Admission still needs its own host action.

**Aliases to drop or move.**

- `event page` moves from `guests.form.page` to `plan.overview`. Today it means the public page settings. After the redesign it means the event page.
- `plan` moves from `plan.overview` to `plan.checklist`. Plan is its own screen now.
- `summary` is dropped. The Summary tab no longer exists. `overview` and `event overview` stay on `plan.overview`, because the event page replaces the event Overview.
- `monitoring` stays on `monitoring.posts` for returning organizers. Its old default tab was Posts.

**The `branding` rule.** Today `branding` resolves only when the current destination starts with `event.` or `organization.`. New rule: `organization.*`, `library.places` or `organizations` → `organization.branding`. `event.*`, `manage` or `manage.*` → `event.branding`. Anything else → null, as today. Apply the same rule to `brand` and `brand kit`.

**Classifier instructions.** Replace the screen-specific sentences in `STUDIO_VOICE_NAVIGATION_INSTRUCTIONS` and keep every safety sentence word for word:

- "Home, Events, all events or the events list means overview. The event page, the event Overview or this event means plan.overview. Plan means plan.checklist."
- "Guests means guests.list. Scan, the scanner or the check-in screen means guests.check-in. Posts, post metrics or Monitoring means monitoring.posts. Inbox or messages means monitoring.inbox. Activity means publishing.activity. Calendar means the Activity calendar in Inbox. Settings or Account means settings.account. Form or public RSVP page settings mean guests.form.page."
- "Manage lists Details, Branding, Share accounts, Tickets, Registration, Questions, Page, Discounts, Repeat dates, Orders, Reports, Posts, Emails, Sessions and Attendee hub. Organization settings in Settings include Brand, Teams, Default accounts, Public page, Payments and Saved places."
- "Invite and Message open their review screens only. They never send."
- Remove "Guest tools include attendee email, check readiness, attendee hub, and sessions & agendas" and "Event details includes Details, Branding and Accounts".

**Gaps this mapping closes**

1. The bell (with Clear all), Home's Needs attention rows and the Events page summaries had no named place. They move to Inbox > Activity, with event-level problems also on the event's Home row.
2. The alias `event page` today means public page settings. With merged keys (`share.activity` and `monitoring.posts`, `guests.form` and `guests.form.page`) and no canonical field, "open posts" and "open form" would match two keys and silently return null.
3. Organization and saved-place hashes need `:org` and `:team`, which no old hash carries. The redirect must wait for the loaded event, and `studioNavigationHref` needs a new signature.
4. `STUDIO_HASHES`, the boot script, `studioBootView`, `useCampaignRouteId`, `studioResumeHref` and the saved keybind targets all use old page words. Without updating them, `#event/...` would not mount Studio and Alt+1–6 would open screens that no longer exist.
5. Guest list search and filter are in the session cache, not the hash. Discounts sit inside Tickets and Repeat dates inside Event details today. `guests.email` already covers reviewed reminders, so it overlaps Message. Unsaved drafts have no `:id` for `#event/:id`.

## 4. AGENTS.md contracts this redesign changes

Each item quotes only the current AGENTS.md sentences that change. "Proposed" is replacement wording for AGENTS.md once the owner approves the redesign. Every ownership, revision, review, confirmation and recovery rule in the quoted text is carried into the proposed text. Items marked "new contract" have no current sentence; they add one.

### Navigation and shell

#### Global event list, outer rail and event sidebar

> The global event list is Events; an event opens to Overview. The narrow outer rail contains Events and Studio; the event sidebar selects an organization, optional team and one Event.

Proposed: The global event list is Home (`#events`; `#studio` opens it too). Home is one list of every event the account hosts, with active and upcoming events first. An event opens to its event page (`#event/:id`). There is no outer rail and no event sidebar. Each Home row names its organization or team. Create sets the organization and optional team; Manage → Details changes them under the existing owner, revision and team-reference guards.

Why: Home and the event page replace the rail, the sidebar and the Overview screen.

#### Desktop Studio switcher

> Above 640px, the Studio switcher is Overview, Chat, Canvas, Share, Guests, Monitoring and Settings, shown as icons with accessible names and hover/keyboard-focus tooltips.

Proposed: Above 640px, one 56px top bar in the Studio navigation colour holds the Irsal mark (Home), the open event's title, and at the right New event (+), Inbox and the profile picture (Settings). Icon-only controls have accessible names and hover/keyboard-focus tooltips. There is no screen switcher. An event's tools open from its event page: Poster, Share, Invite, Message, Guests, Plan, Manage and the Chat sheet.

Why: The seven-screen switcher is removed and its destinations become actions on the event page.

#### Phone bottom bar and event drawer

> Phones use one 56px event header and a compact bottom bar with all seven destinations visible as icons: Overview, Chat, Canvas, Share, Guests, Monitoring and Settings. Each has a 44px circular target, a 22px icon, an accessible name and an upward hover/keyboard-focus tooltip. Use neutral selection, even spacing and no permanent labels, More button or overflow sheet. The composer sits above the tabs, which hide while the keyboard is open. Events, Studio, notifications and profile remain in the phone event drawer; phone Events presents these controls in one app header.

Proposed: Phones (640px and below) have no bottom tab bar and no event drawer. Home has one 56px header with the profile picture (Settings) at the left and Inbox and New event (+) at the right. Every event screen has one 56px header with Back, the event title and a More menu at the right. The event page's action row and Manage rows replace the seven destinations. On host event screens the composer sits at the bottom above the safe area. Icon-only targets are at least 44px with accessible names; hover and keyboard focus show their tooltips.

Why: The event page is the phone hub, so the seven-icon bar, the drawer and their overflow rules no longer exist.

#### Safe areas, swipe destinations and legacy hashes

> Keep safe areas and at least 44px targets, all seven swipe destinations and existing navigation/prefetch mappings.

> Legacy hashes preserve context.

Proposed: Keep safe areas, at least 44px targets on phones and GET-only hover/focus prefetch for every destination. Every existing hash resolves to its new place and keeps its detail, account, filter and Back/Forward context: Events and Overview open Home or the event page; `#plan/:id` opens `#event/:id/plan`; `#guests/:id` opens `#event/:id/guests` (Check-in opens `?mode=scan`; Tickets, Form & page, Reports and other Guests subviews open their Manage rows); Canvas opens `#event/:id/poster`; Share opens `#event/:id/share`; Chat opens the event page with `?chat=open`; Monitoring posts open `#event/:id/manage/posts`; Inbox and Contacts open `#inbox?view=messages` and `#inbox?view=contacts`.

Why: Swipe destinations are removed, and old links must still land on the same content.

#### Horizontal swipe navigation

> Horizontal touch/trackpad swipes follow the Studio switcher order from Plan to Settings, moving at most one screen per gesture. Preserve vertical scrolling, nested horizontal scrollers, composer/control gestures, maps, poster annotations and open overlays; use the existing navigation and GET-only prefetch paths.

Proposed: Horizontal swipes do not navigate between screens. Vertical scrolling, nested horizontal scrollers, composer and control gestures, maps, poster annotations and open overlays keep their own gestures. The Share sheet and Chat sheet close by their close control, Escape or the platform back gesture.

Why: There is no ordered set of sibling screens left to swipe through.

#### Kanban board and Studio swipes

> Keep empty columns available and the narrow board horizontally scrollable without Studio swipes.

Proposed: Keep empty columns available and the narrow board horizontally scrollable.

Why: The swipe exclusion is unnecessary once screen swipes are removed.

#### Settled sidebar section

> Settled sidebar events sit at the bottom in a collapsible section. Its plain heading always shows Settled (count), a horizontal divider and a right-aligned chevron pointing up when collapsed or down when open. Every settled row has only a visible return arrow at the far right for the existing Reopen event action, without a three-dot menu; active and settled lists scroll independently.

Proposed: Settled events sit at the bottom of Home in a Past section that is collapsed by default. Its plain keyboard-accessible heading shows Past (count), a horizontal divider and a right-aligned chevron pointing up when collapsed or down when open. A past row has no Reopen arrow and no three-dot menu; the whole row opens its event page, whose main button is Run it again. The existing Reopen event action sits in the event page's More menu and in Manage → Mark as ended / Reopen, with its owner and revision checks.

Why: The sidebar is removed, and the event page now carries the next action for a settled event.

#### Settlement destination

> Exact event end time/time zone or a manual override moves an event to settled sidebar rows; archive removes it into Settings.

Proposed: Exact event end time/time zone or a manual override moves an event into Home's Past section; archive removes it into Settings → Archived.

Why: Settled rows move from the sidebar to Home.

#### Sidebar seam and content corner

> The event sidebar meets the top bar without a vertical separator. The inner content below the top bar has a 10px top-left corner.

Proposed: The top bar spans the full width above the content. Content below it keeps its 10px top-left corner.

Why: Without a sidebar there is no seam to style; the corner stays as the shell's one quiet detail.

#### Superseded layouts and compatibility hashes

> The former pannable board and Projects/Publishing/Inbox/Audience/Performance primary layout are superseded by Event Studio; their compatibility hashes and retained native operations remain supported.

Proposed: The former pannable board, the Projects/Publishing/Inbox/Audience/Performance layout and the seven-screen Event Studio are superseded by Home and the event page. Their compatibility hashes resolve to the new places (Publishing to Inbox → Activity in calendar layout, Inbox to Inbox → Messages, Audience to Inbox → Contacts, Performance to Manage → Posts), and their retained native operations remain supported.

Why: Event Studio itself becomes a superseded layout that needs the same hash promise.

#### Studio entry

> Direct `#studio` and existing editor hashes open `components/auth/studio-access.tsx` → `components/studio/main.tsx` after WorkOS sign-in.

Proposed: Direct `#studio`, `#events`, `#event/:id`, `#inbox`, `#settings` and existing editor hashes open `components/auth/studio-access.tsx` → `components/studio/main.tsx` after WorkOS sign-in.

Why: The new top-level hashes enter through the same authenticated gate.

#### Task map rows that name moved surfaces

> | Event planning, budget, run of show, guests and RSVP        | `components/studio/event-plan.tsx`, `components/studio/event-guests.tsx`, `lib/event-operations.ts`, `lib/event-operations-store.ts`, `lib/event-registration-store.ts`, `app/api/events/`, `app/e/`, `docs/EVENT-PRODUCT.md`                                       |

> | Receipt email, recovery and reviewed reminders | `components/studio/event-communications.tsx`, `components/events/ticket-recovery.tsx`, `lib/event-communication-store.ts`, `lib/event-email-dispatcher.ts`, `docs/EVENT-COMMUNICATIONS.md` |

> | Event sidebar, organization/team choice, draft visibility   | `components/studio/event-navigation.tsx`, `components/studio/studio-switcher.tsx`, `hooks/use-studio-page.ts`, `hooks/use-workspace.ts`, `lib/event-workspace.ts`                                                                                                   |

> | Organization/team management, defaults and event details    | `components/studio/organization-manager.tsx`, `components/studio/event-details.tsx`, `lib/event-management.ts`, `lib/event-workspace-store.ts`, `app/api/teams/`, `app/api/organization-defaults/`                                                                  |

> | Event Chat, persistent composer, image attachments          | `components/studio/event-chat.tsx`, `components/studio/design-direction.tsx`, `components/studio/image-drop-target.tsx`, `components/studio/chat-images.tsx`, `lib/image-attachments.ts`                                                                            |

> | Event Monitoring, account-level Inbox/Contacts              | `components/studio/event-monitoring.tsx`, `lib/event-monitoring.ts`, `lib/monitoring-agent-adapter.ts`                                                                                                                                                              |

> | Mobile studio frame, keyboard and touch layouts             | `app/studio-phone.css`, `app/mobile.css`, `components/studio/studio-switcher.tsx`, `hooks/use-studio-viewport.ts`, `components/studio/image-comments.tsx`                                                                                                              |

Proposed: Rename these rows and keep their files until each file is replaced or deleted in the build:

- "Plan, Guests (List, Scan) and RSVP" with the same files.
- "Receipt email, Message, Invite, recovery and reviewed reminders" with the same files, plus the Message and Invite entry files when they land.
- "Home, event page, Create, organization/team choice, draft visibility" with `components/studio/event-navigation.tsx`, `hooks/use-studio-page.ts`, `hooks/use-workspace.ts`, `lib/event-workspace.ts`, plus the new Home, event page and Create files. Remove `studio-switcher.tsx` when it is deleted.
- "Settings → Organizations (branding, teams, accounts, public page, payments, saved places) and Manage → Details" with the same files.
- "Event Chat sheet, host composer, image attachments" with the same files.
- "Manage → Posts metrics and top-level Inbox (Messages, Activity, Contacts)" with the same files.
- "Phone headers, keyboard and touch layouts" with the same files, minus `studio-switcher.tsx` once deleted.

Why: The map must point agents at the surfaces that exist after the redesign.

#### Landing Studio replica

> the 1200px desktop layout in a 16:10 frame above 700px and Studio's phone layout (56px header, composer, seven 44px bottom-bar views) on phones

> Screens switch, Kanban cards drag or arrow-move, posters page, guests check in and Share selects platforms, but nothing creates, deletes, saves or calls an API.

Proposed: The replica keeps its current Studio layout until the redesigned shell ships. It then shows Home and the event page at both widths: the desktop top bar in a 16:10 frame above 700px, and the phone headers and host composer on phones. The event page opens Poster, Plan, Guests and Share, Kanban cards drag or arrow-move, posters page, guests check in and Share selects platforms, but nothing creates, deletes, saves or calls an API.

Why: The landing claims to show the real Studio, so the claim becomes false once the shell changes unless the replica follows.

### Event page and Overview

#### Overview identity and poster previews

> Event artwork gives Overview its identity; extra Canvas actions remain under Poster options. Overview previews the latest completed poster independently of active selection, skipping empty canvases. Use equal-sized frames with complete uncropped images, metadata below the artwork, and one column on phones; no-artwork events keep the same frame geometry.

Proposed: Event artwork gives Home rows and the event page their identity; extra Poster actions remain under Poster options. Home and the event page preview the latest completed poster independently of active selection, skipping empty canvases. Home uses equal-sized frames with complete uncropped images, metadata below the artwork, and one column on phones; no-artwork events keep the same frame geometry. Pressing the poster on the event page opens Poster. Pages carry no poster-derived tint.

Why: Overview is removed and its poster rules move to Home and the event page.

#### One template for guests and hosts (new contract)

> Use Inter for operational text and Studio event identity; Instrument Serif remains available for existing public invitations.

Proposed: Use Inter for operational text and for the event page, which guests and hosts share. Instrument Serif remains available only for public surfaces not yet moved to the shared template. The page has one template. Only the status line under the date and the main button change with the viewer and the moment. Guests at `/e/:slug` see only the reviewed public snapshot, the safe ticket catalog and capability-scoped receipts. Hosts at `#event/:id` see their private saved event with the host action row, the next Plan task and the composer. View as guest renders the current reviewed public snapshot, or states that nothing is published; it never renders private edits as public. Private edits reach guests only through the native publication review.

Why: One template for both audiences needs an explicit rule that the host's private state never renders in the guest view.

#### Main buttons by viewer and moment (new contract)

Current wording: none.

Proposed: The guest main button follows the viewer's state: Register, Accept, Join waitlist, My ticket, or More from the organizer once the event has ended; while waitlisted there is none. My ticket requires the original private confirmation capability or, if approved, a verified guest session; an admission code never authorizes attendee edits. The host main button follows the event's moment: Publish opens the native publication review, Share opens the Share sheet, Check in opens Guests → Scan, and Run it again opens the native Copy event review for a settled event. Invite, Message and Manage sit beside it as quieter outlined actions. No main button writes, publishes, sends or copies without its existing native review.

Why: The main button becomes the primary route into reviewed actions, so each one must name the review it opens.

### Create and new events

#### New event opens Create, not blank Chat

> New event opens blank Chat without an upfront details form or model call; empty composers create nothing.

Proposed: New event opens the Create sheet. Create shows its defaults as values (the restored active organization, today at the next whole hour, no place, no poster, Free · Unlimited, Unlisted) and saves nothing until the host types, speaks or edits. One sentence may fill the name, date, place, tickets and a first plan. Create fills these only through the advertised typed adapters and the Luna low/Fast dispatcher, under their owner, revision, organization and active-event guards. It may submit at most one poster job, as an ordinary new-poster request: the 12-poster limit is checked before the paid request, branding applies only when the sentence asks for it, and accepted-job recovery stays intact. Create never publishes, sends, connects accounts or enables paid checkout. Publish in Create opens the native publication review. A successful creation shows "Event created" and then offers Share. Empty or whitespace-only input creates nothing.

Why: Create replaces blank Chat and adds one bounded model call, so its limits must be explicit.

#### Typed drafts and their first appearance

> Empty/whitespace-only composers do not create designs. A new typed draft autosaves but first appears in the sidebar after leaving that conversation. Reopening retains its text and visible card.

Proposed: Empty or whitespace-only Create input does not create a design. A Create draft with typed text autosaves and first appears on Home after the sheet closes. Reopening it retains its text, filled values and Home row.

Why: Drafts start in Create and surface on Home instead of the sidebar.

### Guests, check-in and messaging

#### Guests subviews

> Guests has Guest list, Tickets, Form & page, Check-in and Reports.

Proposed: Guests has List and Scan (`?mode=scan`, today's Check-in, with check readiness in its setup). Tickets (with capacity, sales window and registration settings), Questions, Page, Orders, Reports, Emails, Sessions and Hub are Manage rows.

Why: Guests shrinks to the two tasks hosts do at the door; setup moves to Manage.

#### View QR code location

> Published RSVP pages expose View QR code in Guests and Form & page.

Proposed: Published RSVP pages expose View QR code in Guests and Manage → Page.

Why: Form & page becomes the Page row in Manage.

#### Edit date and location entry

> Guests → Form & page exposes Edit date & location.

Proposed: Manage → Page exposes Edit date & location, which opens Manage → Details.

Why: Form & page and Event details both move into Manage.

#### Receipt email and the new Message send

> Review one saved recipient and exact content/timing; cancellation stops only unattempted mail. Dispatch claims and rechecks each recipient/page/owner separately immediately before submission. Provider acceptance is not delivery; ambiguous retries keep the original payload and idempotency key.

Proposed: Receipt email reviews one saved recipient and exact content/timing; cancellation stops only unattempted mail. Message (`#event/:id/message`) reviews one batch: the exact saved recipients, their registration or order revisions, the published page revision, the content and the timing. The review shows "To N guests" and lists who is included and who is excluded and why. Confirmation creates one immutable outbox row per recipient with its own idempotency key. Dispatch claims and rechecks each recipient/page/owner separately immediately before submission. After sending, Message reports sent, delivered, failed and unknown counts. Sent means provider acceptance. Delivered counts only recipients whose saved provider ID later reports delivery through the existing reconciliation; acceptance alone is never labelled delivered, and nothing is labelled read. Ambiguous retries keep the original payload and idempotency key. Message is disabled until verified sender configuration is complete, and Chat cannot prepare or confirm it.

Why: Today's one-recipient rule blocks a batch send, and a "reached N" count would claim delivery the provider never confirmed.

#### Invite (new contract)

Current wording: none.

Proposed: Invite (`#event/:id/invite`) is a native reviewed action. The host chooses exact recipients; the review shows each recipient, the content and the timing before confirmation. Each invitation carries its own 256-bit capability, stored only as a hash, that lets its holder accept or decline that invitation. Accepting goes through the same capacity lock, waitlist and canonical request replay as public registration. An invitation never admits a guest, never promotes from the waitlist and never reveals other guests. Sending uses the same verified-sender gate, outbox and per-recipient recheck as Message. Chat cannot prepare or confirm invitations.

Why: Invite adds a new outbound write and a new public capability, so it needs the same guarantees as RSVP links and receipt email.

### Poster, Chat and voice placement

#### Canvas becomes Poster

> Canvas shows exactly one centered complete poster, including during transitions.

> Keep a compact top bar, slim persistent bottom composer, quiet operational rows and a single centered Canvas poster.

> Canvas's pager opens a complete-poster chooser.

Proposed: Poster (`#event/:id/poster`, opened from the poster on the event page) shows exactly one centered complete poster, including during transitions. Keep a compact top bar, a slim bottom composer on host event screens, quiet operational rows and a single centered poster on Poster. Poster's pager opens a complete-poster chooser.

Why: The screen is renamed and opened from the event page; its single-poster behaviour is unchanged.

#### Composer scope

> One continuous event conversation and its composer span all screens.

Proposed: One continuous event conversation spans all of an event's screens. Its composer sits at the bottom of every host event screen. Home, Inbox and Settings have no composer.

Why: The composer belongs to an event, and the top-level screens have no event to talk about.

#### Chat as a sheet and the Running panel

> Running tools, subagents and reviews that are off screen in Chat or on another screen appear in a top-right Running panel (T3 Code's agent-list layout), joining and leaving row by row; a row returns to Chat at that row, and phones start it as a compact pill.

Proposed: Chat opens as a sheet over the current event screen (`?chat=open` on any event hash): a 440px right-side sheet above 640px and full height on phones. Send or the conversation icon at the composer's left opens it; closing returns to the same screen and scroll position. Running tools, subagents and reviews that are off screen in the sheet or running while it is closed appear in a top-right Running panel (T3 Code's agent-list layout), joining and leaving row by row; a row opens the Chat sheet at that row, and phones start it as a compact pill.

Why: Chat stops being a screen, so the panel must open the sheet instead.

#### Ordinary agent actions never navigate

> Ordinary agent actions never navigate automatically; an explicit spoken request to open a screen or subview uses the bounded navigation-only lane, including during native work.

Proposed: Ordinary agent actions never navigate automatically and never open or close the Chat sheet. Opening the sheet with Send is the organizer's own action. An explicit written or spoken request to open a place uses the bounded navigation-only lane, including during native work. The lane's destination registry lists the event page, Poster, Share, Invite, Message, Guests (List, Scan), Plan views, Manage rows, Home, Inbox views and Settings sections. Opening Share, Invite or Message by navigation never prepares, confirms or sends anything.

Why: The destination set changes, and the sheet must not become a way for the agent to move the organizer.

#### Active voice on Overview

> Active voice controls remain visible on Overview.

Proposed: Active voice controls remain visible on the event page and on every host event screen. The orb replaces the composer on the current screen.

Why: The event page replaces Overview as the place voice must stay visible.

#### Voice across screens

> Event changes/close release audio; tab changes preserve it.

Proposed: Event changes/close release audio; moving between an event's screens and opening or closing the Chat sheet preserve it.

Why: There are no tabs; screen and sheet changes inside one event take their place.

#### Empty Chat starters

> Empty Chat starters only fill/focus the composer until Send.

Proposed: Empty Chat sheet starters only fill/focus the composer until Send.

Why: Starters now appear inside the sheet; their no-submit rule stays.

#### Chat authority over new tools

> Use only the advertised typed native adapters: workspace/library reads and management, event facts/lifecycle, Plan, guests/admissions, registration/ticketing, free orders, organizer pages/collections, reports, poster generation/utilities, Share, Monitoring, public web research, the configured human call action and appearance/keybinds.

Proposed: Use only the advertised typed native adapters: workspace/library reads and management, event facts/lifecycle, Plan, guests/admissions, registration/ticketing, free orders, organizer pages/collections, reports, poster generation/utilities, Share, post metrics and Inbox (the former Monitoring adapter), public web research, the configured human call action and appearance/keybinds. Create, Invite and Message add no Chat or voice authority: Chat and voice cannot prepare, confirm or send invitations or messages.

Why: The new outbound tools must not inherit authority through the Chat surface they sit next to.

### Settings, Inbox and Monitoring

#### Monitoring screen

> Monitoring contains post metrics, Inbox and Contacts.

Proposed: Manage → Posts contains the event's delivery history and post metrics. Inbox (`#inbox`) is top level and contains Messages, Activity and Contacts. Activity holds notifications, needs-attention rows and the publishing calendar (`&layout=calendar`).

Why: Monitoring is split between the event's Manage list and an account-level Inbox.

#### Monitoring and Inbox filtering

> Inbox search explicitly covers loaded names/previews; earlier searches use only an existing provider cursor. Monitoring filters owner/event/account/search before pagination.

Proposed: Inbox → Messages search explicitly covers loaded names/previews; earlier searches use only an existing provider cursor. Manage → Posts and Inbox → Activity filter owner/event/account/search before pagination.

Why: The filtering rule follows the content to its new places.

#### Overview attention rows and the notification bell

> Overview attention rows use real platform icons, concise item/account identity and distinct connection/warning/unconfirmed symbols; full status and errors remain in tooltips and the native detail route.

> Connection-alert and bell-notification dismissals retain their authenticated-session lifetime. The bell also offers Clear all.

Proposed: Inbox → Activity needs-attention rows use real platform icons, concise item/account identity and distinct connection/warning/unconfirmed symbols; full status and errors remain in tooltips and the native detail route. Connection-alert and notification dismissals retain their authenticated-session lifetime. Activity also offers Clear all for notifications. The Inbox icon in the top bar shows an orange unread dot, never a count. An event's own delivery problem also shows on its Home row and its event page status line in orange ink.

Why: Overview and the bell are removed, and Activity becomes the one place for alerts.

#### Settings sections

> Settings separates Account (including Security), Appearance, Keybinds, disabled Automation, and Archived events.

Proposed: Settings separates Account (including Security), Organizations (branding, teams, connected-account defaults, public organizer page, payments and saved places per organization), Connected accounts, Appearance, Keybinds, disabled Automation, and Archived events. The profile picture in the top bar opens Settings.

Why: Organization management and connected accounts move from event screens and dialogs into Settings.

### Access and accounts

#### Host sign-up (deferred: sign-up stays closed)

> Only the two seeded accounts have access; Settings may transfer an existing account to a verified new email after reauthentication, keeping its internal owner ID. Never turn this into open registration.

Proposed: A new host account is created only through the approved sign-up flow: WorkOS authentication with a verified email, a newly bound WorkOS ID and an enabled `studio_users` row created atomically with its own owner ID. A new account owns nothing until it creates an organization. Existing data still belongs to `irsal-owner`, and the separate team workspace is preserved. Settings may transfer an existing account to a verified new email after reauthentication, keeping its internal owner ID. Missing auth configuration still never opens access.

Why: Host sign-up reverses the closed-access rule, so the replacement must keep every per-account isolation guarantee.

#### Guest sign-in and attended events on Home (deferred: not part of this build)

> Every studio API requires WorkOS authentication and an enabled `studio_users` account with its exact current verified email and bound WorkOS ID.

Proposed: Every studio API requires WorkOS authentication and an enabled `studio_users` account with its exact current verified email and bound WorkOS ID. Guest email-code sign-in creates a separate guest session that is never a `studio_users` account and has no studio API access. A guest session lists only the events whose registrations, orders or invitations match its verified email, and shows only their reviewed public snapshots and that guest's own tickets. It never exposes another guest, private event state or host tools. Home shows attended events for a host only when that host's verified email matches. Private confirmation capabilities keep working without sign-in.

Why: A guest Home list adds a second kind of signed-in person, which must not widen studio access.

### Contracts that stay unchanged

- Chat and voice safety: topic scope, Luna low/Fast, typed adapters only, exact native review for destructive, admission, publication and external writes, no model-created consent, three read-only children, append-only history, archived-event limits, spoken stop and the navigation-only lane's read-only nature.
- Poster generation: Runware Sunburst, the Astra commission, durable jobs and queue, one image request per accepted request, the 12-poster limit, explicit additional sizes, complete images and fresh-concept rules.
- Share: eight platforms, separate account choices, account-default resolution, per-post review, S/Share/X, receipts, replay and the 23-hour window.
- Payments: each organizer's Stripe Standard account, integer price snapshots, atomic holds, signed webhooks and native refund review.
- Security and storage: WorkOS gating, owner scoping, R2 ownership checks, CSP nonces, browser bundle rules, migrations and runtime privileges, and account deletion.
- Planning, guests, ticketing, discounts, series, sessions, hubs and copying: their stores, revisions, locks, canonical replays and public capability rules.
- Visual tokens: the button decision table, palette, control geometry, type scale, loading rules and reduced motion.

## 5. Decisions

Decided on 30 October 2026, under the owner's instruction to proceed without questions. Each item below keeps its options and reasoning for the record.

| Decision | Outcome |
| --- | --- |
| 5.1 Guest email-code sign-in | Deferred. Not part of this build. Home lists hosted events only; guests reach their ticket through the private confirmation link. |
| 5.2 Poster tint | No tint. Pages stay on the Studio neutrals. |
| 5.3 Discover | Deferred. `/events` stays public and unchanged; there is no Discover destination in the app. |
| 5.4 Host sign-up | Stays closed to the two approved accounts. |
| 5.5 Reversible calls | Kept: one sentence in Create also makes the poster; Publish happens inside Create; Inbox replaces the bell; a settled event's main button is Run it again; public event pages move to Inter. |
| Inbox badge | The Inbox icon shows an orange dot when something is unread, never a count. |
| Past rows on Home | A past event's Home row opens its event page. Its main button is Run it again, Reopen sits in its More menu, and the row has no Reopen arrow. |

Sections 4 "Host sign-up" and "Guest sign-in" stay as recorded proposals; neither changes AGENTS.md in this build.

### 5.1 Guest email-code sign-in

**What it unlocks.** A guest's Home list ("every event you host or attend"), My ticket on any device, and Invited rows. Without it, guests keep today's private confirmation link and the ticket page it opens. Hosts still see events they host on Home.

**Options.**
1. **No guest sign-in.** Home lists only hosted events. Guests reach their ticket through the confirmation link.
2. **Email-code sign-in for guests (recommended).** A guest enters their email and a 6-digit code (WorkOS Magic Auth). The session is a separate guest session, never a `studio_users` account, with no Studio API access. It lists only the registrations, orders and invitations that match the verified email.
3. **Full guest accounts** with profiles, following organizers and saved events.

**Recommendation: option 2, in phase 2.** It completes the "one event page for everyone" promise at the smallest cost, and the Studio allowlist stays as it is. It needs the verified email sender, which Message and Invite need anyway. Ship the event page first with option 1 behaviour, then add sign-in.

### 5.2 Poster tint

**Options.** Tint the event page from the poster's colours, or keep the neutral Studio surfaces.

**Recommendation: no tint.** The poster already carries the colour. A tinted page makes every screen look different, fights the orange action colour, and breaks the colour rule that colour only helps find what matters. It would also change today's public page styling. The neutral page lets each generated poster stand out on its own.

### 5.3 Discover

**Options.** Add a Discover tab now, add it later behind a threshold, or never.

**Recommendation: later, behind a threshold.** Today `/events` already lists explicitly public events. A Discover destination appears in the app only when there are at least 30 public upcoming events within 50 km of the viewer in the next 30 days. Until then an empty or thin map would make Irsal look small. Keep `/events` public and unchanged, and keep "unlisted" as the default visibility.

### 5.4 Host sign-up

**Options.**
1. **Closed (today).** Only the two seeded accounts can host.
2. **Invite-only sign-up (recommended next).** The owner issues single-use host invitations. Each creates a new isolated account with its own owner ID.
3. **Open sign-up** with usage limits.

**Recommendation: stay closed for this rebuild, then move to invite-only.** The redesign does not need new hosts to work. Every new host also adds paid poster generations (one Sunburst image per Create sentence), so invite-only keeps cost and abuse in check until usage limits and billing exist. Open sign-up should wait for the open-source work (`oss/publish-safety`, which moves the allowlist into configuration) and for per-account generation limits.

### 5.5 Decisions I made that you may want to change

- **Create makes the poster from the sentence.** One sentence submits one poster job, about one Sunburst image per new event. The alternative is to fill the page and leave Make poster for the host to press. I chose the first because a page with its poster is the moment that makes a host want to share.
- **Publish is inside Create.** The host reviews the filled page and publishes in one step, or saves a draft. The review is the existing native publication review, shown on the page itself.
- **Inbox replaces the bell.** Notifications and needs-attention rows join Inbox → Activity. The Inbox icon carries an unread dot.
- **No phone tab bar and no swipes.** The event page is the hub on phones too. Every destination is one tap from the event page or Manage.
- **Run it again** is the settled event's main button. It opens Copy event, because the strongest next step after a good event is the next one.
- **Public pages move to Inter,** matching the host page. Instrument Serif stops being the public display face.
- **Message and Invite are new capabilities.** They need batch email review, a migration and the verified sender. They come after the shell.

## 6. Build plan

Four workstreams. Workstream A goes first for two to three days and lands the route registry and the shell slots. Then B, C and D run in parallel. Each owns its files outright; a shared file has one owner, and the others change it only through the owner's slot contract. All four keep the backends, stores, migrations through `0029` and the API routes untouched unless the row says otherwise. The `share/post-attribution` thread owns migration `0030`, so Message takes `0031`.

Before starting, rebase on `main` after the open-source threads (`oss/publish-safety`, `oss/zero-credential-dev`) merge. Their fake providers and dev sign-in are what the browser checks below run on.

### A. Shell, routes and top-level screens (first)

- **Scope.**
  - The new route registry: the 51 kept keys plus `manage`, `invite`, `message`, `manage.discounts` and `manage.series`, with labels, aliases, canonical keys and `studioNavigationHref` taking `{eventId, organizationId, teamId}`.
  - `redirectLegacyStudioHash` and the boot gate words.
  - The desktop top bar and the phone headers.
  - Home, Inbox (Messages, Activity, Contacts) and Settings (grouped list, with Organizations and Connected accounts).
  - Removing the switcher, event sidebar, outer rail, phone bottom bar and swipe navigation.
  - The slot contract the other workstreams mount into: `EventPageSlot`, `ManageRowSlot`, `SheetSlot` and `ComposerSlot`.
- **Owns.**
  - Routes: `lib/studio-navigation.ts`, `lib/studio-voice-navigation.ts`, `hooks/use-studio-page.ts`, `lib/home-route.ts`.
  - Shell: `components/studio/main.tsx` (shell and routing only), `components/studio/studio-switcher.tsx` (deleted), `components/studio/event-navigation.tsx` (becomes Home), `components/studio/studio-overview.tsx` (Home and Inbox Activity), `components/studio/event-settings.tsx`, `components/studio/organization-manager.tsx` (mounting only).
  - Styles: `app/studio-phone.css` and new `app/studio-home.css`.
- **Order.**
  1. Registry and redirect, with tests.
  2. Slots in `main.tsx`.
  3. Top bar and headers.
  4. Home.
  5. Inbox.
  6. Settings.
  7. Delete the old shell.
- **Verified by.**
  - A unit test that every one of the 51 keys and every legacy hash form in section 3 resolves to the listed new hash.
  - The voice-navigation tests, updated for the new labels and aliases, with every refusal case unchanged.
  - `npm run test:ui` cases for Home, Inbox and Settings at 320, 390, 768 and 1440 px in both themes.
  - The settled-row and attention-dismissal specs moved to Home and Inbox.
  - `npm run check:performance`, to keep the cold Studio entry under its budget.

### B. The event page, for guests and hosts

- **Scope.**
  - One event page template used by the public `/e/:slug` page and the host `#event/:id` page.
  - A pure state model that picks the status line and main button from the viewer and the moment.
  - The register sheet, You're in card and ticket page.
  - The host action row, the next Plan task row, View as guest, and the Publish sheet (today's publication review).
  - Run it again (today's Copy event dialog).
- **Owns.**
  - New: `components/event-page/` (template, status line, main button, next-task row, map block), `lib/event-page-state.ts` and its tests.
  - Public route: `app/e/[slug]/public-event-page.tsx` and `app/e/event-page.css`.
  - Ticket: `components/events/attendee-ticket.tsx` and `components/events/arrival-guide.tsx`.
- **Order.**
  1. `lib/event-page-state.ts` with a table test of every guest and host state in section 2.
  2. The template on the public route behind a flag.
  3. The host page mounted in `EventPageSlot`.
  4. The success cards.
  5. The ticket.
- **Verified by.**
  - The state-table test.
  - `npm run test:security` and the public RSVP route specs, proving that no private field reaches the guest view and that View as guest shows only the reviewed snapshot.
  - The public workflow, QR ticket and RSVP location specs moved to the new template.
  - Capacity and waitlist API tests on PGlite.
  - Screenshots at both widths checked against the minimal-ui list.

### C. Create, Chat sheet and Poster placement

- **Scope.**
  - The Create sheet with defaults shown as values and the one large field.
  - The sentence-to-page fill. It runs through the existing Luna dispatcher and typed adapters (event schedule and place, registration, `add_plan_items`, `generate_poster` in new-idea mode), with one image request at most.
  - The Chat sheet container and the host composer in `ComposerSlot`.
  - The Poster screen mounted from the event page.
  - The Running panel opening the sheet.
- **Owns.**
  - New: `components/studio/create-event.tsx` and `components/studio/chat-sheet.tsx`.
  - Composer: the container part of `components/studio/event-chat.tsx` (not its transcript), `components/studio/studio-voice.tsx` (placement only) and `components/studio/agent-run-activity.tsx` (open target only).
  - Poster: `components/studio/centered-canvas.tsx` (header and back only).
  - Agent: the Create instructions in `lib/studio-agent.ts`.
- **Order.**
  1. The Chat sheet and composer slot. This lets every screen talk to the assistant from day one.
  2. Create with manual fields.
  3. The sentence fill.
  4. The Poster mount.
- **Verified by.**
  - The existing Chat specs (single spinner, motion, running activity, fresh poster, poster context, Grok tools) passing with the sheet.
  - A new mocked-provider test proving that one sentence produces exactly one durable poster job and the listed native operations, and that empty input creates nothing.
  - The paid-call guard tests unchanged.
  - Screenshots of the fill sequence.
  - Voice-navigation tests for "open the poster" and "open chat".

### D. Guests, Manage, Message and Invite

- **Scope.**
  - Guests reduced to List and Scan, with the shared guest sheet, live counts and toasts.
  - Manage as one grouped list that mounts the existing tools (details, branding, tickets with registration, questions, page, discounts, orders, reports, posts, emails, sessions, hub, series, copy, settle, archive, delete).
  - Manage → Posts merging delivery history and metrics.
  - Message: a batch reviewed send, with migration `0031`, a store change and an API route.
  - Invite: invitation capabilities and email.
- **Owns.**
  - Screens: `components/studio/event-guests.tsx`, `components/studio/event-ticketing.tsx`, `components/studio/event-plan.tsx` (tabs only), `components/studio/event-monitoring.tsx` (Posts part) and new `components/studio/event-manage.tsx`.
  - Email: `components/studio/event-communications.tsx`, `lib/event-communication-store.ts` and `lib/event-email-dispatcher.ts`.
  - New: `db/postgres/0031_event_messages.sql`, `app/api/events/[id]/messages/` and `app/api/events/[id]/invitations/`.
- **Order.**
  1. Guests List and Scan.
  2. Manage, mounting the existing tools.
  3. Manage → Posts.
  4. Message.
  5. Invite, which depends on the verified sender and on the owner's decision 5.1 for invited guests' Home rows.
- **Verified by.**
  - The guest tools, readiness, QR, check-in, sessions, engagement and communications specs moved to the new places.
  - New API tests on PGlite: batch review expiry, per-recipient recheck, idempotent replay and cancellation, and the invitation capability accept and decline under capacity locks.
  - A test proving that "Send to N guests" equals the saved recipient set.
  - Screenshots of the climbing check-in count at both widths.
  - No real email sent: the provider is faked.

### After the four

- Update AGENTS.md with the approved wording from section 4, along with STUDIO-UI.md, EVENT-STUDIO.md, CHAT-AGENT.md and the landing replica.
- Guest email-code sign-in, if approved.
- Delete the legacy screens once their hashes redirect and their specs pass in the new places.

## 7. Prototype

`docs/redesign/prototype.html` is one static file. It uses Inter, the Studio neutrals, `#D93800` filled actions and the generated posters in `public/landing/` (Welcome Back Night and its square and landscape sizes, plus Championship Watch Party, Future of Work Speaker Series and Student Club Fair). It makes no API calls and is outside the app bundle. Open it in a browser from the repository so the poster paths resolve. A quiet bar above the frame jumps between scenes and switches Desktop, Phone and Dark. On the event page it also switches the host and guest states.

**The path it plays.**
1. Home.
2. Describe the event. Press the orange arrow, and the sample sentence fills the page and makes the poster.
3. Publish. "Event created" appears.
4. Share: three accounts, their post types, then one post at a time. "3 posts sent" appears with receipts that confirm.
5. The guest opens the link and taps Register.
6. You're in.
7. The ticket.
8. The event day page with its check-in count.
9. Scan: tap the camera, and the guest sheet opens. Check in, and the count climbs.
10. Manage.

The Chat sheet, Message and Poster open from the event page.

**Not built in the prototype.** More menus, Invite, Plan, Inbox, Settings, Manage's sub-screens and the Publish review for drafts (it publishes directly). The ticket's code is a drawing, not a scannable code. The fill takes three seconds; a real poster takes as long as the generation job.

### minimal-ui check

Each screen was captured at 1200 × 760 and 390 × 800 in light mode, and the event pages also in dark mode. The screenshots were checked against the seven-step list. They are kept out of the repository.

| Screen | Major thing | Primary action | Colour with a job | Findings and fixes |
| --- | --- | --- | --- | --- |
| Home | Event list | New event | New event; the Inbox unread dot; "Invited" | Fixed: a hosted event appeared before it was created. |
| Create | The new event page | Send arrow, then Publish | Fill arrow; new values in orange ink for a moment | Fixed: the placeholder was clipped, defaults looked like empty fields, Make poster looked active without input, and the desktop sheet had dead space. |
| Event created | Result | Share | Share | None. |
| Event page, host | The event | Share / Check in / Run it again | Main button; check-in progress; map pin | Fixed: the event-day row showed a stale task (it now shows the current run-of-show item) and the count spacing. Kept: Invite, Message and Manage as outlined buttons, per the button table. |
| Event page, guest | The event | Register / My ticket | Main button; status ink (orange, green, amber) | None. |
| Share | Where the post goes | Continue / Review / Share | Brand icons (required); Share | Fixed: the Instagram icon vanished after the first render (shared gradient ID), the account was hidden on phones, and "shared" was shown before receipts confirmed. |
| You're in | Result | View ticket | Green tick | None. |
| Ticket | The code | Directions | Map pin; Directions | None. |
| Guests, Scan | The camera | Check in (in the sheet) | Green "Guest checked in." | Fixed: a missing List icon and the count layout. |
| Manage | Grouped list | None (rows) | Red Delete text | None. Group names are section labels, not text above a title. |
| Chat sheet | The conversation | Send | Orange sent bubbles (contract) | Fixed: a duplicate conversation button inside the sheet's composer; the made poster is now shown inline. |

**Remaining findings for the build.**
- Share's X, Share and Schedule controls are icons only, as in today's Share. The Share arrow could be misread, so the build should test a one-word label on hover and focus.
- On a 390 × 800 phone, the main button sits just above the fold under the full-width poster. On shorter phones the build should cap the poster height so the main button stays visible without scrolling.
