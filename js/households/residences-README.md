# Residence Subsystem

**Canonical implementation:** `js/households/residence-system.js`  
**UI:** `js/households/modals-residence*.js`  
**Storage:** `masterData.data.residences`

This is the current operating guide for the Residence subsystem. Residence records are owned by `ResidenceSystem`, even though the implementation lives in the Household directory. Household membership and physical whereabouts are separate domains. Do not use the older single-household-per-unit model as the complete representation of where people live.

## Domain boundaries

- **Household** owns household identity, membership, headship, household finances, and household-side indexes.
- **Character** owns character identity and personal history.
- **ResidenceSystem** owns properties, units/spaces, dated physical occupancy, ownership, rental agreements, residence staff, and residence history.
- **Location** owns the canonical place hierarchy.
- **HouseholdEconomy** processes household-level annual income, expenses, rent, debt, and wealth.
- **WealthSystem** reads property ownership for net-worth calculations. It does not own residence records.

A character can remain a member of one household while physically living elsewhere. A household can have members living at several addresses. A household's `residenceId`, where present, is only its principal-residence reference; it is not a complete whereabouts ledger.

## Source files

| File | Responsibility |
|---|---|
| `residence-system.js` | Residence records, occupancy, rental agreements, history, queries, validation, migration, diagnostics. |
| `modals-residence.js` | Residence create/edit/details, units, lifecycle and selection UI. |
| `modals-residence-owner.js` | Property ownership and transfers. |
| `modals-residence-rental.js` | Rental agreement creation/editing, tenants, rent and landlord controls. |
| `modals-residence-occupancy.js` | Add/end character or household occupancy and view occupancy history. |
| `modals-residence-staff.js` | Residence staff positions and assignments. |
| `household-state.js`, `household-commands.js` | Household identity and any legacy/principal-residence compatibility references. |
| `household-economy.js` | Annual household rent totals and financial processing. |

## Canonical storage

Residence property records are stored in `masterData.data.residences`. The residence subsystem also stores dated occupancy and rental agreement records in its residence-owned collections. Use the actual collections and field names emitted by the current `ResidenceSystem` commands when inspecting a save; do not invent parallel top-level collections or copy records into Household membership arrays.

The system maintains backward compatibility with legacy unit/household assignment fields. During occupancy access, legacy occupied units are migrated/reconciled into dated occupancy records using a stable legacy unit key. The legacy fields are compatibility data, not the authoritative complete history of physical residence.

### Conceptual record model

- **Residence:** the property/building record, including location, type, value, condition and lifecycle.
- **Unit/space:** a rentable or occupiable portion of a residence. A unit may represent a flat, room, apartment, or other separately identified space.
- **Occupancy:** a dated association between a character or household and a residence/unit. Occupancy can end without deleting the historical record.
- **Rental agreement:** a dated financial agreement. It can cover one or more tenant parties and may identify a unit/portion of a property.
- **Owner/landlord:** optional legal or financial counterparty. Ownership and tenancy are not inferred from one another.

The exact persisted object shape is defined by `residence-system.js` and its migration/normalisation code. Prefer commands over hand-constructing records.

## Occupancy is independent of household membership

Do not move a character into another household merely because they move house.

Examples:
- Daniel can leave the Benedict household in 2013 and establish his own household. His later occupancy is then associated with his own character/household circumstances.
- Jason and Celeste can remain members of the Benedict household while both occupy a separate Lisbon flat. Their household membership remains Benedict; their physical occupancy points to the Lisbon residence.
- Members of one household can occupy different residences during the same year.
- A household can have a principal residence while some or all members have separate occupancy records elsewhere.

Occupancy records are dated. Ending an occupancy closes the period and preserves the record. Correcting a mistake may require deleting a bad relationship through the supported correction workflow, but an ordinary move should end the old occupancy and create a new one.

Use the occupancy UI in Residence Details or the matching `ResidenceSystem` commands. Do not edit a character's household membership, household `members[]`, or principal `residenceId` to simulate a physical move.

## Rental agreements

Rental agreements are separate from occupancy and property ownership.

A rental can:
- Have multiple tenant parties.
- Identify a character or household as a tenant party.
- Allocate the total rent between tenant parties using percentage shares.
- Cover a unit/space or a larger property where appropriate.
- Have a start year and optional end year.
- Have an optional landlord/owner.
- Exist with rent specified even when no landlord is known or recorded.

**A landlord is not mandatory. Rent is still a real tenant expense when the landlord is unknown or intentionally omitted.** An ownerless rental does not create landlord income for an invented recipient. If a landlord is supplied, rent income is attributed according to the supported owner/household resolution rules.

Tenant shares must be valid and collectively consistent with the agreement's rent allocation. The UI defaults to an equal split when no custom shares are entered. A tenant character's rent obligation is resolved to the character's financial household for household annual accounting. A household tenant is charged directly to that household. Do not assume that legal property owner, landlord, tenant, occupant, and household member are the same entity.

