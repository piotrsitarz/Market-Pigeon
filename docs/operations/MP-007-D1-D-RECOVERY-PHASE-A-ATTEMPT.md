# MP-007 D1-D — Recovery Phase A stopped before SQL

Date: 2026-10-31. Result: **STOPPED / INCONCLUSIVE, no rollback dispatched.**

The user authorized fresh re-attestation, one exact owned rollback and independent
verification only. Fixture cleanup was not authorized. The one-shot operator
wrapper was invoked once, at `2026-10-31T19:17:05.4669446Z`, and stopped at
`2026-10-31T19:17:06.9430643Z` during `corrected_inventory` with
`D1_INVENTORY_EXCLUSION_NETWORK`. There was no automatic retry or additional
Docker/SQL inspection after that stop.

## Target and gate result

The intended target remains the exact full container ID
`eb08b72a308a0757a6feab6f26ac49685612c00372b29e1d30e60b31d8f4716d`,
nonce `2dfeca7d1fec41d28e210f9c013ead09`, fixed Docker endpoint
`npipe:////./pipe/dockerDesktopLinuxEngine`, SQL endpoint `127.0.0.1:53780`
and required system identifier `7702549985269162023`.

The intended tuple was GID `mp_d1_62d56f9712af4cf88808b9dcc33c2aad`,
owner `mp_d1_worker_2fe6f44cff6f`, database
`mp_d1_e974d21e67a64086a7ee959402a29ae6`, xid `775`, prepared UTC
`2026-10-31T08:37:02.005865Z`. **This attempt did not reverify the SQL tuple
or system identifier.** Fresh manifest/ACL and complete independent target
attestation were also not reached.

HEAD and local `origin/main` matched PR #42 merge
`892308907839c1264a860be86cfe0ff24dadf792`. All fifteen pinned operator,
harness, baseline, prior-proof and forensic source/evidence hashes passed.
The five historical D1-B/C evidence hashes also passed. This is file-integrity
evidence; it does not establish that the current Docker resources are unchanged.

The inventory comparator's network exclusion code requires exactly one network
membership for this exact owned container, on `bridge`. Its bridge projection also
requires the container's inspect data to have exactly one `bridge` network and the
authenticated before-image to contain no endpoint for the owned ID. These checks
use the same failure code in `tools/mp007-d1d/inventory.ps1` (lines 80–82 and
158–159). The failure receipt does not distinguish the subcondition or preserve
the rejected raw network objects. It therefore establishes **failed attestation**,
not an exact field-level explanation or proof of a Docker lifecycle reset.
Do not infer actual drift versus a comparator defect, normalize additional fields,
alter the accepted baseline, or weaken the contract from this receipt.

## Resolution and state evidence

| Requirement                                                 | Result                  |
| ----------------------------------------------------------- | ----------------------- |
| Fresh complete inventory equality                           | Failed gate; incomplete |
| Phase A helper invocations                                  | 0                       |
| SQL connections / dispatches                                | 0 / 0                   |
| Literal rollback dispatches / acknowledgments               | 0 / 0; not attempted    |
| Independent prepared/lock absence                           | Not run                 |
| Probe/checkpoint snapshot or comparison                     | Not run                 |
| Fixture cleanup, admission, D1 suites, lifecycle operations | None                    |

The operator receipt records `recovery.status=NOT_RUN`; no helper-dispatch marker
was created. The result file itself prevents reuse of this wrapper. Preserve it;
do not delete markers, rename the attempt to bypass its guard, or retry it.

The prepared transaction, fixture database, schema/tables and three fixture roles
were retained by the last successful forensic observation. This attempt changed
none of them, but their current presence and prepared state are **not freshly
verified**. No claim of rollback, lock release, durable effect rollback or current
pristine state can be made. The container was not stopped or removed.

## Evidence and next gate

New files:

- `tools/mp007-d1d/recover-phase-a.mjs`: bounded Phase A helper, reviewed but **not
  invoked**. Three sequential connections, at most twenty SQL dispatches, thirty
  seconds, one literal rollback, no cleanup or admission path. Planned successful
  path: fourteen SELECTs plus one rollback. Private control projection stays in
  memory; only hashes/equality results would be exported.
- `tools/mp007-d1d/recover-phase-a-once-2026-10-31.ps1`: one-shot environment,
  source, historical inventory and private-target gates; invoked once and stopped.
- `tools/mp007-d1d/recovery-phase-a-execution-2026-10-31.json`: immutable sanitized
  failure receipt, SHA-256
  `95455CDA5BEC6D53634297C22BFABF8693D4C7DECDC3106713A0C67FD9B22E63`.
- `tools/mp007-d1d/recovery-phase-a-review-2026-10-31.json`: derived outcome and
  scope review; no additional live observation.

PowerShell parsing, Node syntax, scoped ESLint, Prettier and pinned-source checks
passed before dispatch. No D1 suite or database test was run. Prior proof,
forensic and accepted-baseline files remain unchanged; no tracked production or
proof-harness file was modified. All new work remains uncommitted.

**Phase B cleanup: NO-GO.** First obtain a separately authorized read-only
inventory reconciliation that captures exact network/container fields, explains
this failure and re-establishes ownership without changing resources or the
accepted contract. Any later Phase A attempt needs fresh gates and a separately
reviewed authorization boundary. No cleanup may proceed until rollback is
acknowledged and independent prepared/lock/effect/checkpoint verification passes.

PD1-08 remains INCONCLUSIVE. D1 operational clearance, full D5 feasibility and
production B2C-B remain **NO-GO**.

Documentation change report: this file was **added** to record the newly authorized
Phase A attempt's pre-SQL stop, preserve the distinction between historical and
fresh observations, and prevent recovery or cleanup from relying on an incomplete
attestation. Existing plans and historical documentation were not overwritten.
