# MP-007 D1-D — Recovery network attestation

Date: 2026-10-31. **Read-only reconciliation complete; Phase A recovery NO-GO.**
No PostgreSQL connection, SQL, recovery, fixture change, lifecycle action or
production change occurred. PD1-08 remains INCONCLUSIVE.

## Confirmed failure and comparator path

The owned container
`eb08b72a308a0757a6feab6f26ac49685612c00372b29e1d30e60b31d8f4716d`
is **exited**, code **255**, with finish timestamp
`2026-10-31T19:11:20.7641356Z`. Docker reports no network's `Containers` map
containing that exact ID. `New-D1InventorySnapshot` therefore obtains
`memberships.Count=0`, where line 159 of `tools/mp007-d1d/inventory.ps1`
requires exactly one membership on `bridge`. This reproduces
`D1_INVENTORY_EXCLUSION_NETWORK` in both fresh captures.

This is an actual missing owned endpoint, not a PowerShell singleton/array
serialization failure or a stale recovery comparator. The observed types and
array-preserving shared parser were used unchanged. The separate
`HostConfig.Dns: null → []` representation difference is recorded below; it is
not the reason this network guard fails.

Preflight, proof execution, read-only lock forensics and Phase A all have the
same normalized `Read-Protected` function body. Each loads shared
`tools/mp007-d1d/inventory.ps1`, pins SHA-256
`E41EC357A1F9BEF0BC14FF2C42F0B8108BAA776008A7D14AFB8DEF77578E836E`,
and supplies the exact ID/nonce, protected IDs, authenticated bridge before-image
and expected before-image hash to `Get-D1OperatorInventory`.

The shared path performs owned membership validation before
`Get-D1OwnedBridgeProjection`; the latter validates the exact endpoint and
precise +1 used / −1 available allocation before inverse normalization in a copy.
Recovery invokes this corrected path but fails its earlier membership guard.
The database helper itself was never invoked by the failed Phase A attempt.

The original, consumed provisioning wrapper predates the correction and pins
`8F94A01B…41798`; its post-creation inventory failure led to the reviewed shared
correction. It remains historical evidence, not a runnable replacement or an
explanation for this new failure. No duplicate recovery comparator was found.

**No comparator correction is justified.** Preserve the current gate and accepted
baseline. Accepting an endpoint-less stopped container, suppressing counters or
substituting the recreated bridge would violate the recovery contract.

## Engine and repeated inventory

Verified endpoint: `npipe:////./pipe/dockerDesktopLinuxEngine`.
Engine 29.1.3, Linux/x86_64, daemon ID
`26787845-28d5-4818-bce1-63754faad996` matches the accepted daemon.

Two separately captured sanitized inventory snapshots have identical complete
observed hashes:
`698d1646f8cdd77e92b5e019b5d042b351d83a82e8ee782fe2ff449696f082ad`.
Their target/network projections also match. This observed hash includes all ten
containers; it is not a replacement accepted baseline.

Accepted baseline remains
`c6908cfa5c432e442ff9c36cb6a014fa6ee674a7db404e685da20c22e6cb5738`.
Its file hash remains
`A4867EF8FA4EDAB826307FFBABB114FDF4521A40803CD73AB0CF5184D904F11B`.

| Historical resource set | Exact result                                                |
| ----------------------- | ----------------------------------------------------------- |
| Nine container IDs      | All retained; eight complete records unchanged, one changed |
| Ten volumes             | All names and complete fingerprints unchanged               |
| Six network names       | All retained; four complete records unchanged, two changed  |
| Container additions     | Only the exact previously owned D1-D container              |
| Network identities      | Five retained IDs; default bridge replaced                  |

The eight unchanged container records include the original D1-B/C disposable
target, which remains excluded from reuse. No existing resource was restored or
changed by this investigation.

## Field-level differences

The structured evidence lists every historical resource individually. Changes are:

1. **D1-D target:** `State.Status=exited`, `Running=false`, `Pid=0`, exit code 255,
   finish time above, zero restarts, `OOMKilled=false`, empty error string.
   Original start time remains `2026-10-30T19:47:50.604906404Z`.
   Recorded health status is `starting`; it does not establish server availability.
   Bridge endpoint ID `4645c41e…f1010`, IP `172.17.0.2`, gateway `172.17.0.1`
   and MAC `16:02:5d:b2:5c:89` are now empty; prefix length is zero. Sandbox ID/key
   are empty. Runtime `Ports` has no `5432/tcp` entry; the configured loopback
   `127.0.0.1:53780` binding remains in HostConfig but is inactive.
2. **Default bridge:** old ID
   `2753f603f6f1cc1f6f88e6a592f9a9472bd751dfa6b1d6c604f5027585fe8280`
   is replaced by
   `9b75eac12bda9bd6d1bbf997f787173407e8e43e86f2be103f089a7c87605980`.
   Created time changed from `2026-10-30T19:09:53.8049009Z` to
   `2026-10-31T19:11:21.6086923Z`. Configuration, routes/options and empty endpoint
   map otherwise match the authenticated pre-provisioning raw bridge. Counters
   are back to `IPsInUse=3`, `DynamicIPsAvailable=65533`, rather than the running
   owned target's required `4 / 65532`. The target's inactive bridge metadata
   still references the old network ID; that is not an active attachment.
