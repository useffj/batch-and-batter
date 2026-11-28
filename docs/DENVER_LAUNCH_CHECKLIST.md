# Denver launch checklist — weekly preorder bakery

Checked **November 28, 2026** for ZIP 80205, City and County of Denver. This checklist supports the local MVP; commercial launch remains unapproved. Checkboxes require owner evidence or completed implementation, not an assumption based on a working preview.

## Effective dates to preserve

HB26-1033 was signed June 4, 2026, but its amended cottage-food operating requirements take effect **January 1, 2027**. Do not use the expanded permissions early. The enacted text controls over the bill-page summary, which describes the new revenue limit incorrectly as net revenue. [Enacted Chapter 375, §§2 and 8](https://leg.colorado.gov/laws/session-laws/HB26-1033/375/download), [bill history](https://leg.colorado.gov/bills/hb26-1033).

| Requirement | Through December 31, 2026 | From January 1, 2027 |
| --- | --- | --- |
| Food eligibility | Eligible foods must not require refrigeration. | Some foods requiring temperature control become eligible under additional restrictions and training; this is not blanket approval of cookie fillings. |
| State producer registration | Statutory registry is voluntary. | Register annually with CDPHE **before selling any food**. |
| Producer identity on package | Name, production address, current phone or email. | Name, registration number, production county, current phone or email; add the CDPHE-provided consumer website address. |
| Annual cottage-food limit | $10,000 **net** per eligible food product. | $150,000 **gross** across permitted foods, adjusted annually for inflation. |

These transitions are also printed explicitly in [2026 C.R.S. §25-4-1614](https://olls.info/crs/crs2026-title-25.htm), linked by the [General Assembly’s official 2026 statutes index](https://content.leg.colorado.gov/agencies/office-legislative-legal-services/2026-crs-titles-download). Keep evidence of the applicable registration and limit for the actual launch year.

## Owner responsibilities before taking customer payments

- [ ] **Apartment permission and zoning.** Verify the exact unit’s zoning and obtain the appropriate home-occupation permit. Privately confirm the lease, landlord/building permission for food production and customer pickup, access and insurance conditions. ZIP code alone does not establish permission. Denver treats cottage-food sales separately from generic online retail, whose residential customer handoff is prohibited. Some addresses remain under Former Chapter 59 and need different review. [Denver home-business process](https://www.denvergov.org/Government/Agencies-Departments-Offices/Agencies-Departments-Offices-Directory/Community-Planning-and-Development/Plan-Review-Permits-and-Inspections/Zoning-Permits/Apply-for-Commercial-Zoning-Permits/Home-Businesses).
- [ ] **Permitted pickup hours.** Denver’s currently linked Zoning Code, republished February 25, 2025, §11.9.4.5(B), permits cottage-food sales only **8 AM to dusk**. Obtain address-specific confirmation of the Friday/Saturday windows and whether the same limit governs this prepaid handoff arrangement. A winter 4–6 PM example must not be presumed valid. [Denver Zoning Code, Article 11, printed page 11.9-4](https://denvergov.org/files/assets/public/v/14/community-planning-and-development/documents/zoning/denver-zoning-code/denver_zoning_code_article11_use_limitations.pdf).
- [ ] **Recipes and safe handling.** Verify each final recipe, filling, storage method and package with the applicable food-safety authority. Complete qualifying training and maintain good standing; plan sanitation, cooling, storage, transport and allergen cross-contact controls. CSU’s revised autumn 2026 curriculum addresses the January transition. [CSU cottage-food training](https://extension.colostate.edu/offering/cottage-food-safety-training/).
- [ ] **Labels and traceability.** Approve final product identity, ingredients, production date and producer details, with the prescribed package disclaimer. Maintain the required point-of-sale notice; sell directly to informed consumers in Colorado, without resale. Confirm actual finished weight and any additional package-label requirements. The law encourages bakery liability insurance; it does not itself make insurance mandatory. [C.R.S. §25-4-1614(2)(d), (3), (5), (6)](https://olls.info/crs/crs2026-title-25.htm).
- [ ] **Allergens.** Verify ingredients and supplier subingredients for all nine major allergens, including **sesame**, federally recognized since January 1, 2023. The older allergen list inside Colorado’s prescribed disclaimer is not a complete actual-ingredient declaration. Do not promise “allergen-free” without substantiation. [FDA food-allergen guidance](https://www.fda.gov/food/nutrition-food-labeling-and-critical-foods/food-allergies), [FASTER Act effective date](https://www.fda.gov/food/food-allergies/faster-act-sesame-ninth-major-food-allergen).
- [ ] **Tax classification and accounts.** Obtain a determination for these packaged take-home cookies, apartment pickup and any customer fees. Denver distinguishes domestic-home-consumption food from taxable immediate-consumption food and administers its own tax. Confirm Denver/state/district registrations, exemption treatment, collection, filing and records with the relevant authorities or a tax professional. Neither the old cottage-food handout nor a generic prepared-food rate settles this business’s classification. [Denver business-tax FAQ](https://www.denvergov.org/Government/Agencies-Departments-Offices/Agencies-Departments-Offices-Directory/Department-of-Finance/Our-Divisions/Treasury/Business-Tax-Information/Business-Tax-FAQ), [Colorado sales-tax guide](https://tax.colorado.gov/sales-tax-guide).

## Website implementation responsibilities

- [x] **Local implementation:** shared Product ingredients/allergens, explicitly illustrative images, exact conspicuous point-of-sale notice on menu and checkout, America/Denver scheduling, immutable price/tax/fee snapshots, paid-only production and collected status are implemented and accepted locally. See `INTEGRATED_PREORDER_ACCEPTANCE.md`.
- [ ] **Owner content before launch:** replace sample ingredients/allergens and photographs with verified content. Review the appropriate physical package-label fields for the actual launch date; website display does not replace an affixed label or physical point-of-sale notice.
- [ ] **Pickup configuration before launch:** enter owner-approved windows and instructions after checking apartment access and the permitted hours for those dates. Fixed hours or timezone handling alone do not establish dusk compliance. Local 1–3 PM windows are examples.
- [ ] **Production pricing before launch:** require a verified tax/fee policy; local zero-tax values are fixtures. Preserve quote, receipt and refund/report agreement in hosted acceptance.
- [ ] **Hosted acceptance:** verify authenticated access, payment/provider recovery, email delivery, publication/image delivery and protected-system preservation against the final release artifacts. A working local simulation does not complete these checks.

## Exact notices for implementation

The following statutory wording remains the same before and from January 1, 2027. The changes concern producer identity, registration and the department website field, as shown above. [C.R.S. §25-4-1614(3)](https://olls.info/crs/crs2026-title-25.htm).

**Point of sale — keep conspicuous on the weekly menu and checkout, before payment.** Also provide the required physical placard/sign/card at the sales location; website display is not a claim that physical display can be omitted. Subsection (3)(c):

> This product was produced in a home kitchen that is not subject to state licensure or inspection. This product is not intended for resale.

**Affixed package label — use this longer wording**, alongside product identification, complete ingredients, production date and the applicable producer/contact fields. Subsection (3)(a)(V):

> This product was produced in a home kitchen that is not subject to state licensure or inspection and that may also process common food allergens such as tree nuts, peanuts, eggs, soy, wheat, milk, fish, and crustacean shellfish. This product is not intended for resale.

Preserve that required wording. Add the verified actual ingredients/allergens separately, including sesame when applicable; do not silently rewrite the prescribed disclaimer. From January 1, 2027, the label also needs the department-issued registration number, production county and CDPHE-provided consumer website address. Local 1–3 PM pickup fixtures remain examples pending address-specific approval.

## Remaining launch gates

Exact-address zoning and apartment permission, final recipes and physical labels, current training, tax classification/accounts, and the applicable CDPHE registration remain owner-verification items. CDPHE’s cottage-food pages returned access errors during this research; **the registration workflow and state-provided label URL were not verified**, not presumed unavailable. Verify those operational details before a 2027 sale. The enacted law and consolidated statute were checked for the effective dates above.

Local implementation and simulated acceptance may continue. A single release plan should carry these unresolved items into the commercial-launch checklist; no new legal automation or separate infrastructure is required.
