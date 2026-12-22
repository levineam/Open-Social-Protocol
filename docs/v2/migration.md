# Open Social Protocol v1 to v2 — Migration Plan

This document plans the migration of existing OpenSocial pilot users (about five users
**[Unverified]**) from Open Social Protocol v1 on **Koinos mainnet** (`deployments/mainnet.json`,
`packages/contracts`, `docs/protocol-spec.md`) to Open Social Protocol v2 on **Koinos mainnet**
(`docs/v2/core.md`, `docs/v2/records.md`, `packages/lexicons/`).

Every assumption about live user counts, live chain state, hosted R2 availability, or
unimplemented tooling is marked **[Unverified]** and must be confirmed before executing any
migration step.

## Network scope (source, target, and rehearsals)

- **Source network:** Open Social Protocol v1 on **Koinos mainnet** (`deployments/mainnet.json`,
  `chainId`: `EiBZK_GGVP0H_fXVAM3j6EAuz3-B-l3ejxRSewi7qIBfSA==`, `publications` contract
  `1CcbVwFrj4X7zTgKdNLYRgi8Vt7BtcrJJa`, plus `deployments/chat-groups/mainnet.json` for
  encrypted chat groups). User rosters and historical exports come from **mainnet history**
  (mainnet RPC / `https://api.opensocial.online`), never from Harbinger.
- **Target network:** Open Social Protocol v2 on **Koinos mainnet**, matching the v0 network
  scope in `docs/v2/records.md`.
- **Rehearsals only:** Koinos Harbinger testnet (`deployments/harbinger.json`) is used for
  **migration dry runs and tooling rehearsals only**—never assume a live user roster exists on
  Harbinger or treat a Harbinger rehearsal as user migration.

## Core constraints (read first)

### 1. v1 post IDs cannot become v2 post IDs

Protocol v1 and protocol v2 derive post identifiers from incompatible inputs:

- **v1 (`docs/protocol-spec.md` §2.1):**
  `post_id = sha256("osp/v1/post-id" || chain_id || u32be(protocol_version) || author(25) || u64be(sequence) || sha256(envelope_bytes))`.
  Edits reuse the same `post_id` and increment `version_number` with
  `previous_version = latest content_hash`.
- **v2 (`docs/v2/core.md`, `docs/v2/records.md`):**
  `post_id` is the 32-byte SHA-256 digest of version 1's **canonical DAG-CBOR AT record**
  (`online.opensocial.post`), which cannot be chosen to match an existing v1 hash.

Because a v1 `post_id` cannot become a v2 `post_id`, each migrated public post needs a
permanent, verifiable mapping from its v1 post ID (and v1 version number) to its v2 AT record
**that survives deletion of the AT record from a PDS**.

This plan uses two complementary mechanisms—neither requires any change to `OSP v2 core`:

1. **In-record `legacy` metadata** (proposed lexicon addition — **not yet in `packages/lexicons/`**),
   so every live migrated AT record cryptographically commits to its v1 origin inside its
   canonical DAG-CBOR `fingerprint`.
2. **A public migration manifest** (proposed — **not in this PR**), so the mapping remains
   durable and independently verifiable against Koinos history even after an AT record is
   deleted.

#### Proposed `legacy` field (proposed lexicon addition — NOT yet in `packages/lexicons/`)

> **Status:** The `legacy` object below is a **proposed addition** to `online.opensocial.post`
> and is **not yet present** in `packages/lexicons/online.opensocial.post.json`. It must be
> reviewed and added to the lexicon before any migration writer emits it.

Each migrated v1 public post version would carry an optional `legacy` object inside its
`online.opensocial.post` record (and therefore inside the canonical DAG-CBOR bytes hashed into
its v2 `fingerprint` and `cid`):

```json
{
  "$type": "online.opensocial.post",
  "text": "Original public post text from v1.",
  "createdAt": "2026-09-20T14:30:00Z",
  "legacy": {
    "osp_v1_post_id": "<64-char lowercase hex of v1 post_id>",
    "osp_v1_version": 3,
    "skipped_private_versions": 2,
    "chain_id": "EiBZK_GGVP0H_fXVAM3j6EAuz3-B-l3ejxRSewi7qIBfSA=="
  }
}
```

