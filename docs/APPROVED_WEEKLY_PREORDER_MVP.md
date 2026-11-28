# Batch & Batter Cookie Co. — Approved Weekly Preorder MVP Redesign

## 1. Executive business decision

I am officially changing Batch & Batter from a limited-inventory cookie Drop business to a weekly, prepaid, made-to-order cookie bakery.

This document supersedes the previous inventory-based business requirements and development roadmap.

My objective is to simplify the website, reduce ongoing maintenance, preserve useful completed work, and accelerate the launch of Batch & Batter.

Stop pursuing the previous inventory-reservation architecture as the intended customer ordering model.

## 2. Bakery operating environment

Batch & Batter will initially operate from my apartment kitchen.

My equipment and production setup:

- One standard residential oven.
- Stand mixer.
- Baking sheets.
- Cooling racks will be purchased.
- Six-ounce thick gourmet cookies.
- Approximately six or more hours available for Thursday production.
- Willingness to prepare, refrigerate or freeze dough earlier in the week based on paid orders.

The website must support the needs of a small, independently operated bakery.

Do not design the MVP around enterprise-scale commerce or unnecessary infrastructure.

## 3. Approved weekly schedule

### Monday — Weekly menu release

I will select approximately 3–5 cookie flavors and publish the weekly menu.

Each cookie will have:

- Name.
- Description.
- Ingredients.
- Allergen information.
- Product photography.
- Selling price.
- Six-ounce size information.

The administrator should not enter inventory quantities for individual flavors.

Allow the administrator to configure the Monday opening time.

### Monday through Wednesday — Preorders

Customers may browse the weekly menu, select cookie quantities, choose a pickup date and complete payment online.

Customers do not need accounts to purchase.

There will be no shopping-bag reservation or eight-minute checkout countdown.

Adding cookies to a shopping bag does not reserve cookies or production capacity.

Customers can return to their shopping bag during the same weekly ordering period.

Server-side validation must ensure that the selected menu, prices, quantities, pickup date and ordering eligibility remain valid before payment.

Expired shopping bags must not silently transfer to the following week's menu.

### Wednesday — Ordering deadline

The ordering deadline is Wednesday at 9:00 PM Denver local time.

Use the `America/Denver` time zone to account for daylight saving time.

Enforce the deadline on the server.

Only qualifying paid orders completed within the applicable ordering window should be included in production.

Define and test handling of delayed Stripe webhooks, payments initiated shortly before closing, payments completing after the deadline, and uncertain payment outcomes.

Do not silently retain customer payments for orders that will not be fulfilled.

### Thursday — Production

I will use the administrator dashboard to determine the quantities of each flavor required.

I may prepare dough throughout the week based on confirmed paid orders.

The production report must therefore be available throughout the ordering period and not only after Wednesday's deadline.

Thursday will primarily be dedicated to remaining preparation, baking, cooling, packaging and labeling.

### Friday and Saturday — Customer pickup

Customers select Friday or Saturday during checkout.

I will configure a pickup window for each day.

Customers select the date rather than individual appointment times.

Preserve order confirmation, pickup instructions and administrator fulfillment controls.

## 4. Approved production capacity

The initial weekly production capacity is **96 cookies total across all flavors**.

This is a weekly aggregate production limit, not individual Product inventory.

For example, if customers purchase:

- 40 chocolate chip cookies.
- 24 cookies and cream cookies.
- 20 salted caramel cookies.
- 12 lemon sugar cookies.

The weekly capacity of 96 has been reached.

There are no individual flavor limits.

There is no fixed per-customer purchase limit, other than the remaining weekly capacity.

Do not retain the previous 12-cookie purchase limit.

### Adjustable capacity

Provide an administrator-controlled weekly production limit.

Default to 96 cookies initially.

Remember the previous week's limit as the suggested default when preparing the next weekly menu.

Allow me to increase capacity during an open ordering period if I determine that additional orders are manageable.

Do not allow capacity to be reduced below existing paid and unresolved payment commitments.

Do not hardcode 96 into the financial or ordering architecture.

### Automatic capacity control

