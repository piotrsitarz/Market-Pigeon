# Next actions

Updated: 2026-10-22

## Public Preview homepage

The public `/` page now presents the working read-only Discovery and X-Ray
product, with reviewed historical sample previews and explicit limited-coverage
language. It is static, sits outside PigeonShell, and performs no database, RPC
or external data reads. The application wordmark links back to `/`.

This presentation slice falls under the existing `ROADMAP.md` L1 Brand / Launch
package; it does not select MP-007 or add a data capability. The approved Evidence
Cut + G2 Gold Structure identity is integrated into the homepage and application
shell, with brand gold kept separate from semantic verified/success green.
Canonical production SVGs live in `apps/web/public/brand/`; App Router icons live
at `apps/web/app/icon.svg`, `apps/web/app/apple-icon.png` and
`apps/web/app/favicon.ico`. SVG geometry is unchanged. The temporary asset intake
and unused review/marketing exports are removed. The X account link remains
pending; no OG artwork, PWA or animated Observer is introduced.

## Now

Authoritative engineering status is in
[MP-007 current delivery status](MP-007.md#current-delivery-status--2026-10-22).
B1, B2A, B2B-A, B2B-B (PR #27), B2B-C (PR #29) and **B2C-A (PR #31) are merged and verified**.
B2B-B provides the internal owner and bounded resource boundary reused by B2B-C,
with no application metadata workflow.
See the
[connection-owner implementation record](../docs/architecture/MP-007B2B-B-CONNECTION-OWNERSHIP.md).
Later stages and staging remain separately gated.

**B2B-C is COMPLETE**, merged as `083d0ff3e962b2ab9b7c47f6fbc2bcf1b1a45859`.
Codex Review reported no major issues on `fa73c17ca5`; the final CI-fix head
`ff6954f` passed both hosted checks. Its implementation evidence includes all 88
PostgreSQL tests, 1,157 offline tests, strict types, lint and builds, with resolved
fixture cleanup. It adds internal state-row locking/fencing and
invalidation CAS through the existing owner; reserve remains a pure contract.
See the [state-fencing record](../docs/architecture/MP-007B2B-C-STATE-FENCING.md)
for exact scope, review/CI evidence, measured costs and remaining limitations.
**B2C-A is COMPLETE — MERGED / VERIFIED**, merged in
[PR #31](https://github.com/piotrsitarz/Market-Pigeon/pull/31) as
`ba1d218ad34d74c44fc93a594d6adf3d7c7d7c6c` on 2026-10-22.
Final implementation `2252822397013d5170497013d9a4cf25550996b9` corrected both P2
findings (checkpoint ordering and confirmation chronology), passed Codex re-review
with no major issues and passed both hosted CI jobs. Retained local evidence:
1,225 offline / 191 PostgreSQL / 68 focused tests, strict types, lint, builds and
changed-file formatting; six existing lint warnings remain. Hosted CI independently
confirms the offline/PostgreSQL counts, types, lint and builds. See the linked
delivery record for exact review/CI receipts and the retained 500 ms timing risk.
It adds one bounded persisted SELECT,
preparation-only eligibility and pure historical resolution through the existing
owner. All execution/publication/production-trust authority stays false. See the
[B2C-A merged-delivery record](../docs/architecture/MP-007B2C-A-PERSISTED-PROJECTIONS.md#merged-delivery-status--2026-10-22).
B2C-B/B2D, durable claims, Tobs/Tconfirm, recovery and public reads remain excluded
until separate authorization and acceptance. B0, schema, transaction ownership
and resource ceilings remain unchanged; B2C-A stays internal and read-only.

**Next action: MP-007 B2C-B — Persistence Protocol Readiness and Design Closure.**
Planning only; use the [twelve-point readiness scope](MP-007.md#current-delivery-status--2026-10-22).
Review the [proposed persistence design](../docs/architecture/MP-007B2C-B-PERSISTENCE-DESIGN.md)
and re-review the PR #33 corrections: blanket startup clearance independent of
caller memory, a projection-time read snapshot and durable transient cooldown.
Finite incident, actual dispatch-expiry, terminal admission and measured-budget
gates remain open. Revised acquisition/recovery/read estimates are 87/59/10 SQL
dispatches; the combined 106 exceeds 96 and is rejected. All figures are unmeasured
design arithmetic. Design approval and implementation authorization remain separate.
Review the [proposed D1–D7 closure](../docs/architecture/MP-007B2C-B-DESIGN-CLOSURE.md),
based on merged PR #33. It specifies the runtime boundaries and A01–A30/E01–E08
acceptance gates, including restart memory loss, projection-time holds and durable
cooldown. D1 operational supervisor/clearance authority and D5 measured resource
and restart/crash proof remain blocked. Prefer one complete internal protocol PR;
no extra foundation PR without demonstrated review benefit. Closure is pending
approval; no code, database tests, fault injection or hosted execution is authorized.
Focused review should cover the [four closure corrections](../docs/architecture/MP-007B2C-B-DESIGN-CLOSURE.md#11-four-finding-review-corrections--2026-10-23):
authentic prerequisite receipts and 65/38 delegated path counts (F increment 18),
startup failure retaining bounded teardown, cumulative 3,000 ms processing across
all phases/mapping, and A07's deterministic conflict versus insertion visibility
and actual producer exclusion. Reservations remain 87/59/10/21; implementation and
D1 operational/D5 measured-feasibility approvals remain NO-GO.
**B2C-B implementation remains NO-GO pending separate design approval.**

Immediate assessment follow-up (2026-10-23): review the
[D1/D5 feasibility proof plan](../docs/architecture/MP-007B2C-B-FEASIBILITY-PROOF.md),
based on verified merged PRs #33/#34. D1 has no operational clearance issuer;
87/59/10/21 remain arithmetic, not full-protocol measurements. Specify and approve
the retained exclusion/ordered-census proof first; do not implement D5 if D1 fails.
The proposed test-first proof and any narrow library changes require separate
authorization, as do local database/process/fault tests. No proof execution or
production authority follows from this documentation.

MP-OPT-001 adds an offline-only policy foundation and
[draft freshness/cost plan](../docs/architecture/MP-OPT-001-DATA-FRESHNESS.md):
supplied evidence/coverage determines tier advice, and separate capability gates
produce read advice with bounded resource estimates. No live integration, market
signal acquisition, worker, schema change, scheduler or RPC admission is added.
MP-007A.1 runtime/source and field-mutability research has passed
[offline closure review](../docs/research/MP-007A.1-RUNTIME-FAMILY-AND-METADATA.md)
and retains scoped research GO. The documentation-only
[MP-007B0 design review](../docs/architecture/MP-007B-READ-ONCE-DESIGN.md) is B0 READY
under the explicitly adopted historical-observation contract. Pending observations,
reconciled outcomes and same-row generation fencing replace the physical-COMMIT
deadline proposal; no current-canonicality or timely-durability claim is made.
That B0 decision approved no implementation or execution. The user subsequently
authorized **MP-007B1 only**, now **COMPLETE**, merged in
[PR #22](https://github.com/piotrsitarz/Market-Pigeon/pull/22) with successful CI
and final Codex Review; see [current B1 closure](MP-007.md#current-b1-closure--2026-10-18).
Research GO covers the specifically reviewed runtime family and read-once metadata
design. The approved descriptor fingerprint is
`0x29f2f9d6ade7aa9c38b22225c47f468277e9f5973a5721804fbf3e272d197016`;
manifest/specimen integrity and full 3,248-byte matching pass offline verification.
Closure checks passed 276 tests, including all five specimens and 16,240 mutations.
The separately authorized **MP-007B2A is COMPLETE**, merged in
[PR #24](https://github.com/piotrsitarz/Market-Pigeon/pull/24). Its isolated
PostgreSQL **16.11** verification passed all **199 constraint cases**, all seven
migrations and the populated upgrade, preserving 19 canonical records across 11
tables. See [B2A verification](MP-007.md#current-pr-status-and-isolated-verification)
for the retained results and unchanged index/migration semantics.
**MP-007B2B-A is COMPLETE**, merged in
[PR #25](https://github.com/piotrsitarz/Market-Pigeon/pull/25): **16 PostgreSQL
integration tests, 42 offline tests and 830 indexer regressions** passed locally;
final-head Linux PostgreSQL CI and Codex Review passed. This is driver/test
infrastructure, not production connection ownership, stopped-owner admission or
resource-limit enforcement.
There is no production-approved complete metadata assurance or authoritative
incident-coverage issuer. Two models provide state holds, not a global incident
registry; missing/incomplete coverage fails closed. No callable metadata persistence
or RPC acquisition is added; hosted Neon staging was not migrated for B2A metadata.
There is no live metadata worker or public metadata field delivery. **B2B-B, B2B-C
and B2C-A are merged and verified; B2C-B, B2D, B3, staging and MP-007C remain
separately gated**; MP-003B/C remain deferred. No new ADR or later ingestion stage
is selected.

1. MP-007A is implemented, offline-tested and live-executed against three reviewed
   launches; see [MP-007](MP-007.md). Nine getters and exact return shapes were
   observed at historical and later confirmed blocks. MP-007A.1 closes runtime-family
   and write-once metadata research for the reviewed family; historical artifacts
   retain their original inconclusive classifications unchanged.
2. Plan **MP-007 B2C-B — Persistence Protocol Readiness and Design Closure**, using
   the merged B2C-A delivery and its recorded approved Design Closure,
   preserving B0 and the
   [B2 readiness assessment](../docs/architecture/MP-007B2-IMPLEMENTATION-READINESS.md),
   the merged [B2B-B connection-owner record](../docs/architecture/MP-007B2B-B-CONNECTION-OWNERSHIP.md),
   and [current status](MP-007.md#current-delivery-status--2026-10-22).
   Use the [merged B2B-C record](../docs/architecture/MP-007B2B-C-STATE-FENCING.md)
   as an accepted foundation, not proof of full persistence/recovery feasibility.
   B2C-A proves only historical preparation/content and isolated resource bounds.
   B2C-B still requires authoritative eligibility/assurance/incident-coverage
   predicates, companion snapshot atomicity, confirmation/reconciliation/read
   exclusions and adversarial acceptance together. Verify the complete planned
   SQL/time envelope within existing limits. Cover all twelve readiness obligations
   in [current status](MP-007.md#current-delivery-status--2026-10-22).
   **B2C-B implementation remains NO-GO pending separate design approval.**
   B2C-B/B2D/B3/C and staging require separate explicit authorization. B2B-B merged in PR #27;
   historic B1/B2A/B2B-A evidence remains preserved.
   B1 proves runtime equality under independently supplied
   relationships; it adds no RPC, persistence or worker and establishes no current
   canonicality or metadata truthfulness.
   B0 specifies eligibility/deduplication, exact runtime
   matching, per-field validation, immutable snapshots, bounded claims/recovery,
   canonicality limitations and full RPC admission estimates. Corrections cover
   terminal/retryable historical anchors and structural-vs-contradictory deployer
   behavior. B0 now specifies Tobs/Tconfirm, bounded unknown-outcome reconciliation
   and persisted read-time invalidation vetoes. The five-second guard is retained
   for acquisition/persistence admission, not physical COMMIT. RPC caps are unchanged.
   **MP-007B1 pure descriptor/matcher with offline tests** was separately authorized
   and merged/reviewed; the five retained deployed runtimes match R1's exact compiler
   template, and R2's recompiled CBOR remains unsupported. Later B2 protocols and
   B3 worker require their own authorization and PostgreSQL/driver safety validation;
   staging migration and finite staging RPC execution require separate approval. MP-007C
   presentation remains deferred. Preserve independent metadata recovery,
   creator-declared trust labels and no automatic URL fetching. Research/design
   readiness does not approve new runtime variants, unattended execution or production.
3. Research MP-003B freshness/cost design in parallel. Compare bounded polling,
   WebSocket/subscription/event-driven, and hybrid approaches, including
   single-writer behavior, missed-event recovery, reorg reconciliation, archive
   requirements, checkpoint recovery, hard provider/cost limits, and circuit
   breakers. Increased launch scale makes freshness more important; live ingestion
   remains unimplemented and separately gated. Do not select MP-003C.
4. Keep other Robinhood Chain launchpads WATCH-only future SourceAdapter candidates;
   start no additional launchpad adapter now.
5. Keep Market Context as the likely capability following metadata/freshness work.
   [MP-R-004 market-integrity research](MP-R-004-PONS-V2-MARKET-INTEGRITY.md) is
   WATCH / RESEARCH ONLY within future Market Context/Radar; it does not outrank
   MP-007 or MP-003B or authorize automated DEX ingestion. Later capabilities
   remain subject to separate review.

Keep staging additions operator-invoked and finite under
`docs/operations/STAGING.md`; the 25-token validation sample is sufficient.
Research [fee lifecycle intelligence](MP-R-003-PONS-V2-FEE-LIFECYCLE.md) without
changing MP-003A or selecting persistence/schema changes. The `$PIGEON` track is
PREPARE — DO NOT DEPLOY until `ROADMAP.md` Track B's launch/security/eligibility
and separate legal go/no-go gates are satisfied.

## Completed foundation

The small Discovery/X-Ray product UX slice was selected and completed using
existing DTO facts only: scannable Discovery columns, a deterministic X-Ray
summary, an evidence trail, and clearer detail sections. It adds no new data
capability and is not MP-007.

MP-004 and MP-006 are complete and verified on hosted staging:

```text
Robinhood Chain
-> operator-invoked MP-003A bounded backfill
-> Neon staging PostgreSQL
-> server-only Discovery/X-Ray read boundaries
-> explicit application DTOs
-> persisted Discovery with evidence-keyset pagination
-> Next.js X-Ray on Netlify
```

The reviewed historical Pons V2 launch at block `67363698` is persisted in Neon
staging and renders at:

```text
https://marketpigeon.netlify.app/tokens/4663/0x6c6b290C84eFe7531b76BeAc4623Dc4A6CfcFa1B
```

Normal Discovery/X-Ray rendering does not require Robinhood RPC access. Persistence models
are not exposed directly to the browser, and the browser does not require a
public data API to render the page.

MP-005 established the shared Pigeon OS shell and visual foundation. MP-006
replaced the Discovery placeholders with reviewed persisted rows.

## Completed Discovery — MP-006

MP-006A/B delivered explicit eligibility and ambiguity rules, a server-only DTO,
immutable ordering, bounded opaque cursor pagination, recovery states and X-Ray
links. MP-006C closed the slice through 24 explicitly approved single-block
MP-003A runs and read-only validation on hosted staging:

- 25 unique eligible real tokens, with 20/5 hosted pages;
- ordering and lookahead boundary preserved, no duplicates, first-page reset;
- five successful X-Ray link transitions, including two from page 2;
- bounded hosted latency and real PostgreSQL query-plan measurement;
- existing normalized persistence remains sufficient, with no justified new
  projection/index/cache and no continuous indexer.

See `tasks/MP-006.md` for the measurements and exact staging sample strategy.
Future market, intelligence and metadata fields require separate review.

## Staging operating rule

The hosted environment at `https://marketpigeon.netlify.app` is Market Pigeon
staging. Netlify reads Neon through a pooled database connection. Deliberate
local staging migrations, bounded backfills, and Prisma Studio use the direct
Neon connection.

There is no unattended staging indexer. New chain data is added through bounded
MP-003A operator runs until MP-003B is separately designed and approved.

## Planning candidates after Discovery

The historical 2026-10-11 sequence selected MP-007A. B1, B2A, B2B-A, B2B-B, B2B-C
and B2C-A subsequently completed under separate authorization. Next is
**MP-007 B2C-B — Persistence Protocol Readiness and Design Closure**, planning only,
with implementation still NO-GO pending separate design approval.
All remaining MP-007 stages and staging execution remain separately gated.
Next candidates include MP-003B freshness/live-ingestion research and, if approved, minimal
ingestion -> Market Context -> Creator / Deployer Intelligence -> Lifecycle
enrichment -> evidence-based ranking/signals -> cohort/outcome intelligence.

These are recommendations, not implementation instructions. Pons V1 remains
valuable later historical/creator context, not necessarily the next slice.
MP-003B still requires its ADR-004 gates; MP-003C is not selected. A read
projection requires a measured query or consumer requirement.

## Do not do yet

- implement B2C-B/B2D, metadata acquisition or public metadata reads without their
  separately reviewed explicit implementation GO;
- run a scheduler or unattended continuous indexer;
- implement MP-003B/MP-003C inside the Discovery read task;
- create a public bulk data API;
- expose Prisma models or raw evidence payloads as a browser contract;
- fetch arbitrary token metadata URLs;
- implement Trust Graph, Smart Money, AI verdicts, or community reputation;
- implement signing, trading, wallet integration, or transaction submission;
- decide `$PIGEON` utility or deploy a token;
- pay for production infrastructure before measured usage requires it.

## Contact-Pons trigger

The technical trigger is now satisfied because a demonstrable hosted X-Ray
exists. Contact Pons when there is a concrete reason such as integration,
collaboration, deployed ABI clarification, ecosystem access, or a defined
`$PIGEON` launch dependency.