| Field | Type | Required on migrated posts | Purpose |
| --- | --- | --- | --- |
| `legacy.osp_v1_post_id` | `string` (64-char lowercase hex) | Yes | Original 32-byte v1 `post_id` from `publications`. |
| `legacy.osp_v1_version` | `integer` (>= 1) | Yes | Original 1-based v1 `version_number` (`published_event.version_number`) of this migrated public version. |
| `legacy.skipped_private_versions` | `integer` (>= 1) | First migrated v2 version only, when earlier v1 versions were private (omitted when 0) | Count of private earlier v1 versions preceding the first migrated public version. Carries **only a count—no content, ciphertext, or private metadata**. |
| `legacy.chain_id` | `string` | Yes | Koinos `chain_id` (base64url multihash from `chain.get_chain_id`, mainnet `EiBZK_GGVP0H_fXVAM3j6EAuz3-B-l3ejxRSewi7qIBfSA==`) on which the v1 publication was recorded. |
| `legacy.reply_to` | `string` (64-char lowercase hex) | Replies only (must be omitted on non-replies) | Original v1 `reply_to` (`post_id` of the v1 parent post). See [rule 2](#2-v1-replies-do-not-record-the-exact-parent-version-so-never-invent-one). |

#### Private earlier versions (public-only migration rule)

In v1 (`packages/contracts/publications/assembly/Publications.ts`), an edit may change a post's
`audience` (for example, a post initially published to `friends` or `custom` may be edited
later to `audience = everyone`, or a public post may have later private edits):

- **Current visibility decides (narrowed rule).** Migrate a post only if its current (latest) v1
  version is `audience = everyone`. If the current version is private (`friends`, `custom` or a
  private collection), nothing of that post is published to v2, not even earlier public
  revisions; the whole post goes only to the owner's encrypted archive. This matches v1, which
  requires access to the current version before opening earlier revisions
  (`apps/web/src/api/decrypt.ts`). The rules below apply only to posts whose current version is
  public.
- **Migrate only public versions; never expose a private revision.** Only eligible
  `audience = everyone` versions are exported to AT Protocol and anchored on `OSP v2 core`.
  Private (`friends`, `custom`, or private-collection) revisions and their contents are never
  migrated to public v2 records and remain exclusively in the author's owner-only encrypted
  archive.
- **Start the v2 chain at the first public v1 version.** If a v1 post's earlier versions were
  private and a later edit made it public (say, versions 1–2 were private and version 3 was the
  first public version), the migrated v2 chain begins at that first public v1 version: it is
  anchored as **v2 version 1** (omitting `previous`, with v2 `post_id` equal to its own
  fingerprint), carries `legacy.osp_v1_version = 3`, and carries
  `legacy.skipped_private_versions = 2` (a count only, with no content).
- **Order migrated public versions consecutively in v2.** Every eligible public version of the
  v1 post is migrated in strict ascending order of its v1 `version_number`
  (`v_1 < v_2 < ... < v_k`): the first migrated public version (`v_1`) omits `previous`; each
  subsequent migrated public version (`v_i` for `i > 1`) sets `previous` to the immediately
  preceding migrated public v2 record (`v_{i-1}`), carries its own `legacy.osp_v1_version = v_i`,
  and omits `legacy.skipped_private_versions`. Thus v2's linearized edit chain advances
  consecutively (`v2 version 1, 2, ..., k`) even when v1 `version_number` skips private
  revisions.
- **Display honestly to readers:** When a migrated post's v2 version 1 carries
  `legacy.skipped_private_versions` (or `legacy.osp_v1_version > 1`), readers display a clear
  notice in the post's version history—**"earlier private versions not migrated"** (optionally
  showing the count, e.g., `"2 earlier private versions not migrated"`)—without revealing any
  private content or metadata. Any non-consecutive jump in `legacy.osp_v1_version` between two
  migrated public versions indicates intervening non-public or unmigrated v1 revisions that are
  likewise never exposed.

#### Proposed durable public migration manifest (proposed — NOT in this PR)