Automatically prevent new purchases when insufficient weekly production capacity remains.

Use the simplest reliable server-side mechanism that prevents concurrent payments from exceeding the weekly capacity.

The intended behavior is:

- Shopping bags do not reserve capacity.
- Capacity is accounted for only when payment begins.
- Confirmed paid quantities count toward weekly capacity.
- Unresolved payment attempts must be accounted for to prevent overcommitment.
- Definitively failed, canceled or expired payment attempts release their capacity safely.
- Retries and duplicate payment requests must not count the same cookies more than once.
- Do not release a payment commitment while its financial outcome remains uncertain.

Use atomic conditional operations and payment idempotency.

Do not reintroduce the previous per-flavor inventory reservation architecture.

No customer-facing countdown is required.

If a customer requests more cookies than the remaining capacity, explain that the requested quantity is unavailable and allow them to adjust their shopping bag.

### Capacity warning

Display an administrator warning when weekly commitments reach 80% of capacity.

Show:

- Total weekly capacity.
- Paid cookie quantities.
- Quantities associated with payments in progress.
- Remaining capacity.
- Percentage of capacity committed.

A dashboard warning is sufficient for the MVP. Reuse existing owner notification capabilities if doing so is straightforward, but do not introduce a new notification service solely for this feature.

### Manual pause and resume

Provide a clearly visible administrator button:

"Pause accepting orders"

When paused, display:

"Resume accepting orders"

Manual pause must prevent new payment initiation while preserving existing paid orders and safely resolving previously initiated payments.

Increasing the capacity must not override a manual pause.

Resuming orders must not override the Wednesday deadline.

If capacity becomes available again before the deadline, ordering may reopen automatically unless manually paused.

## 5. Approved customer-facing UI/UX

The visual design direction is premium, minimalist, warm and approachable.

Use:

- Warm ivory or off-white backgrounds.
- Dark chocolate-brown typography and primary buttons.
- Generous whitespace.
- Large, beautiful cookie photography.
- Clean typography.
- Minimal visual clutter.
- Mobile-first responsive design.
- Accessible controls and readable contrast.

Retain the Batch & Batter wordmark and COOKIE CO. descriptor.

### Weekly storefront

The principal heading should be:

"This week's batch."

Supporting tagline:

"Freshly baked. Made to order."

Clearly display:

"Order by Wednesday at 9 PM"

"Pickup Friday & Saturday"

Adjust these statements when necessary to reflect the actual menu schedule.

Each cookie listing should include its photograph, name, description, six-ounce size, price, and simple plus/minus quantity controls.

Provide a shopping bag icon and a prominent:

"View bag & checkout"

Use the simplest possible purchase experience:

Weekly menu → Shopping bag → Pickup and contact details → Payment → Confirmation.

Do not display internal weekly capacity numbers to customers.

### Approved capacity-reached experience

Preserve the following exact customer-facing wording for the fully booked state:

**Our ovens are fully booked.**

You've kept us busy! We've reached our baking capacity for this week's batch.

A fresh selection of cookies arrives Monday. We'll see you then.

Button:

"View this week's flavors"

This wording and visual presentation are specifically approved by the owner.

Use warm minimalist styling and a beautiful close-up cookie photograph.

The weekly flavors should remain browsable, but new purchases must be unavailable.

If capacity is temporarily occupied by unresolved payments, communicate that availability may change rather than inaccurately promising that the entire week is permanently booked.

Distinguish capacity reached, manual pause and ordering deadline states.

## 6. Approved administrator dashboard

Design the dashboard as an intuitive bakery management tool.

Use five primary navigation sections:

- Overview
- Products
- Weekly Menu
- Production
- Orders

Keep the existing minimalist design language and accepted authentication.

### Overview

Display:

- Current weekly ordering status.
- Ordering deadline.
- Total paid orders.
- Cookie sales revenue.
- Cookies ordered.
- Remaining weekly production capacity.
- Capacity progress bar.
- Editable weekly capacity.
- Manual pause and resume button.
- Capacity warning.
- Production summary by flavor.
- Upcoming Friday and Saturday pickup summaries.

### Products

