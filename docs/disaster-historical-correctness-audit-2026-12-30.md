# DISASTER-01 Historical Disaster Correctness Audit

**Date:** 2026-12-30  
**Scope:** Backdated disaster victim eligibility and structural damage.

## Findings

The disaster victim query already reconstructed historical residence from birthplace and dated moves, and excluded people whose birth year was after the disaster. It did not treat later dated employment or relationship records as evidence that a living character survived the disaster year.

Structural damage was selected from the current location collections. Later-founded institutions and enterprises, later-built residences, and later-built settlement features could therefore be selected for an earlier disaster. Settlement feature demolition also stamped the current world year instead of the disaster year.

## Changes

- Disaster survivor checks now include dated employment start dates and relationship start years, in addition to later moves and biological children.
- Structural damage filters institutions by founding year, enterprises by founding year, and residences by built/founded year before selecting damage targets.
- Settlement features now record build, removal and demolition years in featureHistory. Backdated damage uses that history to determine whether a feature existed in the disaster year.
- Settlement feature demolition now accepts and records the disaster year rather than silently stamping the current world year.
- For backdated disasters, entities without a reliable creation date are excluded instead of being assumed to have existed. Current-year disasters retain compatibility with legacy records whose creation date is missing.

## Regression coverage

Browser regression coverage has been added for later employment and relationship records, and for residences, schools, enterprises and settlement features created after the disaster year.

The Node regression workflow currently reports 391/392 passing. Its sole failure is the existing ANNUAL-01 UI text assertion, which expects the retired phrase one-run lock; it is unrelated to Disaster-01. Browser verification for the new disaster cases is pending the current GitHub Actions run.

## Historical-data limitation

Legacy settlement features created before featureHistory was introduced have no reliable build year in the stored model. The system cannot reconstruct a date that was never recorded. Such features are excluded from backdated damage calculations, avoiding false claims that a feature existed in the disaster year. New feature builds and removals are now dated so future historical calculations have the required evidence.