> **Status:** The migration manifest below is **proposed and is not included in this PR**. It
> requires **no `OSP v2 core` contract change** and will be added in a later change (for
> example, `deployments/v2-migration-manifest.json`) when the mainnet migration is executed.

Storing `legacy` only inside `online.opensocial.post` AT records is not durable on its own:
if a user later deletes an AT record from their PDS, the record body disappears while the
Koinos `OSP v2 core` anchor retains only `(author, at_uri, fingerprint, ...)` and no legacy v1
ID.

To ensure the v1-to-v2 mapping survives AT record deletion:

- **Publish a public migration manifest** listing one row for **every migrated post version**
  with:
  - `chain_id` — base64url Koinos chain ID of the v1 source deployment
  - `v1_post_id` — 64-char lowercase hex v1 `post_id`
  - `v1_version` — 1-based v1 `version_number`
  - `v2_author` — Base58Check 25-byte Koinos account address
  - `v2_at_uri` — AT URI of the migrated v2 `online.opensocial.post` record
  - `v2_fingerprint` — 64-char lowercase hex SHA-256 of the canonical DAG-CBOR v2 record

```json
{
  "chain_id": "EiBZK_GGVP0H_fXVAM3j6EAuz3-B-l3ejxRSewi7qIBfSA==",
  "v1_post_id": "<64-char lowercase hex>",
  "v1_version": 3,
  "v2_author": "<Base58Check 25-byte Koinos address>",
  "v2_at_uri": "at://<did>/online.opensocial.post/<tid>",
  "v2_fingerprint": "<64-char lowercase hex>"
}
```

- **Distribution and integrity:** Commit the manifest to this repository (for example,
  `deployments/v2-migration-manifest.json`, added in a later change, not this PR), publish the
  same file as a static file, and record its SHA-256 digest in the migration notes so any
  mirror or archive can be verified against that digest.
- **Archived record bytes:** Publish, alongside the manifest, the canonical DAG-CBOR bytes of every
  migrated v2 record (for example as one CAR file whose digest is also recorded in the migration
  notes). The manifest's digest proves only that the file is unaltered; it cannot prove that a row's
  v1 ID really corresponds to its v2 record. The archived bytes can: hashing a row's bytes must give
  its anchored `v2_fingerprint`, and the `legacy` object inside those bytes must name the same
  `v1_post_id` and `v1_version`. A row without archived bytes is reported as unverified. Note that this archive keeps a public copy of each migrated post's text even if the author later deletes the AT record; users should be told this before they agree to migrate public posts.
- **Independent verification after deletion (no contract change needed):** Because each
  `v2_fingerprint` is permanently anchored on Koinos in `OSP v2 core` and cryptographically
  commits to the migrated AT record's `legacy` field, readers can verify any manifest row
  against permanent Koinos history even after the AT record is gone:
  1. Check the manifest file's SHA-256 against the digest recorded in the migration notes.
  2. Confirm `(v2_author, v2_fingerprint)` is anchored on Koinos `OSP v2 core` with matching
     `at_uri == v2_at_uri`.
  3. Confirm `(v2_author, v1_post_id, v1_version)` exists as a public
     `osp.publications.published` event on `chain_id`.
  4. Hash the archived (or still-live) canonical DAG-CBOR bytes for the row to `v2_fingerprint`,
     and confirm their `legacy` object names the row's `v1_post_id` and `v1_version`. This step is
     required: steps 1–3 alone show that both publications exist under the same author, not that
     they correspond, so a row that cannot pass step 4 is unverified.

**How readers verify `legacy`:**

1. Verify the migrated record under the standard v2 six-step reader checklist (`docs/v2/records.md`).
2. Look up the author's v1 `osp.publications.published` history on `legacy.chain_id` for
   `(author, legacy.osp_v1_post_id, legacy.osp_v1_version)`.
3. Confirm the v1 event was authored by the same 25-byte Koinos address, was public
   (`audience = everyone`), and matches the migrated post body (inline `text` for short posts,
   or the verified UTF-8 `body` blob for long-form posts) and timestamp (after hydrating any
   `OSPREF1\0` / `text_ref` content reference from v1 storage).