3. **Historical `/market_pigeon-postgres-1`:** exact ID
   `140c34ce792149c6fc7f3dab1ebf915a3663fa8a0f804232dae1ac62f72ab1be`
   remains running. Finish time advanced to `2026-10-31T19:11:20.7640898Z`, start
   time to `2026-10-31T19:11:21.6742179Z`. Its endpoint on
   `market_pigeon_default` changed from `4bf6c34c…675ea` to `9ed3707e…ba360`,
   and MAC from `ee:45:7d:6b:f8:fe` to `02:c7:2f:f7:37:4e`.
   No other configuration, mount, resource or port difference is needed to
   reproduce its accepted configuration/network digest.
4. **`market_pigeon_default` network:** same network ID and static configuration;
   only that existing container's endpoint ID/MAC changed. Existing IP allocation
   counters and addresses are unchanged.
5. **Owned HostConfig:** only `Dns` differs, from `null` to `[]`. No DNS address
   was introduced. Other HostConfig fields, including mounts, tmpfs, resources,
   logging and configured ports, match the reviewed creation evidence exactly.

Private in-memory inverse reconstruction of just these known container fields
reproduces both historical container digests exactly, including the owned
container's entire former record when its recorded lifecycle fields are restored
in the copy. This authenticates the completeness of the enumerated digest
differences. It does **not** accept current drift, change Docker, mutate captures,
or rewrite the accepted baseline. No reconstructed object is used as a GO gate.

The synchronized exits, bridge recreation and historical container restart are
consistent with an Engine/Desktop lifecycle transition. The initiator and reason
for exit 255 remain unestablished. The bounded historical event query for this
owned ID (`19:10:50Z`–`19:12:00Z`) returned zero retained events; it provides no
independent event corroboration. Original Phase A had no raw rejected network
capture, so transient state during its exact instant cannot be reconstructed.
The recorded exit predates that attempt, and the current failure is reproducible.

## Ownership and private artifacts

Exact name `/mp-b2ba-2dfeca7d1fec41d28e210f9c013ead09`, nonce
`2dfeca7d1fec41d28e210f9c013ead09`, purpose `mp007-d1d-prepared`, creation time,
ownership labels, configured/actual pinned image, entrypoint/arguments and
environment all match. The reviewed PostgreSQL image is still cached:
`postgres:16@sha256:056b54f00419b49289227ab12d09df508543883f407fe9935a2cec430ef8aa8d`.

Original manifest remains 354 bytes, SHA-256
`1A1B278032B4FEFA161378872E04554EA1879DD168126D8012F3B81E590D8A07`.
Restricted ACLs, owner, non-reparse ancestors, CID file, creation receipt and
in-memory environment/manifest credential equality passed in both captures.
Credentials, raw inspect/environment, secret capabilities and health logs were
not exported. PostgreSQL version/system identifier were not freshly verified:
there was no container exec or database access.

## Offline validation and retained evidence

All **288 checks passed**: existing 64 inventory, 91 reconciliation and 88
allocation checks, plus 45 new targeted checks. Valid captured endpoint/IP evidence
passes the shared full-snapshot comparator; missing, extra or duplicate membership,
foreign endpoint/configuration, wrong ownership/endpoint identity and wrong used/
available counters fail closed. Repeated projection is deterministic, mutations
leave input trees unchanged, and all six raw historical network before-images
authenticate against the accepted hashes.

Existing test sources were reused; only output filenames were redirected in
memory into new reports. Historical validation reports, accepted baseline,
original failed Phase A receipt, proof and forensic evidence were not overwritten.
The offline driver made no Docker or PostgreSQL call.

New capture artifacts are the two
`tools/mp007-d1d/recovery-network-snapshot-{1,2}-2026-10-31.json` files, target
field/event and configuration-drift JSON records, and
`tools/mp007-d1d/recovery-network-reconciliation-2026-10-31.json` containing full
resource/field comparisons and source hashes. Three new read-only capture scripts
and `tools/mp007-d1d/test-recovery-network-2026-10-31.ps1` preserve reproducibility.
There were twenty bounded native Docker read commands in total, zero Docker exec
calls, zero SQL connections and zero resource mutations. One initial new diagnostic
formatter failed locally when hashing a null field after a read-only inspect;
its null handling was corrected and the bounded capture completed. The shared
comparator and all recovery/proof code remained unchanged.

## Recovery decision

**Phase A: NO-GO. Phase B: NO-GO.** The independently owned target is stopped,
its required endpoint is absent, and historical inventory has actual lifecycle
changes. Correct credentials and ownership do not restore the original server or
authorize its restart. PGDATA is tmpfs; survival of the original system and prepared
state is unverified. Continue treating the prepared transaction as retained and
unresolved until independently verified otherwise. Do not infer its resolution or
reuse an initialized replacement as the old system.

Separate lifecycle/recovery planning is required before any further execution
authorization. This reconciliation does not authorize restart, replacement,
baseline acceptance, SQL inspection or recovery. D1 operational clearance, full D5
feasibility and production B2C-B remain **NO-GO**.

Documentation change report: **added**
`docs/operations/MP-007-D1-D-RECOVERY-NETWORK-ATTESTATION.md` to record the exact
network guard failure, actual lifecycle fields, shared-comparator audit,
deterministic offline evidence and recovery blockers. Historical documentation
and the failed Phase A receipt remain unchanged. All additions are uncommitted.
