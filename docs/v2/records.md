# Open Social Protocol v2 — AT Protocol Record Formats

Open Social Protocol v2 (OSP v2) stores public social content in each author's AT Protocol
repository and anchors an ordered, tamper-evident log of post versions on Koinos through
[OSP v2 core](core.md). Every version of a post is written as its own immutable AT record and
never overwritten; edits create a new record referencing the replaced version, and replies
name the exact parent version they answer.

Normative Lexicon v1 JSON schemas live in `packages/lexicons/`:

- `packages/lexicons/online.opensocial.link.json`
- `packages/lexicons/online.opensocial.post.json`

## Rules

- **Namespace:** Shared OSP v2 records use the AT Protocol NSID prefix `online.opensocial.*`
  (`online.opensocial.link` and `online.opensocial.post`), under DNS authority
  `opensocial.online` (`_lexicon.opensocial.online`). Application-specific records live in
  their own namespaces.
- **Single source of truth for fingerprints:** `previous` and `reply` carry `uri`, `cid`, and
  `postId` (plus `author` on `reply`). They carry no separate `fingerprint` field because the
  32-byte fingerprint is the SHA-256 digest embedded in `cid`. Readers and writers derive the
  fingerprint from `cid`; if a record carries an explicit `fingerprint` field on `previous` or
  `reply` that disagrees with `cid`'s SHA-256 digest, the reader must mark the record
  unconfirmed.
- **Content scope (v0):** Post bodies in v0 are plain UTF-8 text (`text`, optional `langs`,
  and optional long-form metadata `title`, `publishedAt`, `canonicalUrl`). Rich-text facets
  (links, mentions) and media attachments are deferred.
- **Deletion:** Deleting a post removes the AT record from the author's PDS while the Koinos
  anchor entry remains on-chain. Readers discovering entries from Koinos contract history
  surface missing or altered records as unavailable (`anchored_record_unavailable`); readers
  that only list records from known AT accounts do not see deleted records.
  Each version is its own record, so deleting a post means removing every version's record; removing
  only the newest leaves earlier versions (and replies to them) visible as older versions.
- **Network scope (v0):** v0 links one Koinos account (mainnet).
- **DID resolution (v0):** Author DIDs are resolved through the PLC directory (`did:plc:...`)
  only. `did:web` author accounts are out of scope in v0.
- **Bluesky preview:** Because Bluesky's AppView indexes `app.bsky.feed.post`, OSP v2 records
  live in their own collection. Any Bluesky preview is a separate ordinary `app.bsky.feed.post`
  linking to a web view of the OSP v2 record; previews are off by default and opt-in per post.

## Record types

All limits follow AT Protocol Lexicon rules: `maxLength` is measured in UTF-8 bytes and
`maxGraphemes` in user-perceived grapheme clusters. All timestamps are RFC 3339 / AT
`datetime` strings in UTC.

### `online.opensocial.link` — Account link record

A singleton record in the user's AT repository (`key: literal:self`, URI
`at://<did>/online.opensocial.link/self`) declaring which Koinos account owns this AT
identity.

| Field | Type / format | Required | Limits and rules |
| --- | --- | --- | --- |
| `$type` | `string` | Yes | Must be `"online.opensocial.link"`. |
| `koinosAccount` | `string` | Yes | `minLength: 25`, `maxLength: 40`. Base58Check encoding of the author's 25-byte Koinos address (matching `account` in OSP v2 core). |
| `createdAt` | `string` (`datetime`) | Yes | `maxLength: 64`. Client timestamp when the link record was created. |