Use the rental controls in Residence Details. Do not manually add a second rent expense in Household Economy for an agreement already included in the annual residence rent totals.

## Rent and annual household finances

Household annual rent calculations use the agreement active for the requested year. The year matters: a rental that starts or ends partway through the historical timeline must not be charged in years outside its effective period.

- Tenant rent is included in the tenant household's annual expenses.
- Where a landlord is assigned and resolvable, corresponding rent income is included for the landlord's financial household.
- Ownerless agreements still charge tenant rent; they simply have no landlord income destination.
- A character tenant is financially charged through the character's resolved household, not by silently changing their household membership.
- Rental agreement history is the contract record. Rent payment history is an audit/payment record and must not be counted again as a second annual expense.

Annual household processing is guarded against duplicate processing for a year. Do not manually add rent to household wealth after the annual economy has already processed that year.

## Ownership and net worth

Ownership is independent of occupancy and tenancy. A property may be occupied by people who do not own it, and a rental may have no recorded landlord.

Residence values remain in `residences`; do not create duplicate entries in `householdAssets`. WealthSystem reads eligible property records by residence ID. A residence's estimated value contributes to the applicable owner's net-worth calculation under the rules in [Character Economy and Consolidated Wealth](../character/economy-README.md). Demolished residences remain in history but are excluded from current property wealth.

## Public API and safe use

The public namespace is `window.ResidenceSystem`. Its current API includes residence CRUD and queries, unit management, dated occupancy operations, rental agreement operations, ownership operations, staff operations, history queries, and integrity diagnostics.

Use the exported command/query names in `residence-system.js` as the definitive API list. In particular:
- Use the occupancy commands for creating and ending dated occupancy.
- Use rental agreement commands for tenants, shares, rent, optional landlord, and effective dates.
- Use ownership commands only for legal property ownership.
- Use the annual rent totals query with an explicit year for financial calculations.
- Use `ResidenceSystem._diagnostics.getIntegrityReport()` for read-only residence integrity checks.

Command methods return structured success/failure results. Always inspect the result. Read queries return detached snapshots; mutating a returned object does not persist changes.

## Safe manual JSON editing

Direct editing bypasses validation, history creation, cross-domain coordination, and migration. Back up the entire save and close all app tabs using it before editing.

Rules:
- Keep IDs unique in each collection.
- Use strict JSON: double-quoted keys/strings, no comments, no trailing commas, no `undefined` or `NaN`.
- Use `null` for absent references, not the strings `"null"` or `"undefined"`.
- Use numeric values for years, rent, percentages, and estimated values.
- Keep all required collection/history fields as arrays, even when empty.
- Ensure residence, unit, character, household, location, landlord, and tenant references resolve where the relevant reference is required.
- Do not invent a landlord for an ownerless rental.
- Do not use household membership as a substitute for physical occupancy.
- Do not rewrite or delete closed occupancy/rental history merely to change the current state.

After editing, reload and inspect both ResidenceSystem and Household integrity reports. Also check that all occupancy periods and rental periods make chronological sense. Valid JSON can still describe impossible or contradictory history.

## Troubleshooting

**A person appears in the wrong household after moving**  
A physical move should change occupancy, not household membership. Check the character's household membership separately from the dated occupancy record.

**A household overview does not show a member's current residence**  
Check the character's active occupancy record, not only the household's principal `residenceId`.

**Rent is charged but no landlord receives income**  
Check whether the agreement intentionally has no landlord. Ownerless agreements charge tenants and do not invent an income recipient.

**Rent is missing or charged twice**  
Check agreement start/end years, tenant shares, tenant-to-financial-household resolution, and whether annual household economy has already processed that year. Do not count payment-history entries as a second expense.

**Two records claim incompatible occupancy**  
Run ResidenceSystem and Household integrity diagnostics. Do not fix one side by manually clearing fields; inspect the dated records and repair through the domain commands.

## Developer checklist

- [ ] Keep property and occupancy as separate concepts.
- [ ] Keep household membership and physical whereabouts independent.
- [ ] Preserve dated occupancy and rental history.
- [ ] Support character and household tenant/occupant parties.
- [ ] Keep landlord optional; never invent landlord income.
- [ ] Validate tenant rent shares and agreement dates.
- [ ] Calculate rent for the requested year.
- [ ] Avoid double-counting rent payments and annual expenses.
- [ ] Keep ResidenceSystem the canonical owner of residence records.
- [ ] Use shared character/household selectors in UI.
- [ ] Update Household, Education/finance references, tests, and this guide when accounting contracts change.

## Related documentation

- [Household Module](./README.md)
- [Household subsystem deep reference](./household-doc.txt) — architecture and historical implementation notes; see the current-contract notice in that document.
- [Character Economy and Consolidated Wealth](../character/economy-README.md)
