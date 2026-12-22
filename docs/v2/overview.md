# Open Social Protocol v2 — Overview

Open Social Protocol v2 (OSP v2) is the next version of Open Social Protocol. It separates
public social content from consensus ordering by pairing [AT Protocol](https://atproto.com)
repositories with one minimal [Koinos](https://koinos.io) contract:

- **AT Protocol (`online.opensocial.*`)** stores public social data—immutable post versions,
  edits, replies, and account link records—in each author's own AT Protocol repository.
- **Koinos (`OSP v2 core`)** records only what requires a shared, ordered, tamper-evident log:
  two-way account links between Koinos accounts and AT DIDs, expiring app keys authorized to
  anchor on an account's behalf, and a 32-byte SHA-256 fingerprint for each post version.

Every post version is written as an immutable AT record (canonical DAG-CBOR) and anchored on
Koinos by its AT URI and SHA-256 fingerprint. Edits create a new immutable AT record pointing
to the replaced head version; replies name the exact parent version they answer. Any client or
independent reader built solely from the published specification, record formats, and contract
ABI can verify posts directly against Koinos and the author's AT repository without relying on
any application backend.

Normative documents and schemas:

- [OSP v2 core contract specification](core.md)
- [AT Protocol record formats and reader verification](records.md)
- [Lexicon v1 schemas](../../packages/lexicons/README.md) (`packages/lexicons/online.opensocial.post.json`, `packages/lexicons/online.opensocial.link.json`)

## What changes from v1 and what stays

### What changes

| Area | Protocol v1 | Protocol v2 |
| --- | --- | --- |
| Public content storage | Canonical Protobuf envelopes (`osp.envelope.*`), inline or hosted in sponsor R2 via 44-byte `OSPREF1\0` references (`docs/content-storage.md`) | Immutable AT Protocol repository records (`online.opensocial.post`) in canonical DAG-CBOR on each author's PDS, with optional AT Protocol blobs for long-form UTF-8 Markdown bodies (up to 2 MiB) and article figures |
| Core contract surface | Multi-contract suite (`identity`, `relationships`, `publications`, `communities`, `sponsorship`, `registry`, `messaging`, `token`, plus auxiliary `chat_groups` and `claims`) | Single minimal core contract (`OSP v2 core`) for account links, expiring app keys, and post-version fingerprints |
| Post identifiers and edits | `post_id = sha256("osp/v1/post-id" \|\| chain_id \|\| ...)` with author sequences and separate idempotency keys | `post_id` is version 1's 32-byte SHA-256 fingerprint; versions keyed by `(author, fingerprint)` and posts by `(author, post_id)`; authorized identical retries are idempotent |
| Delegated signing | `identity.resolve_actor` with device capability bitmasks, device epochs, and guardian recovery | Direct Koinos account authority (`System.checkAccountAuthority`) plus expiring per-account app keys (up to 16, max 365 days) scoped to `anchor_version` |
| Event namespace | `osp.<contract>.<event>` | `opensocial.*` (`account_registered`, `app_key_added`, `app_key_revoked`, `version_anchored`) |
| Social graph, private content, and rewards | On-chain v1 modules (`relationships`, encrypted envelopes, `messaging`, `token`) | Out of scope for `OSP v2 core` v0; follows on AT, general media attachments, private messaging, and rewards are proposed follow-on layers |

### What stays

- **Koinos accounts:** The 25-byte Koinos account address remains the user's anchor identity on
  Koinos. Existing Koinos accounts whose controlling key still matches the account address can
  link directly to an AT Protocol DID via `register` without creating a new chain identity.
  Direct carryover does not apply to v1 identities that underwent guardian recovery: v1 guardian
  recovery can replace the controlling `owner` while keeping the original account address,
  whereas `OSP v2 core`'s `register` requires that address's own authority
  (`System.checkAccountAuthority`). An account whose v1 owner key was replaced through recovery
  can register directly only if the holder still controls the address's own Koinos authority;
  otherwise it needs a recovery path (proposed).
- **Usernames:** A person's username is their AT Protocol handle, such as `alice.example.com`. Apps
  show a handle only after confirming that it points to the account and that the account claims it.
  Handles can change, so they never prove who wrote a post; that comes from the linked Koinos and AT
  accounts. A regular Koinos account is enough to take part. Koinos Nicknames stay optional, and
  existing ones keep working.
- **Existing v1 history:** Deployed v1 contracts, on-chain events, content-addressed envelopes,
  and historical posts remain intact and readable. Adopting v2 does not rewrite or retire v1
  history.
- **Existing services:** Replaceable infrastructure continues to operate under the same trust
  model. However, the existing v1 Mana sponsor (`apps/sponsor/src/policy.ts`) rejects unknown
  contracts and methods, so sponsoring `OSP v2 core` transactions requires a sponsor change,
  which is proposed and not in this PR. Indexers can replay `opensocial.*` events from chain
  history, and the reference web client (`apps/web`) and browser extension (`apps/extension`)
  remain valid client surfaces as v2 support is integrated.

## Status

This PR adds only the design documents and record definitions; the implementations listed below
as tested offline live outside this PR (the core contract arrives in a later PR, and the
writer, reader, and local-node rehearsal are separate projects). No live server test has been
run against a live AT Protocol PDS or Koinos network.

| Feature | Status | Notes |
| --- | --- | --- |
| Core contract (`OSP v2 core`) | Implemented, tested offline | Koinos contract implementing `register`, `add_app_key`, `revoke_app_key`, `anchor_version`, read methods, `opensocial.*` events, and `osp:` errors (see [core.md](core.md)) |
| Record formats | Implemented, tested offline | `online.opensocial.link` and `online.opensocial.post` Lexicon v1 schemas (`packages/lexicons/`), including inline short posts, long-form UTF-8 Markdown `body` blobs (up to 2 MiB), article `figures`, canonical DAG-CBOR fingerprinting, and verification checklist (see [records.md](records.md)) |
| Writer | Implemented, tested offline | Writes immutable AT records, derives canonical DAG-CBOR SHA-256 fingerprints, and anchors versions on `OSP v2 core` |
| Second reader | Implemented, tested offline | Second reader built from the published spec, record formats, and contract ABI; verifies two-way links, digests, edit lineage, head state, and reply parents |
| Discovery from contract history | Implemented, tested offline | Pages `opensocial.version_anchored` events via `account_history.get_account_history`, discovers replies from unknown accounts, and marks missing AT records `unavailable` |
| Local Koinos node rehearsal | Implemented, tested offline | End-to-end offline verification of contract deployment, account registration, app keys, posting, editing, replying, and independent reader checks against a local Koinos node |
| Browser SDK | Proposed | TypeScript/browser package integrating AT record creation, canonical DAG-CBOR hashing, and `OSP v2 core` contract calls and verification |
| Sponsor integration | Proposed | Updating `apps/sponsor` (`apps/sponsor/src/policy.ts`) to recognize and fund `OSP v2 core` entry points |
| OpenSocial integration | Proposed | Integrating OSP v2 publishing and verified reading into `apps/web` and `apps/extension` |
| Migration tooling | Proposed | Flows to link existing v1 Koinos accounts to AT identities, a recovery path for v1-recovered accounts, and displaying v1 history alongside v2 posts |
| `did:plc` lexicon authority | Proposed | Transitioning `_lexicon.opensocial.online` authority from initial `did:web` to `did:plc` with ranked rotation keys |
| Attachments | Proposed | Rich-text facets (links, mentions) and general media attachments (galleries, audio, video) on `online.opensocial.post` (long-form Markdown `body` blobs and article `figures` are defined in [records.md](records.md)) |
| Follows on AT | Proposed | Representing unilateral follow relationships as AT Protocol records rather than Koinos contract state |
| Private messaging | Proposed | Encrypted messaging compatible with v2 accounts, coexisting with or building on v1 private messaging v2 |
| Rewards | Proposed | Optional author reward and appreciation layers on Koinos decoupled from core version anchoring |

## Namespace and domain authority

Shared OSP v2 Lexicons live under the reverse-domain NSID prefix `online.opensocial.*`
(`online.opensocial.link` and `online.opensocial.post`), governed under DNS authority
`opensocial.online`. Keeping shared records under `online.opensocial.*` ensures the protocol
remains independent of any single client application; app-specific records belong in their own
namespaces.

AT Protocol Lexicon resolution discovers schema authority through a DNS TXT record at
`_lexicon.opensocial.online` pointing to the authority DID (`did=...`) that publishes the
corresponding `com.atproto.lexicon.schema` records. Authority rollout is planned in two phases:

1. **`did:web` first:** `_lexicon.opensocial.online` initially resolves to a `did:web` identity
   under `opensocial.online` for straightforward bootstrap and publication of the v0 schemas.
2. **`did:plc` with ranked keys later:** Transition the `_lexicon.opensocial.online` authority to
   a `did:plc` identity configured with priority-ranked rotation keys so schema governance gains
   an auditable PLC operation log and resilience against single-key loss or compromise.

## Known limits

- **Single-RPC trust:** Contract-history discovery queries one Koinos RPC endpoint for both
  `account_history.get_account_history` and contract state reads. A single dishonest or
  incomplete RPC server could omit `opensocial.version_anchored` events (hiding posts or
  replies) or return fabricated contract reads that falsely confirm an unanchored AT record.
  Until an independent block-replay indexer is available, readers should use a trusted RPC
  endpoint or cross-check two independent servers.
- **Deletion visibility:** Deleting a post removes its AT record (and unreferenced blobs) from
  the author's PDS, while the Koinos anchor entry remains immutable on-chain. A reader using
  contract-history discovery surfaces missing or altered AT records as unavailable
  (`anchored_record_unavailable`), and likewise surfaces missing, altered, or oversized
  long-form `body` blobs as unavailable without substituting the short `text` preview or
  another version; a fallback reader that only lists records from known AT DIDs does not see
  deleted records at all. Neither layer guarantees cryptographic erasure of previously fetched
  public content.
- **Account link set once in v0:** `register(account, at_did)` permanently binds a Koinos
  account to one `at_did` in v0; calling `register` a second time for the same account fails,
  and relinking and account recovery are deferred. Because `OSP v2 core` cannot inspect AT
  Protocol, registration alone does not prove DID control; readers must always confirm the
  two-way link against `at://<at_did>/online.opensocial.link/self`. Author DID resolution in v0
  is limited to `did:plc` through the PLC directory (`did:web` author accounts are out of scope
  in v0).