**Two-way binding:** Neither Koinos nor AT Protocol can verify the other alone. To establish
the two-way link, the Koinos account calls `register(account, at_did)` on OSP v2 core
(authorized by the account's own Koinos authority via `System.checkAccountAuthority`), which
sets `(account -> at_did)` once in v0. Readers treat the link as valid only when
`get_account(account).at_did` matches the AT repository's DID **and**
`at://<at_did>/online.opensocial.link/self` names that exact `koinosAccount`.

### `online.opensocial.post` — Immutable post version record

One record per version of a post (`key: tid`, URI `at://<did>/online.opensocial.post/<tid>`).
Editing a post writes a new record under a new TID; the previous record is never overwritten.

| Field | Type / format | Required | Limits and rules |
| --- | --- | --- | --- |
| `$type` | `string` | Yes | Must be `"online.opensocial.post"`. |
| `text` | `string` | Yes | `minLength: 1`, `maxLength: 40000`, `maxGraphemes: 10000`. Plain UTF-8 post body. |
| `createdAt` | `string` (`datetime`) | Yes | `maxLength: 64`. Client creation timestamp for this version (RFC 3339 UTC). |
| `langs` | `array<string>` (`language`) | No | Max 3 BCP-47 language tags (e.g., `["en"]`). |
| `title` | `string` | No | `minLength: 1`, `maxLength: 1000`, `maxGraphemes: 300`. Optional title for long-form posts or articles. |
| `publishedAt` | `string` (`datetime`) | No | `maxLength: 64`. Optional original publication timestamp for an article (RFC 3339 UTC). |
| `canonicalUrl` | `string` (`uri`) | No | `maxLength: 2048`. Optional canonical web URL for an article. |
| `previous` | `object` (`#versionRef`) | No | Omitted on version 1. Required on edits (version 2+); names the exact prior version this record replaces. |
| `reply` | `object` (`#replyRef`) | No | Present only on replies; names the exact parent post version being answered. |

#### Embedded reference objects

**`#versionRef` (used in `previous`):**

| Field | Type / format | Required | Limits and rules |
| --- | --- | --- | --- |
| `uri` | `string` (`at-uri`) | Yes | `maxLength: 512`. AT URI of the replaced version (must share the author's DID). |
| `cid` | `string` (`cid`) | Yes | `maxLength: 128`. AT CIDv1 (`dag-cbor`, `sha2-256`) of the replaced version's record. Its 32-byte SHA-256 digest is `previous_fingerprint` in OSP v2 core. |
| `postId` | `string` | Yes | `minLength: 64`, `maxLength: 64`. Lowercase hex of version 1's 32-byte fingerprint (matches `post_id` in OSP v2 core; equals the digest inside `previous.cid` on version 2). |

**`#replyRef` (used in `reply`):**

| Field | Type / format | Required | Limits and rules |
| --- | --- | --- | --- |
| `uri` | `string` (`at-uri`) | Yes | `maxLength: 512`. AT URI of the exact parent version record. |
| `cid` | `string` (`cid`) | Yes | `maxLength: 128`. AT CIDv1 (`dag-cbor`, `sha2-256`) of the parent version record. Its 32-byte SHA-256 digest is `parent_fingerprint` in OSP v2 core. |
| `postId` | `string` | Yes | `minLength: 64`, `maxLength: 64`. Lowercase hex of the parent post's v1 fingerprint (matches `parent_post_id` in OSP v2 core). |
| `author` | `string` | Yes | `minLength: 25`, `maxLength: 40`. Base58Check encoding of the parent author's 25-byte Koinos address (matches `parent_author` in OSP v2 core). |
| `selector` | `object` (`#textQuoteSelector`) | No | Optional passage anchor within the parent post text, using the W3C Web Annotation `TextQuoteSelector` shape. |

**`#textQuoteSelector` (optional on `#replyRef`):**

| Field | Type / format | Required | Limits and rules |
| --- | --- | --- | --- |
| `exact` | `string` | Yes | `minLength: 1`, `maxLength: 4000`, `maxGraphemes: 1000`. Exact substring copied from the parent post text. |
| `prefix` | `string` | No | `maxLength: 400`, `maxGraphemes: 100`. Optional snippet immediately preceding `exact` for disambiguation. |
| `suffix` | `string` | No | `maxLength: 400`, `maxGraphemes: 100`. Optional snippet immediately following `exact` for disambiguation. |

Together, `uri` and `cid` form an AT Protocol strong reference identifying the exact immutable
record to fetch. Because the 32-byte SHA-256 digest inside `cid` is the record's OSP v2
`fingerprint`, `postId` (and `author` on replies) supply the remaining keys required for
OSP v2 core lookups.

## Exact bytes hashed for `fingerprint`

`fingerprint` is the SHA-256 digest of the record's **canonical DAG-CBOR encoding**—the exact
byte representation AT Protocol uses to store repository records and compute record CIDs.
Canonical DAG-CBOR enforces deterministic map key ordering and exact binary encoding, avoiding
JSON whitespace, key-order, or escaping drift.

Because AT Protocol constructs each record's CIDv1 with the `dag-cbor` codec (`0x71`) and
`sha2-256` multihash (`0x12`), the 32-byte digest embedded in the record's CID is identical to
`sha256(canonical_dag_cbor(record))`. Readers verify the digest directly against the canonical
DAG-CBOR bytes of the record fetched from the PDS.

## Worked example (JSON)

Every DID, TID, CID, and SHA-256 fingerprint below is self-consistent: each post record's CID
is the AT CIDv1 (`0x01 0x71 0x12 0x20` + 32-byte digest) of its canonical DAG-CBOR bytes, and
its fingerprint is the 32-byte SHA-256 digest inside that CID. In this sequence, Ben replies
to Alice's version 1 before Alice publishes version 2.

**Account links** — Alice (`did:plc:4ryk2gyqe3snlgjqj4uvfgku`) links to Koinos account
`13JXavhAVUnYHxrzkh5wDWGddwqJdPqUTN` via
`register(13JXavhAVUnYHxrzkh5wDWGddwqJdPqUTN, "did:plc:4ryk2gyqe3snlgjqj4uvfgku")` and her
singleton link record `at://did:plc:4ryk2gyqe3snlgjqj4uvfgku/online.opensocial.link/self`
(Ben links `did:plc:7mhoqtqmxd3zs3vvuwz6bwhk` to `1JiF28mwXLGtPGUehq1WuHhMdYb4hwzqCb` in the
same way):

```json
{
  "$type": "online.opensocial.link",
  "koinosAccount": "13JXavhAVUnYHxrzkh5wDWGddwqJdPqUTN",
  "createdAt": "2026-12-17T16:00:00.000Z"
}
```

**1. Original post from Alice (version 1)** — `at://did:plc:4ryk2gyqe3snlgjqj4uvfgku/online.opensocial.post/3lf2a6b2c3d2k`
- CID: `bafyreieff22kn32tupkaclqvbg3qbdcdb2hsdfnuov7cjya4q7pufis5qq`
- Fingerprint (SHA-256 inside CID): `852eb4a6ef53a3d4012e1509b7008c430e8f2195b4757e24e01c87df42a25d84`
- Anchored by Alice (`13JXavhAVUnYHxrzkh5wDWGddwqJdPqUTN`) with `fingerprint` = `post_id` = `852eb4a6ef53a3d4012e1509b7008c430e8f2195b4757e24e01c87df42a25d84`, `previous_fingerprint` = empty:

```json
{
  "$type": "online.opensocial.post",
  "text": "The footbridge is open.",
  "langs": [
    "en"
  ],
  "createdAt": "2026-12-17T16:05:00.000Z"
}
```

**2. Reply from Ben (answering version 1)** — `at://did:plc:7mhoqtqmxd3zs3vvuwz6bwhk/online.opensocial.post/3lf2b4m5n6p2k`
- CID: `bafyreifkv7fz2hobkyl7kg3snihnvs6rneokfmyfoehkbpv3hkmsqdxhja`
- Fingerprint (SHA-256 inside CID): `aaafcb9d1dc15617f51b726a0edacbd1691ca2b305710ea0bebb3a99280ee748`
- Anchored by Ben (`1JiF28mwXLGtPGUehq1WuHhMdYb4hwzqCb`) with `fingerprint` = `post_id` = `aaafcb9d1dc15617f51b726a0edacbd1691ca2b305710ea0bebb3a99280ee748`, `parent_author` = `13JXavhAVUnYHxrzkh5wDWGddwqJdPqUTN`, `parent_post_id` = `852eb4a6ef53a3d4012e1509b7008c430e8f2195b4757e24e01c87df42a25d84`, `parent_fingerprint` = `852eb4a6ef53a3d4012e1509b7008c430e8f2195b4757e24e01c87df42a25d84` (derived from `reply.cid`):

```json
{
  "$type": "online.opensocial.post",
  "text": "Is the ramp open too?",
  "langs": [
    "en"
  ],
  "createdAt": "2026-12-17T16:08:00.000Z",
  "reply": {
    "uri": "at://did:plc:4ryk2gyqe3snlgjqj4uvfgku/online.opensocial.post/3lf2a6b2c3d2k",
    "cid": "bafyreieff22kn32tupkaclqvbg3qbdcdb2hsdfnuov7cjya4q7pufis5qq",
    "postId": "852eb4a6ef53a3d4012e1509b7008c430e8f2195b4757e24e01c87df42a25d84",
    "author": "13JXavhAVUnYHxrzkh5wDWGddwqJdPqUTN"
  }
}
```

**3. Later edit from Alice (version 2)** — `at://did:plc:4ryk2gyqe3snlgjqj4uvfgku/online.opensocial.post/3lf2azz7y6x2k`
- CID: `bafyreifasa776vo4xpuzolno26dvqrwexpxvktylifqvorczpy5gkw4u2i`
- Fingerprint (SHA-256 inside CID): `a0903fff55dcbbe9972daed7875846c4bbef554f0b41615744597e3a655b94d2`
- Anchored by Alice (`13JXavhAVUnYHxrzkh5wDWGddwqJdPqUTN`) with `fingerprint` = `a0903fff55dcbbe9972daed7875846c4bbef554f0b41615744597e3a655b94d2`, `previous_fingerprint` = `852eb4a6ef53a3d4012e1509b7008c430e8f2195b4757e24e01c87df42a25d84` (derived from `previous.cid`; inherits `post_id` = `852eb4a6ef53a3d4012e1509b7008c430e8f2195b4757e24e01c87df42a25d84`):

```json
{
  "$type": "online.opensocial.post",
  "text": "The footbridge is open. The ramp is closed until Friday.",
  "langs": [
    "en"
  ],
  "createdAt": "2026-12-17T16:12:00.000Z",
  "previous": {
    "uri": "at://did:plc:4ryk2gyqe3snlgjqj4uvfgku/online.opensocial.post/3lf2a6b2c3d2k",
    "cid": "bafyreieff22kn32tupkaclqvbg3qbdcdb2hsdfnuov7cjya4q7pufis5qq",
    "postId": "852eb4a6ef53a3d4012e1509b7008c430e8f2195b4757e24e01c87df42a25d84"
  }
}
```

## Reader verification checklist

To confirm an `online.opensocial.post` record against OSP v2 core, a reader verifies every
item below. Failing any required check marks the post unconfirmed. In v0, DIDs are resolved
through the PLC directory only (`did:web` is out of scope).

1. **Fetch the link record and confirm the two-way account link:** Fetch
   `at://<did>/online.opensocial.link/self` from the author's AT repository to learn the
   author's `koinosAccount` (25-byte Koinos address once Base58Check-decoded). Verify that the
   link record's own AT `cid` matches the SHA-256 digest of its canonical DAG-CBOR bytes. Call
   `get_account(author)` on OSP v2 core and confirm a record is returned and
   `account_record.at_did` equals the repository's DID.
2. **Compute `fingerprint` and fetch the anchored version:** Encode the fetched
   `online.opensocial.post` record in canonical DAG-CBOR, compute its SHA-256 digest, and
   verify that it equals the 32-byte digest inside the post record's AT `cid`. Call
   `get_version(author, fingerprint)` and confirm an entry is returned and
   `version_entry.fingerprint` equals that digest.
3. **Match `at_uri`, `at_did`, and `author`:** Confirm `version_entry.author` equals the
   decoded `koinosAccount` from step 1, the fetched post record's AT URI equals
   `version_entry.at_uri` and starts with `at://<version_entry.at_did>/online.opensocial.post/`,
   and `version_entry.at_did` matches `get_account(author).at_did`.
4. **Verify version lineage:** If `previous` is absent, confirm
   `version_entry.previous_fingerprint` is empty and `version_entry.post_id == fingerprint`
   (`version == 1`). If `previous` is present, reject the record if `previous` carries an
   explicit `fingerprint` field that disagrees with `previous.cid`'s SHA-256 digest. Derive
   `previous_fingerprint` from `previous.cid`'s 32-byte SHA-256 digest and confirm it equals
   `version_entry.previous_fingerprint`, `previous.postId == version_entry.post_id`, and
   `previous.uri` matches the anchored `at_uri` of `(author, previous_fingerprint)` returned by
   `get_version(author, previous_fingerprint)`.
5. **Check post head status:** Call `get_post(author, version_entry.post_id)` and confirm a
   post record is returned. If `fingerprint == head_fingerprint`, render as the current
   version; otherwise either fetch the head version or clearly label the record as an older
   version (`version` of `version_count`).
6. **Verify reply parent (if any):** Confirm `reply` is present if and only if
   `version_entry.parent_fingerprint` is non-empty. When present, reject the record if `reply`
   carries an explicit `fingerprint` field that disagrees with `reply.cid`'s SHA-256 digest.
   Derive `parent_fingerprint` from `reply.cid`'s 32-byte SHA-256 digest and verify that
   `reply.author`, `reply.postId`, and that derived digest match `version_entry.parent_author`,
   `version_entry.parent_post_id`, and `version_entry.parent_fingerprint`. Fetch the parent
   version record by `reply.uri` and `reply.cid` from the parent author's AT repository
   (confirming the fetched record's CID matches `reply.cid`) and verify the parent by this
   same checklist recursively—including its two-way account link (with the link record's own
   CID checked against its canonical DAG-CBOR SHA-256), its canonical DAG-CBOR fingerprint,
   its anchored `get_version(parent_author, parent_fingerprint)` entry (confirming `reply.uri`
   equals the parent entry's `at_uri`), its version lineage, its post head status (noting if
   the replied-to version is no longer the parent post's head), and any ancestor reply parent.
   If the parent cannot be fetched or fails any check, mark the reply itself as unconfirmed
   (`parent unavailable`). Never confirm a reply against an unverified parent.

### Reading OSP v2 core

- **Missing keys return empty, not an error:** `get_account`, `get_version`, and `get_post` do
  not revert when a key is missing or has an invalid byte length; they return an empty result
  message with no `value`. Readers must treat an empty result as unconfirmed rather than
  expecting a revert.
- **`camelCase` ABI field names:** While the contract specification and Protobuf definitions
  use `snake_case` (`at_did`, `at_uri`, `post_id`, `previous_fingerprint`, `head_fingerprint`,
  `version_count`), the contract ABI and `koilib` JSON interface use `camelCase` (`atDid`,
  `atUri`, `postId`, `previousFingerprint`, `headFingerprint`, `versionCount`).
- **Base64url bytes in `koilib`:** When calling OSP v2 core or decoding JSON results through
  `koilib`, Protobuf `bytes` fields (Koinos addresses, fingerprints, post IDs) are encoded as
  base64url strings.
- **ABI key mapping for `koilib`:** Generated Koinos contract ABIs use different property names
  than `koilib`'s `Contract` constructor expects. Map keys before constructing the `koilib`
  contract instance:

| Generated contract ABI | `koilib` ABI |
| --- | --- |
| `input` | `argument` |
| `output` | `return` |
| `entryPoint` | `entry_point` |
| `readOnly` | `read_only` |
| `types` | `koilib_types` |

### Thread layout

Each anchored version of a post is its own node carrying `postId`, `version`, `versionCount`,
and `headFingerprint` (from `get_version` and `get_post`). A reply nests under the exact parent
version node it answers (`parent_fingerprint`), even if the parent post has since been edited
to a newer head.

### Discovery limit

OSP v2 core supports point lookups by key (`account`, `(author, fingerprint)`, `(author,
post_id)`); it cannot enumerate an author's posts. A reader that only lists records from
pre-configured AT accounts cannot discover replies from unknown accounts or posts whose AT
record has been deleted. Discovering those entries requires paging Koinos
`opensocial.version_anchored` contract events (or consuming AT network streams) and applying
the full verification checklist to each discovered entry.
