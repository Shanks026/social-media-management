# Tercero

Tercero is where a social media agency runs its client work end to end: winning clients, producing and approving deliverables, and billing for them.

## Workspace & people

**Workspace**:
One agency's tenant in Tercero: its owner, members, clients and all their data.
_Avoid_: Agency (as a data boundary), organization, account, tenant

**Owner**:
The person who created the workspace and holds ultimate control over it, including its Plan.
_Avoid_: Admin (Owner is a distinct role), agency user

**Member**:
Anyone who belongs to a workspace, including the Owner.
_Avoid_: User, teammate, staff

**Role**:
The permission level a Member holds in a workspace: Owner, Admin or Member.
_Avoid_: System role, access level

**Job title**:
A descriptive label for what a Member does (e.g. Designer, Copywriter). It grants no permissions.
_Avoid_: Job role, functional role

**Invite link**:
A link that lets someone join a workspace with a preset Role.
_Avoid_: Invitation, join token

**Plan**:
The Tercero tier a workspace pays for (Trial, Ignite, Velocity, Quantum), which decides the features and limits it gets.
_Avoid_: Subscription, tier, package

**Agency plan**:
A workspace's own record of its Plan: the tier, its limits and feature flags (which a Superadmin may override), its trial and subscription dates, and any scheduled deletion. Only Tercero changes it, never the workspace.
_Avoid_: Subscription, Plan (the tier itself)

**Plan limit**:
The most of something a Plan allows a workspace: Clients, Team seats, storage, active Proposals or Campaigns. Unlimited on some Plans.
_Avoid_: Quota, cap, allowance

**Locked workspace**:
A workspace whose trial or subscription has ended. Its Members can still see and export its data but can't change anything until the Plan is renewed.
_Avoid_: Expired workspace, suspended, frozen

**Agency profile**:
What a workspace says about its agency: name, logos, contact details, the invoice signatory, its Workspace currency and Workspace locale. The Owner edits it; Admins, Members and a Superadmin do not.
_Avoid_: Agency settings, branding (as a record), subscription

## Clients & sales

**Client**:
A business the agency does work for.
_Avoid_: Customer, account, brand

**Internal client**:
The agency itself, represented as a Client so it can manage its own deliverables, campaigns and costs like any other.
_Avoid_: Internal account, internal workspace, my organization

**Client realm**:
Everything about one Client, opened from the Clients list: its own sidebar of sections (Overview, Deliverables, Tasks, Campaigns, Calendar, Proposals, Billing, Documents, Settings) in place of the workspace-wide navigation. The Internal client has one too.
_Avoid_: Client profile, client page, client workspace

**Prospect**:
A potential Client the agency is pursuing but hasn't won yet.
_Avoid_: Lead, opportunity

**Outreach**:
A recorded contact attempt with a Prospect, on a channel such as WhatsApp, email or a call.
_Avoid_: Activity (when meaning a contact attempt), touchpoint

**Discovery call**:
The stage where a call with a Prospect has been booked to learn their needs before a Proposal.
_Avoid_: Demo, demo call

**Proposal**:
An offer of work sent to a Client or Prospect, which they can accept, decline or ask to change.
_Avoid_: Quote, pitch, estimate

**Client tier**:
How important a Client is to the agency (for example Basic, Pro, VIP), from a list each workspace edits. The Internal client has its own fixed tier.
_Avoid_: Tier (alone; that means the Plan), level, segment

**Engagement type**:
The commercial shape of the relationship with a Client: monthly retainer, project-based, campaign-based, one-off or advisory.
_Avoid_: Client type, contract type

**Retainer**:
An engagement where a Client pays a recurring fee for ongoing work.
_Avoid_: Subscription, client plan

## Deliverables

**Deliverable**:
A unit of work the agency produces for a Client, such as a social post, a design or a document.
_Avoid_: Post (as the general term), content, asset, piece

**Social deliverable**:
A Deliverable that is scheduled to go live on one or more social platforms.
_Avoid_: Post (prefer this term when the social nature matters)

**Version**:
One immutable snapshot of a Deliverable's content. A Deliverable always has a current Version.
_Avoid_: Revision (as a noun), draft (as a noun for a copy), iteration

**Revise**:
To create the next Version of a Deliverable after feedback.
_Avoid_: Edit (for locked versions), redo

**Internal review**:
The agency-side check where an Admin or Owner approves a Member's Deliverable, or asks for changes, before the client sees it.
_Avoid_: Internal approval, submission review

**Client approval**:
The Client's decision to approve a Deliverable or ask for revisions, made through a review link.
_Avoid_: Client review, sign-off

**Review link**:
A link that lets a Client view one Deliverable, or every Deliverable in a Campaign, and give their Client approval decision without logging in. Only an Owner or Admin can share one.
_Avoid_: Share link, share token, approval link

**Published**:
The end state of a Social deliverable: it is live on its platforms. It is _partially published_ while only some platforms are live.
_Avoid_: Posted, live, delivered

**Delivered**:
The end state of a non-social Deliverable: it has been handed over to the Client.
_Avoid_: Completed, published, done

