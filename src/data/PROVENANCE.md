# Content provenance registry

This registry governs **new shared content** added to `src/data/` for the GymMane integration (starter exercise catalogue, templates and any illustrations). The policy is in [`docs/gym-integration/licensing-and-provenance.md`](../../docs/gym-integration/licensing-and-provenance.md).

**Current status:** no starter catalogue or external content has been added yet. Only original, project-authored content or content with recorded permission may be added.

Pre-existing files in `src/data/` (`marathonPlan.ts`, `runningPlans.ts`, `changelog.ts` and tests) predate this registry and are not certified by it; review them separately before any relicensing or redistribution.

## Required record for every entry or content set

| Field | Requirement |
|---|---|
| `content_id` | Stable identifier (e.g. exercise slug or template key) |
| `file` | Path under `src/data/` or `assets/` |
| `source` | “Original”, or source name and URL |
| `licence` | Project-owned, CC0, public domain, or approved permissive licence |
| `author` | Person/organisation who created the content |
| `retrieved` | Date for external sources (ISO date) |
| `evidence` | Link, licence text location, or hash/reference |
| `reviewed_by` | Reviewer and date |
| `notes` | Attribution/notice requirements and any restrictions |

## Approved entries

_None yet._

## Rejected / do-not-use sources

- GymMane repository code, exercise catalogue/steps, exercise art, translations, food/dish data, import fixtures and tests.
- Any source with unknown provenance or copyleft/share-alike obligations not explicitly approved by the owner/legal review.

## Change log

- 2026-12-31 — Registry created in Phase 0. No content entries added.