4. **Verify reply attribution:** Compare `legacy.reply_to` against `published_event.reply_to`
   in the original v1 publication event. If the v1 event has a non-empty `reply_to`,
   `legacy.reply_to` **must** be present and equal to the lowercase hex encoding of that exact
   32-byte v1 parent `post_id`; if `published_event.reply_to` is empty, `legacy.reply_to` must
   be absent. Treat any mismatch as a verification failure.
5. **Verify public-only version ordering and skipped private count:** Confirm that migrated
   versions of the same v1 post appear in strict ascending order of `legacy.osp_v1_version`
   along the v2 `previous` chain (`previous` omitted on the first migrated public version;
   each subsequent migrated public version sets `previous` to the immediately preceding
   migrated public v2 record), that every referenced v1 version has `audience = everyone`, and
   that on v2 version 1, `legacy.skipped_private_versions` (when present) equals the count of
   non-public v1 versions preceding `legacy.osp_v1_version` (and is omitted when there are
   none). When `legacy.skipped_private_versions` is present (or `legacy.osp_v1_version > 1` on
   v2 version 1), display **"earlier private versions not migrated"**.
6. When a public migration manifest is present, confirm the row
   `(chain_id, v1_post_id, v1_version, v2_author, v2_at_uri, v2_fingerprint)` matches both the
   Koinos anchor and the verified `legacy` fields (and after PDS deletion, verify the row
   against Koinos history as described above).

### 2. v1 replies do not record the exact parent version, so never invent one

In v1 (`packages/proto/osp/publications.proto`), `post_record.reply_to` and
`published_event.reply_to` record only the parent's `post_id`—they do **not** store the exact
parent version (`content_hash`) that was current when the reply was written. (Although
`publish_arguments.reply_parent_version` existed as an optional submission-time snapshot guard
for encrypted replies, no parent version hash is persisted in `post_record` or
`published_event`.) Guessing a parent version from block timestamps is unsafe because edits
and replies can race or be reordered.

Therefore:

- **Never fabricate a v2 `reply` reference (`#replyRef`) for a migrated v1 reply.** A v2
  `reply` requires an exact parent `cid` and `parent_fingerprint` anchored on `OSP v2 core`,
  which v1 history cannot prove.
- **Record `legacy.reply_to` instead.** Migrated v1 replies omit `reply` (and anchor with empty
  `parent_author`, `parent_post_id`, and `parent_fingerprint` on `OSP v2 core`) and carry
  `legacy.reply_to` set to the 64-char lowercase hex v1 parent `post_id`.
- **Display honestly.** Readers encountering `legacy.reply_to` show the post as:
  **"reply to an earlier post (version unknown)"**. If the reader has indexed a migrated v2
  post (or v1 archive record) whose `legacy.osp_v1_post_id` matches `legacy.reply_to`, it may
  link to that post while still stating clearly that the exact replied-to version is unknown.

## Per-user migration checklist

With a small pilot cohort (~5 users **[Unverified]**), migration is run user by user with
explicit verification gates—never as a silent batch job. Every user must pass all five gates
before their migration is considered complete:

1. **Keep the Koinos address:**
   - The user retains their existing 25-byte Koinos account address and signing authority. Do
     not create a replacement chain identity.
   - Verify the user can sign a challenge or transaction with their Koinos account authority
     before starting (for hosted-account users, confirm portable identity recovery via
     `apps/accounts` works first) **[Unverified: confirm all pilot users still have vault/seed
     or hosted-account recovery access]**.
2. **Verify the Nickname:**
   - Query the existing Koinos Nicknames contract and confirm the user's handle resolves to
     their 25-byte Koinos address (or record explicitly that the user has no Nickname)
     **[Unverified: live Nicknames bindings for pilot accounts not yet checked]**.
3. **Authorize the AT link:**
   - Provision or select the user's `did:plc:` AT Protocol account (`did:web` is out of scope
     in v0). **[Unverified: PDS hosting arrangement—self-hosted, managed, or third-party PDS—is
     not yet chosen.]**
   - Write `at://<did>/online.opensocial.link/self` naming the user's `koinosAccount`.
   - Have the user authorize `register(account, at_did)` on `OSP v2 core` using their Koinos
     account authority.
   - **Caution:** `register` is set-once in v0 (`docs/v2/core.md`); double-check the exact
     `did:plc:` string before signing because relinking is out of scope in v0.
   - Verify the two-way link with an independent reader before migrating any posts.
