# Open Social Protocol v2 — Quickstart

This walkthrough runs the offline cross-app conversation example in
[`apps/osp-v2-example/`](../../apps/osp-v2-example/README.md), explains its output, and maps
each piece to the OSP v2 specifications.

## Prerequisites

- **Node.js 24+**
- **No `npm install`, no build step, and no network access.** The example uses Node built-in
  modules only and is intentionally excluded from the root `package.json` workspaces.

## 1. Run the example and tests

From the repository root:

```sh
node apps/osp-v2-example/run.mjs
node --test "apps/osp-v2-example/test/*.test.mjs"
```

Optional: write (or regenerate) the materialized JSON fixtures in
`apps/osp-v2-example/fixtures/` (`accounts.json`, `anchor-log.json`, `records.json`, and
`expected.json`) from `fixtures/story-source.json`:

```sh
node apps/osp-v2-example/fixtures/generate.mjs
```

If those JSON files are not on disk, `run.mjs` and the tests encode the exact same fixture in
memory with `lib/dagcbor.mjs`. When they are present on disk, the tests assert that the stored
fingerprints and CIDs match the encoder output byte-for-byte.

## 2. Read the output step by step

`run.mjs` plays through a five-step public conversation between **Alice (App A)** and
**Ben (App B)**, running the full six-step reader verification checklist at each stage.

### Header — Synthetic participants and two-way links

The opening lines display each participant's synthetic 25-byte Base58Check Koinos account
address paired with their synthetic `did:plc:` identifier. Neither chain nor AT repository is
trusted alone: verification requires the Koinos account record (`get_account`) and the AT
repository's `online.opensocial.link/self` record to name each other.

### Step 1 — Alice (App A) posts version 1

Alice publishes `"The footbridge is open."` under her AT repository
(`at://<alice_did>/online.opensocial.post/<tid>`) and anchors its SHA-256 fingerprint on
Koinos.

- `CID` begins with `bafyrei` (multibase `b` + base32 lowercase encoding of CIDv1 `0x01`,
  `dag-cbor` `0x71`, `sha2-256` `0x12`, digest length `0x20`, plus the 32-byte digest).
- `Fingerprint` is that same 32-byte SHA-256 digest in lowercase hex.
- `Post ID` equals `Fingerprint` because this is version 1 (`previous` is omitted).
- All six checklist items print `[PASS]`.

### Step 2 — Ben (App B) replies to Alice's exact version 1

Ben uses a separate application (App B) to reply `"Is the ramp open too?"`. His record
includes a `reply` object carrying Alice's version 1 `uri`, `cid`, `postId`, and Koinos
`author` address.

- The reader derives `parent_fingerprint` directly from `reply.cid` rather than trusting a
  separate fingerprint field.
- Step 6 (`reply_parent`) confirms that `reply.uri` / `reply.postId` / `reply.author` /
  `reply.cid` match the anchored reply parent and recursively verifies Alice's version 1 through
  the full six-step checklist (including Alice's two-way account link, canonical DAG-CBOR
  digest/CID, lineage, head status, and any ancestor reply parent).

### Step 3 — Alice (App A) edits her post to version 2

Alice edits her post to `"The footbridge is open. The ramp is closed until Friday."`. In OSP
v2, edits never overwrite earlier AT records:

- Version 2 is stored under a new TID with a new `CID` and new `Fingerprint`.
- Its `previous` reference names version 1 (`uri`, `cid`, `postId`).
- It inherits `post_id` from version 1, advances `version` to `2`, and becomes the post's
  current `head_fingerprint` (`current head (version 2 of 2)`).

### Step 4 — Both App A and App B independently verify the conversation

Two independent reader passes (`App A reader` and `App B reader`) verify the exact same Koinos
anchor log and AT records without talking to each other's backend:

- Both see Alice's post head is version 2 of 2 (`"The footbridge is open. The ramp is closed
  until Friday."`).
- Both see version 1 of 2 is now an older version (`isHead=false`).
- Both see Ben's reply (`"Is the ramp open too?"`) pinned to version 1 (`isHead=false`,
  `"The footbridge is open."`), so neither app misrepresents Ben as asking whether the ramp is
  open after Alice already said it was closed.

### Step 5 — Version 1's AT record is removed from Alice's PDS

Alice's version 1 AT record is deleted from the synthetic PDS while the Koinos anchor log
remains unchanged:

- Alice's version 1 entry is reported as `status=unavailable (anchored_record_unavailable)` with
  `text=null`.
- Alice's version 2 entry remains `status=confirmed` (`isHead=true`).
- Ben's reply is marked `status=unconfirmed (parent_unavailable)` because a reply is never
  confirmed against an unverified or unavailable parent, while still listing the reply and its
  parent context (`version 1 of 2`, `status=unavailable (anchored_record_unavailable)`,
  `text=null`).