Allow creation and editing of reusable cookie Products.

Include:

- Name.
- Description.
- Ingredients.
- Allergens.
- Product photography.
- Appropriate status information.

Reuse the accepted dedicated shared Product writer and its integrity safeguards.

Associate photography with the actual shared Product identity.

Do not confuse isolated Photography test records with real shared Products.

### Weekly Menu

Allow me to:

- Select 3–5 cookie flavors.
- Set each flavor's selling price.
- Set the Monday ordering opening time.
- Configure the Wednesday deadline.
- Configure Friday and Saturday pickup windows.
- Set weekly production capacity.
- Preview the menu.
- Publish the menu.
- Pause and resume ordering.

Do not require individual flavor inventory quantities.

Prefer adapting the existing Drop model internally if that minimizes engineering work and preserves safety.

Customer-facing terminology should use weekly menus and preorders.

### Production

Provide a live production report based on qualifying paid orders.

Show:

- Total paid orders.
- Total cookies required.
- Required quantity for each flavor.
- Flavor quantities organized by pickup day.
- Total Friday cookies.
- Total Saturday cookies.
- Number of pickup orders for each day.
- Sales, taxes, fees and refunds where applicable.

Exclude failed, unpaid, canceled and fully refunded orders.

Handle partial cancellations and refunds consistently so production quantities reflect fulfillment obligations.

Make unresolved payment or fulfillment exceptions visible.

Do not automatically reopen capacity for canceled or refunded cookies if doing so would conflict with production commitments or the ordering deadline. Establish a clear rule and present any business decision that is genuinely needed.

Provide a simple printable production list or CSV export if practical.

Generate this report from authoritative paid-order records without introducing unnecessary scheduled infrastructure.

### Orders

Provide an individual order list containing:

- Customer name.
- Order reference.
- Contact information.
- Cookie flavors and quantities.
- Pickup date and window.
- Payment status.
- Fulfillment status.
- Mark as collected control.

Preserve order confirmation and customer pickup instructions.

## 7. Remove obsolete complexity

The following are no longer required for the new preorder workflow:

- Individual Product inventory.
- Per-flavor available quantities.
- Eight-minute checkout countdown.
- Shopping-bag reservations.
- Reservation acquisition when adding cookies to a cart.
- Competing-cart stock allocation.
- Per-flavor inventory reconciliation.
- Inventory-based waitlists.
- Inventory fairness purchase limits.
- Sold-out behavior based on individual Product stock.
- Unnecessary inventory-based Drop lifecycle complexity.

Inspect the actual project to identify which APIs, Lambda functions, queues, scheduled workers, database models, frontend components and IAM permissions can eventually be retired.

Do not immediately delete or disable existing deployed infrastructure.

First reconcile existing obligations, preserve historical data, understand dependencies, and verify the new preorder workflow.

Legacy infrastructure retirement must occur separately after the new workflow has been accepted.

## 8. Preserve existing completed work

Do not restart the entire website from scratch.

Preserve and reuse existing accepted functionality wherever practical:

- Batch & Batter branding.
- Public storefront.
- Administrator dashboard.
- Cognito authentication.
- Confirmed GlobalSignOut.
- Dedicated shared Product writer.
- Product identity and slug integrity.
- Product photography upload and processing.
- Stripe integration.
- Authoritative checkout pricing.
- Payment idempotency.
- Settlement safeguards.
- Order confirmation.
- Guest order access.
- Pickup and fulfillment workflows.
- AWS hosting.
- Relevant automated tests.

Inspect the current repository and deployed state before choosing the implementation strategy.

Do not assume older milestone references necessarily represent the latest deployment.

The protected legacy workspace remains off-limits.

## 9. Payment and financial safeguards

The simplified model must retain:

- Server-authoritative prices and totals.
- Accurate tax and fee treatment.
- Payment security.
- Duplicate-charge prevention.
- Duplicate-order prevention.
- Immutable paid-order details.
- Payment reconciliation.
- Correct refund and cancellation behavior.
- Accurate production commitments.
- Customer confirmation.

Review the outstanding hosted duplicate-activation acceptance against the revised preorder model.