4. **Confirm the public history:**
   - Export only posts whose current v1 version is `audience = everyone`, and within them only
     eligible `audience = everyone` v1 versions authored by the user from
     Koinos mainnet history, checking each post's current v1 lifecycle state (not only individual versions or events) and excluding posts that are currently `deleted` or `author_hidden`, and their versions, unless the user
     explicitly opts in, and **never** converting private (`friends`, `custom`, or
     private-collection) revisions into public v2 records. If a post started private and became
     public on a later edit, start its migrated v2 chain at the first public v1 version with
     `legacy.osp_v1_version` and `legacy.skipped_private_versions` (count only, no content).
   - Review the export list with the user (checking post counts, public revision chains, any
     posts with skipped earlier private versions, any long-form posts over 40,000 bytes /
     10,000 graphemes that will migrate as AT `body` blobs with a short plain-text preview in
     `text`, any posts carrying attachments, and replies carrying `legacy.reply_to`).
   - Once the `legacy` lexicon addition is finalized, publish each eligible public version in
     strict ascending `legacy.osp_v1_version` order to the user's AT repository and anchor it
     on `OSP v2 core` on Koinos mainnet.
   - Confirm every migrated post passes the v2 reader verification checklist and matches its v1
     `Publications` event under `legacy` cross-checking—including verifying `legacy.reply_to`
     equals `published_event.reply_to` for replies (and is absent on non-replies), and record
     every migrated version in the proposed public migration manifest.
5. **Successfully open an owner-only encrypted archive of everything not migrated:**
   - The archive must hold every piece of the user's v1 data that isn't published to v2, public as well as private: unmigrated public posts and revisions (including earlier public revisions of now-private posts and media-bearing posts), all media attachments, and relationship lists. Old storage is shut off only after this archive opens.
   - Export all private content the user can decrypt locally—friends-only posts,
     custom-audience posts, skipped private earlier revisions of public posts,
     private/collection media, on-chain `messaging` history, and encrypted off-chain chat
     history and attachments served by `apps/chat`—using the user's own keys on the user's
     device. No server or migration operator may handle plaintext private content or private
     keys.
   - Package the export into an **owner-only encrypted archive** encrypted to a key or
     passphrase controlled exclusively by the user **[Unverified: archive format and export
     tool are not yet implemented]**.
   - **Mandatory open test:** Before signing off on this step, the user must independently
     decrypt and open the archive on their own machine and confirm they can read sample private
     posts, media, and messages. An archive that has not been opened and verified does not
     count as a backup.

## Service retention and non-migrating users

### Keep old services running until all checks pass

Do **not** shut down or modify v1 infrastructure during migration. Keep every one of these v1
services and stores operating until **every participating user** has completed all five checks
above:

- **Account-recovery / hosted-account service (`apps/accounts`, `@osp/accounts`):** keep the
  service (`https://accounts.opensocial.online`) and its data store (`OSP_ACCOUNTS_DATA_DIR`,
  default `./data/accounts`) running so hosted-account users can sign in and complete portable
  identity recovery for their Koinos keys.
- **Encrypted chat relay and its storage (`apps/chat`, `@osp/chat`):** keep the encrypted chat
  relay (`deployments/chat-groups/mainnet.json`), its SQLite database (`OSP_CHAT_DB`, default
  `data/chat-mainnet.sqlite`), and its encrypted attachment storage (`OSP_CHAT_FILES` /
  `data/chat-files` on disk or R2 `osp-chat/<contract>/...`) running so users can export their
  current encrypted chat history and attachments.
- **v1 Koinos indexer (`apps/indexer`, `@osp/indexer`):** keep mainnet indexing and query APIs
  (`https://api.opensocial.online`) running.
- **v1 Mana sponsor (`apps/sponsor`, `@osp/sponsor`):** keep mainnet sponsorship
  (`https://sponsor.opensocial.online`) running; keep `OSP v2 core` sponsorship allowlisting
  additive—do not remove v1 contract entry points from the sponsor while v1 exports or reads
  are still in flight.
