# Residence Subsystem

**Location:** `js/households/residence-system.js` and the `js/households/modals-residence*.js` files.

## Why this guide is in the Household directory

Residences are not a separate `js/residences/` module. The canonical residence domain is implemented inside `js/households/`, with its own public API, storage collection, lifecycle, validation, history, and diagnostics. It shares the directory and several cross-domain relationships with Household Manager, but residence records are owned by `ResidenceSystem`, not by household commands.

This README is the focused operating guide for that subsystem. See [README.md](./README.md) for the household domain.

## What ResidenceSystem owns

ResidenceSystem owns:
- Residence identity, name, location, type, capacity, condition, estimated value, description, features, and status.
- Single-unit and multi-unit residences.
- Unit creation/removal, household occupancy, vacancy, and unit demolition.
- Residence owner identity and ownership history.
- Rental agreements, rent changes, rent payments, and rental history.
- Residence staff positions and character assignments.
- Residence name, event, association, vacancy, damage, ownership, rental, and timeline history.
- Residence statistics, recommendations, and integrity diagnostics.

It does not own household identity or membership, character identity, the place catalogue, or household finances. Those remain with Household, Character, Location, and the relevant finance domain.

## Source files

| File | Responsibility |
|---|---|
| `residence-system.js` | Canonical residence commands, read queries, occupancy rules, reverse-index updates, history, and diagnostics. |
| `modals-residence.js` | Create/edit/delete, assign/vacate, unit management, details, rehabilitation, demolition, history, and residence selection UI. |
| `modals-residence-owner.js` | Owner details, managed properties, ownership transfer, and owner statistics. |
| `modals-residence-rental.js` | Set owner/renter, rent changes, end rental, payment recording, rental history, and household rental summaries. |
| `modals-residence-staff.js` | Residence staff positions and character assignments. |
| `modals-residence-history.js` | Compatibility shim for history modal entry points. |
| `modals-residence-vacancy.js` | Compatibility shim for vacancy modal entry points. |
| `household-constants.js` | Canonical frozen residence type/status/condition/rental catalogues. |
| `household-rules.js` | Pure calculations for vacancy, unit stats, repair cost, and rehabilitated value. |
| `household-view-models.js` | Residence type, condition, vacancy, unit, and status labels. |

## Storage and record shape

Canonical residence records are stored in:

`masterData.data.residences`

ResidenceSystem hydrates this array and ensures that expected history/collection fields are arrays. It rejects duplicate or missing residence IDs during hydration. It does not create a separate localStorage database.

A residence created through `ResidenceSystem.createResidence(name, locationId, typeId, options)` contains:
- Identity and display: `id`, `name`, `locationId`, `locationName`.
- Type/capacity: `typeId`, `typeName`, `isMultiUnit`, `capacity`, `maxUnits`.
- Physical facts: `builtYear`, `foundedYear`, `status`, `condition`, `estimatedValue`, `description`, `features`, `notes`.
- Units: `units`.
- Lifecycle: `isDemolished`, `demolishedYear`, `demolishedReason`, `lastUpdated`, `createdAt`.
- Ownership: `ownerType`, `ownerId`, `ownerName`, `ownerSince`, `ownershipHistory`.
- Rental: `renterType`, `renterId`, `renterName`, `rentAmount`, `rentStartYear`, `rentEffectiveYear`, `rentalStatus`, `rentalHistory`, `rentPayments`.
- Staff: `staffPositions`, `staffAssignments`.
- History: `history`, `timeline`, `nameHistory`, `associationHistory`, `vacancyHistory`, `damageHistory`.

The unit shape created by the system includes:
- `id`, `unitNumber`.
- `householdId`, `householdName`.
- `isVacant`, `isDemolished`.
- `assignedYear`, `vacantYear`.
- `notes`, `associationHistory`.

Do not treat this list as a substitute for the creation command. The command applies defaults, validates the place and residence type, creates unit records, and commits the change.

## Residence types and units

Residence types are defined in the frozen `HouseholdConstants.RESIDENCE_TYPES` catalogue and re-exported by `ResidenceSystem.RESIDENCE_TYPES`. Use the catalogue rather than hard-coding type names or capacities.