Replace obsolete inventory-specific criteria where appropriate, but retain and verify financial idempotency and duplicate-charge prevention.

If the existing payment or settlement contracts depend on inventory reservations, determine the smallest safe compatible change.

Do not bypass financial protections to simplify development.

Use Stripe test mode during acceptance.

Real customer payments remain unauthorized until separately approved.

## 10. Implementation strategy

Act as my lead software engineer and technical project manager.

First inspect:

- Current repository.
- Local worktrees.
- Accepted deployment artifacts.
- Existing AWS architecture.
- Relevant project documentation.
- Existing financial contracts.
- Current shared Product and photography implementations.

Then determine the simplest safe implementation strategy.

Compare adapting the existing ordering workflow with implementing a narrowly scoped replacement preorder workflow.

Prefer the approach that reduces development effort, maintenance, operational complexity and financial risk.

Avoid broad rewrites, unnecessary refactoring and new infrastructure unless justified by a demonstrated need.

You may begin local implementation, testing and documentation within an isolated development workspace without requesting approval for routine engineering decisions.

## 11. Authorization boundaries

Preserve the existing accepted website and infrastructure as the recovery baseline.

Obtain separate authorization before:

- AWS mutations.
- Frontend or backend deployments.
- Live business-data changes.
- Disabling or deleting infrastructure.
- Live Cognito configuration changes.
- Payment configuration changes.
- Real customer payment acceptance.
- Publishing customer-facing menus.

Do not ask me to relay messages between separate AI conversations.

Do not request approval for every routine local engineering decision.

Only involve me when a genuine security, financial, operational, business or deployment decision is required.

Before commercial launch, identify any outstanding home-bakery eligibility, apartment pickup permissions, labeling, food safety, allergen and tax requirements that need owner verification.

## 12. Revised MVP acceptance criteria

The website is ready for launch when I can:

1. Create and edit real cookie Products.
2. Associate photographs with those Products.
3. Select 3–5 flavors for the weekly menu.
4. Configure prices and Friday/Saturday pickup windows.
5. Set the initial weekly production limit to 96 cookies.
6. Publish the weekly menu.
7. Browse the menu on desktop and mobile.
8. Add cookies to a shopping bag without reserving inventory.
9. Complete a controlled Stripe test-mode purchase.
10. Receive the correct order confirmation.
11. Verify the weekly capacity cannot be exceeded by concurrent purchases.
12. Automatically stop ordering at capacity.
13. Display the approved "Our ovens are fully booked" experience.
14. Manually pause and resume new orders.
15. Automatically stop accepting new orders Wednesday at 9 PM Denver time.
16. View a continuously updated production report.
17. View individual Friday and Saturday pickup orders.
18. Mark a test order as collected.

Verify that duplicate requests cannot create duplicate charges, duplicate orders or duplicate capacity commitments.

Verify that the production report agrees with authoritative paid-order records.

## 13. Immediate assignment

Stop advancing the obsolete limited-inventory roadmap.

Document these approved requirements as the new authoritative MVP specification.

Inspect the actual current project and identify:

- Existing components we can preserve.
- Components we need to modify.
- Components that are no longer necessary.
- The simplest safe aggregate capacity mechanism.
- Required financial compatibility changes.
- The shortest critical path to launch.

Begin local implementation of the highest-priority changes that do not require further owner decisions.

Do not spend multiple milestones repeatedly reviewing the same architecture.

Report:

A. Revised implementation strategy.

B. Existing functionality retained.

C. Complexity and infrastructure that can eventually be eliminated.

D. Local implementation progress.

E. Test and validation results.

F. Remaining launch-critical decisions.

G. Expected maintenance and cost implications.

H. The next specific authorization required, if any.

**Our objective is to launch a beautiful, simple, reliable bakery website that enables me to sell cookies, know exactly what to bake, and fulfill prepaid customer orders every week.**

The initial 96-cookie weekly capacity, automatic capacity pause, manual pause and resume, minimalist customer storefront, approved fully booked message, and bakery-focused administrator dashboard are established business requirements.

Prioritize making the business operational over building unnecessary technical complexity.