- **Hosted content and media storage:** keep the R2 content and media buckets
  (`OSP_CONTENT_PUBLIC_URL` / `OSP_MEDIA_R2_PUBLIC_URL`) serving all `OSPREF1\0`, `text_ref`,
  and `media_ref` objects.
- **v1 read-only web client (`apps/web`, `@osp/web`):** keep read-only v1 access available for
  side-by-side verification during migration.

On-chain v1 contract state and events remain on Koinos mainnet permanently even after hosted
v1 services are retired.

### Plan for anyone who does not migrate

A pilot user may decline to migrate, be unreachable, or have lost their Koinos keys:

- **Never migrate on someone's behalf:** Only the account owner can authorize
  `register(account, at_did)` and control their AT repository. Operators must never forge or
  proxy an AT link or republish another user's v1 posts under a different account.
- **Preserve v1 history untouched:** Their v1 on-chain records stay intact on Koinos mainnet.
  Do not call lifecycle mutations or delete their hosted account recovery data, encrypted chat
  history, or R2-hosted public/encrypted objects prematurely.
- **Grace window and self-service export:** Keep read-only v1 access and recovery/export
  services—`apps/accounts` (hosted identity recovery), `apps/chat` and its SQLite/attachment
  storage (encrypted chat history), `apps/indexer`, hosted R2 content/media storage, and the
  self-service export tool—available for a clearly announced notice period after active users
  finish migrating (suggested minimum 90 days **[Unverified: exact retention window and hosting
  budget not yet approved]**).
- **Cross-references from migrated replies:** If a migrating user replied in v1 to a post by a
  non-migrating user, the migrated reply still carries `legacy.reply_to` (the v1 `post_id`) and
  renders as `"reply to an earlier post (version unknown)"`, with an optional read-only link to
  the v1 post while v1 history is reachable.

## Attachments, follows, and communities: defined vs. deferred