A multi-unit type creates multiple unit records at creation, using the requested `unitCount` subject to validation/defaulting. A single-unit type creates one unit. Units are numbered within their parent residence.

Important distinctions:
- A residence is the building/property record.
- A unit is an occupiable space within that residence.
- A household is the occupant reference, not a unit.
- Vacancy is tracked at both unit and residence level.
- A demolished unit is not an ordinary vacant unit.
- A demolished residence is retained as historical data; it should not be deleted merely because it is no longer usable.

Use `addUnit()`, `removeUnit()`, `assignHouseholdToUnit()`, `markUnitVacant()`, and `demolishUnit()` for unit lifecycle operations. Do not edit `units` directly.

## Occupancy and household reverse references

Occupancy is a two-sided relationship:
- The unit stores `householdId` and `householdName`.
- The household stores its current residence reference and unit number.
- Household commands maintain the household-side reverse index; ResidenceSystem owns the unit-side assignment.

Assignment validates that the residence and unit exist, the unit is not demolished or already occupied, the household exists, and the Household command/query dependencies are available. It also checks that the relationship can be written on both sides. A failed or inconsistent reverse-index update must be inspected rather than worked around by assigning the household to another unit.

A household should occupy only one unit at a time. The residence diagnostics report households occupying multiple units and mismatches between unit occupancy and household reverse references.

To assign a household, use the UI assignment action or `ResidenceSystem.assignHouseholdToUnit()`. To end occupancy, use `markUnitVacant()`, `markResidenceVacant()`, or the relevant vacancy/association workflow. Do not clear only `householdId` on a unit or only `residenceId` on a household.

## Ownership is not tenancy

The property owner and the renter are separate concepts.

Ownership:
- `ownerType` is `character` or `household`.
- `ownerId` points to the owning character or household.
- `ownerName` is a display snapshot.
- `ownerSince` records the effective ownership year.
- `ownershipHistory` preserves previous ownership changes.

Use `setResidenceOwner()` to set/change the owner. The command validates the owner reference and appends ownership history. The owner UI also supports viewing an owner's properties and transferring ownership.

Rental:
- `renterType` is `character` or `household`.
- `renterId` points to the tenant.
- `rentAmount` is the current rent amount.
- `rentStartYear` and `rentEffectiveYear` track the active rental timing.
- `rentalStatus` reflects whether the property is currently rented.
- `rentalHistory` preserves the rental periods.
- `rentPayments` records payments.

A residence must have an owner before a rental can be created. Rent must be a finite, non-negative number. Starting a new rental closes the previous open rental-history entry before recording the new renter.

Use:
- `setResidenceRenter()` to start or replace a rental.
- `updateResidenceRent()` to change the rent and effective year.
- `endResidenceRental()` to end the tenancy.
- `recordRentPayment()` to record a payment.
- `getResidenceRentalHistory()` and `getRentPayments()` to inspect the records.

Rental agreements and occupancy are distinct. A household may be associated with a unit while the residence is owned by a different household or character. Do not infer ownership from occupancy.

## Residence staff

Residence staff positions are separate from household staff positions.

A residence position may include:
- Position ID and name.
- Optional unit number.
- Required role ID and minimum skill level.
- Notes and creation/update metadata.

Assignments link characters to those positions and preserve assignment history. Use `addStaffPosition()`, `updateStaffPosition()`, `removeStaffPosition()`, `assignCharacterToStaffPosition()`, `endStaffAssignment()`, and `deleteStaffAssignment()`.

Use the shared character selector in UI workflows. Do not build a parallel character list or use browser prompts. Ending an assignment preserves its history; deleting an assignment is a destructive correction.

## Vacancy, condition, repair, and demolition

Vacancy can be recorded for an individual unit or for the whole residence. Vacancy operations preserve affected household references/history and add vacancy/timeline entries.