- **Crucially, version 2's newer text is never shown in place of version 1.**

### What `node --test "apps/osp-v2-example/test/*.test.mjs"` adds

Beyond checking the five-step story and CLI output, `test/example.test.mjs` verifies:

- Canonical DAG-CBOR test vectors (unsigned/negative integers, arrays, booleans, null, and map
  keys sorted by UTF-8 byte length then bytewise).
- Canonical CIDv1 encoding/decoding and rejection of malformed or non-canonical CIDs.
- Reporting altered/tampered PDS records as `unavailable` (`anchored_record_unavailable`) with
  `text=null` (both when the original CID is left intact and when a new unanchored CID is
  recomputed), confirming nothing against altered bytes, and marking replies to an altered
  parent `unconfirmed` (`parent_unavailable`) with `parentContext` set to `unavailable`
  (`anchored_record_unavailable`).
- Failure when a two-way account link breaks (`two_way_link_mismatch` on the author's posts
  and `parent_unavailable` on replies targeting them, with `two_way_link_mismatch` on the
  parent context).
- Recursive ancestor verification on nested replies (removing a grandparent marks both the
  parent reply and the nested reply `parent_unavailable`).
- Rejection when a `reply` carries an explicit `fingerprint` field that disagrees with
  `reply.cid`'s embedded SHA-256 digest (`explicit_reply_fingerprint_mismatch`).

## 3. Protocol mapping

| Example piece | Protocol concept | Normative reference |
| --- | --- | --- |
| `lib/dagcbor.mjs` (`encodeDagCbor`, `fingerprintHex`, `cidForRecord`, `parseCid`) | Canonical DAG-CBOR serialization; `fingerprint = sha256(canonical_dag_cbor(record))`; CIDv1 (`0x01 0x71 0x12 0x20` + 32-byte digest) as the single source of truth | [`docs/v2/records.md`](records.md#exact-bytes-hashed-for-fingerprint) |
| `fixtures/story-source.json` + `online.opensocial.link/self` records | Singleton account link record (`key: literal:self`) paired with `register(account, at_did)` | [`packages/lexicons/online.opensocial.link.json`](../../packages/lexicons/online.opensocial.link.json), [`docs/v2/core.md`](core.md#write-methods) |
| `online.opensocial.post/<tid>` records (`previous`, `reply`) | Immutable post version records (`key: tid`) with `#versionRef` and `#replyRef` strong references | [`packages/lexicons/online.opensocial.post.json`](../../packages/lexicons/online.opensocial.post.json), [`docs/v2/records.md`](records.md#record-types) |
| `anchorLog` (`version_anchored` JSON list) + `createKoinosCoreView` | Ordered `opensocial.version_anchored` contract events and `get_account`, `get_version`, `get_post` contract reads | [`docs/v2/core.md`](core.md#storage-keys), [`docs/v2/core.md`](core.md#events) |
| `lib/verify.mjs` (`verifyAnchoredVersion`, checks 1–6) | Six-step reader verification checklist (two-way link, digest + anchor, URI/DID/author match, version lineage, post head status, reply parent) | [`docs/v2/records.md`](records.md#reader-verification-checklist) |
| `lib/verify.mjs` (`verifyAnchorLog` threading) | Version-pinned thread layout: replies nest under the exact `parent_fingerprint` node they answered | [`docs/v2/records.md`](records.md#thread-layout) |
| Step 5 (`status: "unavailable"`, `reason: "anchored_record_unavailable"`) | Deletion visibility when discovering from Koinos contract history vs. listing PDS records directly | [`docs/v2/records.md`](records.md#rules), [`docs/v2/overview.md`](overview.md#known-limits) |

## 4. From offline example to live networks

To move from this synthetic example to a live deployment, replace the three local stand-ins:

1. **DID resolution:** Resolve `did:plc:` author DIDs through the PLC directory to discover
   each author's PDS endpoint (`did:web` author accounts are out of scope in v0).
2. **AT repository reads:** Fetch `online.opensocial.link/self` and
   `online.opensocial.post/<tid>` from each author's PDS (`com.atproto.repo.getRecord`),
   keeping the exact record bytes/value and returned `cid` to verify against canonical DAG-CBOR.
3. **Koinos contract reads and history:** Page `opensocial.version_anchored` events via
   `account_history.get_account_history` and query `get_account`, `get_version`, and `get_post`
   on `OSP v2 core` (remembering `koilib`'s `camelCase` ABI field names, base64url `bytes`,
   and ABI key mapping documented in [`docs/v2/records.md`](records.md#reading-osp-v2-core)).

The full independent clean-room reader that connects to live Koinos RPC and AT Protocol
endpoints is a separate project and will be linked from
[`apps/osp-v2-example/README.md`](../../apps/osp-v2-example/README.md) once public.