| Area | Status in v1 | Status in v2 v0 | Migration handling |
| --- | --- | --- | --- |
| **Plain-text & long-form public posts & edits** | `osp.envelope.content` (inline or R2 `OSPREF1\0` / `text_ref` up to 100k chars) | **Defined:** `online.opensocial.post` inline UTF-8 `text` up to 40,000 bytes / 10,000 graphemes, or long-form UTF-8 Markdown `body` blob up to 2 MiB (2,097,152 bytes) with a short plain-text preview in `text` and optional `figures`, plus optional `langs`, `title`, `publishedAt`, `canonicalUrl`, `previous`, `reply` | Migrate all public text posts with proposed `legacy` metadata: posts within 40,000 bytes / 10,000 graphemes migrate inline in `text`; longer public posts (v1 allows up to 100k chars, well within v2's 2 MiB `body` blob limit) migrate as long-form records carrying their full UTF-8 body in an AT Protocol `body` blob (`text/markdown`) and a short plain-text preview in `text`. |
| **Attachments (media, blobs, rich-text facets)** | `media_ref` (up to 8 refs/post), hosted R2 photos/audio/music/voice/video, polls, quoted shares | **Deferred (except article `figures`):** article `figures` referenced by a Markdown `body` are defined (`docs/v2/records.md`); general media attachments (galleries, audio, video), rich-text facets (links, mentions), polls, and quote embeds are out of scope in v0 (`docs/v2/records.md`, `docs/v2/overview.md`) | Do not drop media silently. Include all user-owned media and metadata in the owner-only encrypted archive, keep v1 R2 blobs hosted during the retention window, and defer migrating media-bearing posts (or migrate text with explicit user consent noting media is archived in v1) until the v2 general attachment lexicon is defined. |
| **Follows (and friendships / blocks)** | On-chain `relationships` contract: unilateral `follow`/`unfollow`, mutual friendships (`friends` audience epochs), and owner-only `block` | **Deferred:** `OSP v2 core` v0 excludes social graph edges (`docs/v2/core.md`); follows on AT are proposed (`docs/v2/overview.md`) | Export each user's v1 follow, friend, and block lists from v1 `relationships` state into their personal archive so they can re-establish follows once the AT follow lexicon ships. v1 `relationships` remains readable on-chain. |
| **Communities** | On-chain `communities` contract: scoped expiring roles (`guest`..`owner`, `banned`), policy hashes, moderation labels, time-locked transfers | **Deferred:** no community contract or lexicon exists in v2 v0 (`docs/v2/core.md`, `docs/v2/overview.md`) | Do not migrate community role state or moderation labels into v2 v0. Audit whether any pilot posts belong to a v1 community or private `collection_id` before migration; never export community-scoped or private-collection posts to public v2: v1 requires a `custom` audience for private collections, so they go only to the owner's encrypted archive, under the public-only rule above **[Unverified: check whether any pilot communities exist]**. |
| **Private posts, direct messages, reactions, tokens/rewards** | Encrypted `friends`/`custom` envelopes, `messaging` (v1 & private messaging v2), `apps/chat` encrypted chat relay/groups, `publications.react`, `token` (OSAT / Support) | **Deferred:** private messaging and rewards are proposed follow-on layers (`docs/v2/overview.md`); reactions are not yet defined in v2 v0 | Capture decryptable private posts, on-chain messages, and `apps/chat` history/attachments in the verified owner-only encrypted archive. Leave v1 reactions and v1 token balances on v1 without migrating them into `OSP v2 core`. |

## Unverified items (must check before executing)

The following items are **unverified** as of this plan and must be confirmed against live
mainnet systems before migrating any account:

1. **Pilot user count and mainnet roster:** "About five users" is an estimate **[Unverified]**;
   derive the exact list of active Koinos accounts from **Koinos mainnet history**
   (`deployments/mainnet.json`, mainnet indexer `https://api.opensocial.online`, and mainnet
   `identity` / `publications` events). Do not look for or assume a Harbinger roster.
2. **Per-user content inventory:** Counts of public posts, edit histories (including posts
   whose earlier versions were private before a public edit), replies, long-form posts over
   40,000 bytes / 10,000 graphemes (which migrate via AT `body` blobs), media attachments,
   private posts, private messages (`messaging` and `apps/chat`), follows/friends, and
   communities per user **[Unverified]**.
3. **Key and Nickname readiness:** Whether every pilot user still has working Koinos account
   signing access (directly or via `apps/accounts` portable identity recovery), encryption
   vault keys, and a registered Koinos Nickname **[Unverified]**.
4. **R2 content/media and chat storage availability:** Whether every historical `OSPREF1\0`
   envelope, `text_ref`, and `media_ref` object in R2—and every `apps/chat` SQLite record and
   encrypted attachment—for pilot accounts is still retrievable and hash-verified
   **[Unverified]**.
5. **Mainnet v2 deployment addresses:** The source is v1 on Koinos mainnet
   (`deployments/mainnet.json`) and the v2 target is **Koinos mainnet** (per
   `docs/v2/records.md` for v0; Harbinger is for rehearsals only). The deployed mainnet
   `OSP v2 core` contract address (currently implemented and tested offline per
   `docs/v2/overview.md`) and the Koinos Nicknames mainnet contract address remain
   **[Unverified]**.
6. **AT PDS hosting choice:** Where migrating users' `did:plc:` repositories will be hosted
   (self-hosted PDS, managed PDS, or third-party PDS) **[Unverified]**.
7. **Lexicon, manifest, and tooling prerequisites:** Adding the proposed `legacy` object
   (including `skipped_private_versions`) to `packages/lexicons/online.opensocial.post.json`
   and to `docs/v2/records.md` (so independent readers verify `legacy` and show migrated replies
   as "reply to an earlier post (version unknown)" rather than as standalone posts),
   building the migration writer + v1 cross-checker (including `legacy.reply_to` checks),
   producing and publishing the proposed public migration manifest (for example,
   `deployments/v2-migration-manifest.json` + static copy + SHA-256 recorded in migration
   notes), and building/testing the owner-only encrypted archive exporter/opener
   **[Unverified — not yet implemented]**.
8. **Post-migration retention window:** Exact shutoff schedule and hosting commitment for
   read-only v1 services (`apps/accounts`, `apps/chat` and its storage, `apps/indexer`,
   `apps/sponsor`, R2 content/media storage, `apps/web`) and non-migrating users
   **[Unverified]**.