Condition and repair calculations are pure policy in `HouseholdRules`:
- `calculateRepairCost()` estimates the cost of improving a residence to a target condition.
- `calculateRehabilitatedValue()` estimates value after rehabilitation.
- `calculateUnitStats()` and vacancy helpers derive occupancy counts/status.

Use `calculateRepairCost()` before `rehabilitateResidence()`. Demolition is a lifecycle event, not a delete operation. Residence demolition records the reason/year, affected households, damage/vacancy/history entries, and timeline event. Unit demolition is recorded separately from vacancy.

Deletion exists for record correction. For normal historical simulation, prefer vacancy, rehabilitation, unit demolition, or residence demolition so the history remains available.

## History, timeline, and snapshots

Residence records preserve multiple complementary histories:
- `history`: general action history.
- `timeline`: human-readable dated events such as construction, rename, vacancy, rehabilitation, and demolition.
- `nameHistory`: previous/current names and reasons.
- `associationHistory`: household/unit occupancy association changes.
- `vacancyHistory`: vacancy periods and affected households.
- `damageHistory`: damage/repair records.
- `ownershipHistory`: ownership changes.
- `rentalHistory`: tenancy periods and rent terms.
- `rentPayments`: individual rent payments.
- `staffAssignments`: current and former residence staff assignments.

Do not collapse these histories into one field or delete old entries when a current value changes. The current fields describe the present; history explains how the residence reached that state.

## Public API map

The public API is `window.ResidenceSystem`.

| Need | API |
|---|---|
| Create/edit/delete residence | `createResidence()`, `updateResidence()`, `deleteResidence()` |
| Rename | `updateResidenceName()` |
| Read one/all residences | `getResidence()`, `getAllResidences()` |
| Filter by location/owner/renter/household | `getResidencesByLocation()`, `getResidencesByOwner()`, `getResidencesByRenter()`, `getResidencesByHousehold()` |
| Manage units | `addUnit()`, `removeUnit()`, `getUnits()`, `getUnit()` |
| Assign/vacate/demolish unit | `assignHouseholdToUnit()`, `markUnitVacant()`, `demolishUnit()` |
| Residence-level vacancy | `markResidenceVacant()`, `assignHouseholdToVacantResidence()` |
| Ownership | `setResidenceOwner()`, `getResidenceOwner()` |
| Tenancy | `setResidenceRenter()`, `getResidenceRenter()`, `endResidenceRental()`, `updateResidenceRent()` |
| Rent payments and totals | `recordRentPayment()`, `getRentPayments()`, `getTotalRentIncome()`, `getTotalRentExpenses()` |
| Residence staff | `addStaffPosition()`, `updateStaffPosition()`, `removeStaffPosition()`, `assignCharacterToStaffPosition()`, `endStaffAssignment()`, `deleteStaffAssignment()` |
| Repair/demolition | `calculateRepairCost()`, `rehabilitateResidence()`, `demolishResidence()` |
| Histories | `getResidenceHistory()`, `getResidenceTimeline()`, `getResidenceNameHistory()`, `getResidenceAssociationHistory()`, `getResidenceRentalHistory()` |
| Vacancy/statistics/recommendations | `getVacantUnits()`, `getOccupiedUnits()`, `getVacantResidences()`, `getUnitStats()`, `getResidenceStatistics()`, `getResidenceRecommendations()` |
| Diagnostics | `ResidenceSystem._diagnostics` |

Most command methods return a structured result with `success`, and failures include a `code` and `reason`. Read methods return detached snapshots rather than writable canonical records. Do not mutate a query result and expect it to persist.

## Safe manual JSON editing

Back up the full project before touching data. Residence records live in `masterData.data.residences`. Do not create a second `residences` collection elsewhere.

For syntax:
- Use valid JSON only: double-quoted keys/strings, no comments, no trailing commas.
- Use `null` for missing IDs, not the strings `"null"` or `"undefined"`.
- Use numbers for years, rent, value, capacity, and unit numbers.
- Keep residence IDs and unit IDs unique.
- Ensure `locationId`, `ownerId`, `renterId`, and `householdId` references resolve to the correct domain record.
- Preserve all required arrays, even when empty.

Example of a unit shape (illustrative only):