**Campaign**:
A named initiative for one Client that groups related Deliverables, usually with a budget and a time frame.
_Avoid_: Project, initiative, batch

## Internal work

**Task**:
An internal piece of work assigned to a Member, optionally tied to a Client, a Campaign or Deliverables.
_Avoid_: Todo, to-do, reminder, note (for a work item)

**Note**:
A free-form document the agency writes for itself, such as an SOP, a brief or client context.
_Avoid_: Task, memo, doc

**Meeting**:
A scheduled call or session, usually with a Client.
_Avoid_: Event, appointment

**Comment**:
A message attached to a Deliverable, Campaign or Task.
_Avoid_: Note, reply, feedback (outside Client approval)

**Chat**:
Real-time messaging between Members: one shared workspace channel plus one-to-one direct messages.
_Avoid_: Messages, inbox, comments

## Money

**Workspace currency**:
The one currency all of a workspace's money is recorded and shown in. The Owner chooses it; changing it relabels amounts, it never converts them. Tercero's own prices to the agency are not in it.
_Avoid_: Default currency, base currency

**Workspace locale**:
How a workspace's numbers and money are written (digit grouping, decimal mark, compact forms such as lakh and crore). Dates are unaffected. Shown as "Number format".
_Avoid_: Region, language

**Invoice**:
A request for payment sent to a Client.
_Avoid_: Bill

**Recurring invoice**:
A template that produces Invoices for a Client on a regular cycle, typically to bill a Retainer.
_Avoid_: Subscription, recurring template

**Transaction**:
A recorded movement of money in or out of the agency.
_Avoid_: Payment (as the general term), entry

**Expense**:
Money the agency spends.
_Avoid_: Cost, outgoing

**Recurring expense**:
An Expense the agency pays on a regular cycle, such as a software tool.
_Avoid_: Subscription, recurring bill

## Vocabularies

**Vocabulary**:
A list of choices a workspace edits for itself, such as its expense categories, Deliverable types, industries or Client tiers.
_Avoid_: Dropdown, options, lookup, picklist

**Vocabulary value**:
One choice in a Vocabulary. It has a Key that never changes and a Label the workspace can rename; one still in use is archived, never deleted.
_Avoid_: Option, item, entry

**Key**:
The permanent identifier of a Vocabulary value, stored on records and read by reports and MCP clients.
_Avoid_: Code, slug, id

**Label**:
The name a workspace shows for a Vocabulary value; renaming it changes nothing stored on records.
_Avoid_: Display name, title

**Anchor**:
The fixed meaning Tercero gives a Vocabulary value so its behaviour stays predictable, such as a finance category being income or expense, or a Stage counting as won.
_Avoid_: Kind (when meaning the anchor), category, base type

**System value**:
A Vocabulary value Tercero itself depends on, which a workspace can't archive (for example the Internal industry, the Other finance category, or the Proposal sent stage).
_Avoid_: Default value, built-in

**Stage**:
Where a Prospect stands in the agency's pipeline. Each workspace arranges its own stages around the system stages that Proposals move a Prospect to (Proposal sent, Changes requested, Proposal accepted, Won, Lost).
_Avoid_: Prospect status, pipeline step

**Custom field**:
A field a workspace adds to its Clients, Prospects or Deliverables beyond the ones Tercero provides, such as a contract renewal date or a brief link.
_Avoid_: Custom property, attribute, extra field

## Connected apps

**Connected app**:
An outside AI app (Claude, ChatGPT, an agent) that a Member has allowed to act in Tercero on their behalf, with only what their Role allows.
_Avoid_: Integration, OAuth client (outside technical docs), connector, bot

**Grant**:
A Member's approval of one Connected app, naming the Scopes it may use. It lasts until the Member revokes it.
_Avoid_: Authorization, consent, connection, token

**Scope**:
One kind of power a Grant gives a Connected app: read, write, finance, outbound (anything that emails or reaches a Client) or destructive (archive, void, delete).
_Avoid_: Permission (that is a Role's), capability

**Confirmation**:
A second step a Connected app must take before an outbound or destructive action happens: it is shown exactly what will happen and must repeat the request to carry it out.
_Avoid_: Approval (that is a Client's decision), consent

**MCP tool**:
One action Tercero offers to Connected apps, named for what the agency wants done (send a Deliverable for Client approval), not for the data it touches.
_Avoid_: Endpoint, function, command

## Running Tercero

**Superadmin**:
The Tercero operator: a Member whose system role is `superadmin`. A Superadmin can reach every workspace, but only through the Admin portal.
_Avoid_: Admin (that is a workspace Role), super user

**Admin portal**:
Tercero's separate operator app (`Shanks026/admin-tercero`), used only by the Superadmin. Its own data lives in the database's `admin` schema.
_Avoid_: Admin console, admin panel, back office

**Admin prospect**:
An agency that Tercero itself is pursuing as a customer, tracked in the Admin portal. Not a workspace's Prospect.
_Avoid_: Lead, Prospect (on its own)