```json
{
  "id": "unit-example",
  "unitNumber": 1,
  "householdId": null,
  "householdName": null,
  "isVacant": true,
  "isDemolished": false,
  "assignedYear": null,
  "vacantYear": null,
  "notes": "",
  "associationHistory": []
}
```

Do not manually add a unit by copying this object into an existing residence without checking the current residence type, unit numbering, max-unit rules, and reverse-reference invariants. Use `ResidenceSystem.addUnit()`.

Do not manually edit:
- A unit's household reference without updating the household's reverse reference.
- The household's `residenceId` / `residenceUnitNumber` without updating the unit.
- Owner/renter current fields without adding the matching history.
- Rent totals without checking the rent-payment ledger and household income/expense calculations.
- Demolition/vacancy flags without their histories and timeline records.
- Staff assignment history without the associated position and character reference.

After a manual repair, reload the project and inspect `ResidenceSystem._diagnostics.getIntegrityReport()` (and the Household state integrity report). A valid JSON document can still contain invalid references or impossible occupancy.

## Troubleshooting

**A household cannot be assigned to a unit**
- Confirm the residence and unit IDs exist.
- Confirm the unit is vacant and not demolished.
- Confirm the household exists and is not already assigned elsewhere.
- Inspect both the unit-side occupant and household-side residence reference.
- Read the structured failure code before retrying.

**A residence is missing**
- Check `masterData.data.residences`, unique IDs, and the current filters.
- Check bootstrap/hydration errors and duplicate-ID diagnostics.

**Rent is not appearing in household finances**
- Confirm an owner exists and the renter/rent agreement is active for the relevant year.
- Check the rent effective/start/end years and payment history.
- Check the household annual economy calculation and processed-through watermark.

**An owner/renter name is stale**
- Verify the referenced character or household still exists.
- Use the owner/renter commands so display snapshots and history are refreshed.

**A residence is shown as vacant despite a household**
- Compare the unit's occupancy fields with the household reverse reference.
- Run the integrity report; do not repair only one side.

## Developer checklist

When changing ResidenceSystem:
- [ ] Keep canonical residence writes in `ResidenceSystem`.
- [ ] Keep pure policy/calculations in `HouseholdRules`.
- [ ] Use frozen catalogues from `HouseholdConstants`.
- [ ] Keep household reverse references synchronised through HouseholdCommands.
- [ ] Keep owner and renter identities separate.
- [ ] Preserve history on rename, ownership, rental, vacancy, repair, and demolition.
- [ ] Use shared character and household selectors in modals.
- [ ] Check structured results and reverse-index failures.
- [ ] Update tests and this README when record shape or public behaviour changes.

## Source of truth

For exact behaviour, inspect:
- `residence-system.js`
- `household-constants.js`
- `household-rules.js`
- `household-state.js`
- `household-commands.js` (household-side reverse references)
- `modals-residence.js`
- `modals-residence-owner.js`
- `modals-residence-rental.js`
- `modals-residence-staff.js`

ResidenceSystem is a subsystem within the Household directory, but its records and commands remain a separate domain boundary.


## Net-worth integration

Residence records remain the canonical source for property ownership and estimated value. Do not create a matching `householdAssets` entry for a residence. The WealthSystem reads `residences` through ResidenceSystem and includes each eligible residence once by residence ID.

For consolidated reporting:
- A residence owned by a household contributes to that household's property wealth.
- A residence owned personally by a current household member contributes to the household's consolidated property wealth without changing the legal owner.
- A character calculation includes residences owned personally by that character.
- A family calculation can include residences owned by any of the explicitly selected households or their recorded members.
- Demolished residences are excluded from current net worth; their historical residence records remain intact.

The calculator reads `estimatedValue`, `ownerType`, and `ownerId` from ResidenceSystem. It does not duplicate or mutate residence ownership history. The reporting currency is supplied by the calculation (default EUR); because residence records do not currently carry a currency field, the estimated value is interpreted in that reporting currency.

See [Character Economy and Consolidated Wealth](../character/economy-README.md) for the full aggregation and double-counting contract.
