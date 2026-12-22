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
- **Content scope (v0):** Short posts carry plain UTF-8 text inline in `text` (up to
  40,000 bytes / 10,000 graphemes), optional `langs`, and optional article metadata (`title`,
  `publishedAt`, `canonicalUrl`). Long-form posts and full-length articles carry their
  authoritative body as a UTF-8 Markdown AT Protocol blob in `body` (`text/markdown`, up to
  **2,097,152 bytes / 2 MiB**), with a short plain-text preview in `text` for readers that do
  not fetch blobs, and optional `figures` for images referenced inside the Markdown body.
  Rich-text facets (links, mentions) and general media attachments (galleries, audio, video)
  are deferred.
- **Deletion:** Deleting a post removes the AT record (and allows the PDS to garbage-collect
  unreferenced blobs) while the Koinos anchor entry remains on-chain. Readers discovering
  entries from Koinos contract history surface missing or altered records as unavailable
  (`anchored_record_unavailable`) and missing, altered, or oversized `body` blobs as
  unavailable (`body_blob_unavailable`, `body_blob_altered`, or `body_blob_oversized`)—never
  substituting the `text` preview or another version. Readers that only list records from
  known AT accounts do not see deleted records. Each version is its own record, so deleting a
  post means removing every version's record; removing only the newest leaves earlier versions
  (and replies to them) visible as older versions.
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
| `text` | `string` | Yes | `minLength: 1`, `maxLength: 40000`, `maxGraphemes: 10000`. Plain UTF-8 post body for short posts, or a short plain-text preview when `body` is present. |
| `body` | `blob` | No | `accept: ["text/markdown"]`, `maxSize: 2097152` (2 MiB). Optional UTF-8 Markdown article body stored as an AT Protocol blob. When present, this blob is the authoritative post body and `text` serves only as a preview for readers that do not fetch blobs. |
| `figures` | `array<object>` (`#figure`) | No | Max 64 entries. Optional image blobs referenced by relative path inside the Markdown `body`. Only valid when `body` is present. |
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
| `selector` | `object` (`#textQuoteSelector`) | No | Optional passage anchor within the parent post's authoritative body (verified Markdown `body` when present, otherwise `text`), using the W3C Web Annotation `TextQuoteSelector` shape. |

**`#figure` (used in `figures`):**

| Field | Type / format | Required | Limits and rules |
| --- | --- | --- | --- |
| `path` | `string` | Yes | `minLength: 1`, `maxLength: 256`. Relative path used inside the Markdown `body` (e.g., `figures/fig-1.png`), matched verbatim against Markdown image links. Must contain no leading `/`, no `\` separator, no `.` or `..` segment, no empty segment, and no URI scheme (`:`), and must be unique within `figures`. |
| `blob` | `blob` | Yes | `accept: ["image/png", "image/jpeg", "image/webp"]`, `maxSize: 5000000` (5,000,000 bytes). AT Protocol image blob for this figure. |
| `alt` | `string` | No | `maxLength: 1000`, `maxGraphemes: 300`. Optional fallback alt text when Markdown image syntax omits alt text. |

**`#textQuoteSelector` (optional on `#replyRef`):**

| Field | Type / format | Required | Limits and rules |
| --- | --- | --- | --- |
| `exact` | `string` | Yes | `minLength: 1`, `maxLength: 4000`, `maxGraphemes: 1000`. Exact substring copied from the parent post's authoritative body (the verified UTF-8 Markdown `body` blob when `body` is present, otherwise `text`). |
| `prefix` | `string` | No | `maxLength: 400`, `maxGraphemes: 100`. Optional snippet immediately preceding `exact` for disambiguation. |
| `suffix` | `string` | No | `maxLength: 400`, `maxGraphemes: 100`. Optional snippet immediately following `exact` for disambiguation. |

Together, `uri` and `cid` form an AT Protocol strong reference identifying the exact immutable
record to fetch. Because the 32-byte SHA-256 digest inside `cid` is the record's OSP v2
`fingerprint`, `postId` (and `author` on replies) supply the remaining keys required for
OSP v2 core lookups.

#### Long-form bodies and figures (AT Protocol blob rules)

Short posts omit `body` and `figures` and remain completely unchanged. A long-form post or
full-length article adds `body` (and optionally `figures`) following AT Protocol blob rules:

- **Blob JSON shape and CID format:** Each blob reference uses the standard AT Protocol blob
  object `{ "$type": "blob", "ref": { "$link": "<cid>" }, "mimeType": "<type>", "size": <int> }`,
  where `<cid>` is a canonical CIDv1 with the `raw` codec (`0x55`) and `sha2-256` multihash
  (`0x12`, length `0x20`), encoded in lowercase base32 with the `"b"` multibase prefix
  (`bafkrei...`).
- **Upload, retention, and fetch:** Writers upload each blob to the author's PDS via
  `com.atproto.repo.uploadBlob` (sending `Content-Type: text/markdown` for `body` or the
  allowed image MIME type for each figure). Because a PDS may reject, sniff, or rewrite the
  submitted MIME type or enforce operator-configured size policies, writers **must check the
  returned blob metadata (`ref.$link`, `mimeType`, and `size`) against the uploaded bytes and
  Lexicon rules before committing** the `online.opensocial.post` record, and abort if the
  returned metadata does not match. Note that AT Protocol PDSes normally apply optimistic
  validation to unknown Lexicons when `validate` is omitted, while explicitly requesting
  validation (`validate: true`) can fail on servers that do not know `online.opensocial.post`.
  Readers fetch blobs without authentication via
  `com.atproto.sync.getBlob?did=<author_did>&cid=<blob_cid>` and must recover the raw UTF-8
  Markdown bytes unmodified (preserving front matter, any leading UTF-8 BOM, line endings,
  tables, and citations byte-for-byte; UTF-8 decoders must not strip a leading BOM).
- **Why 2 MiB (`2,097,152` bytes) for `body` and PDS limits:** Full-length papers (around
  128 KiB of Markdown) fit with roughly 16× headroom for book-length manuscripts, tables, and
  dense citations. Bluesky's reference AT Protocol PDS (`@atproto/pds`) defaults to **5 MiB
  (`5,242,880` bytes)** per blob upload; that default is operator-configurable and is not a
  publishing guarantee across all PDS implementations or hosts. Because an article may also
  declare up to 64 figures of up to 5,000,000 bytes each (up to 320,000,000 bytes declared),
  readers should fetch and verify figures on demand rather than eagerly downloading and
  copying every figure during initial post verification, and should bound retained quote-match
  positions. No live PDS or Koinos server test has been run for these record formats yet;
  current verification runs offline against synthetic local stores.
- **No contract change required:** Because `body` (and any `figures`) are part of the
  `online.opensocial.post` record, the record's canonical DAG-CBOR SHA-256 `fingerprint`
  anchored in `OSP v2 core` already commits to the exact blob CID, MIME type, and size.
  Changing a single byte of the Markdown body or a figure changes its blob CID, which changes
  the record's fingerprint. Editing an article writes a new immutable `online.opensocial.post`
  version with its own `body` blob and `previous` reference; replies continue to name the
  exact parent version they answered.
- **Preview vs. authoritative body:** When `body` is present, `text` holds a short plain-text
  preview for readers that do not fetch blobs. A reader that verifies the article must fetch
  `body`, check its `raw` CIDv1 SHA-256 digest, exact `size` (`<= 2,097,152`), and valid
  UTF-8 encoding (without stripping a leading BOM), and only then display it. If the `body`
  blob is missing, altered, invalid UTF-8, or oversized, the reader must report the version as
  unavailable and **never** substitute `text` (the preview) or another version.
- **Safe rendering and blob serving:** Untrusted Markdown in `body` must be rendered with
  **raw HTML disabled** (never parse or execute embedded HTML). When serving blobs to
  browsers, serve them through an **isolated media host** (a separate intermediary origin per
  AT Protocol blob security requirements, never directly from the application or PDS session
  origin).
- **Quote matching against the full body:** When `reply.selector` (`#textQuoteSelector`)
  targets a long-form parent version, readers match `exact` (disambiguated by optional
  `prefix` and `suffix`) against the parent's verified full UTF-8 Markdown `body`—never
  against the short `text` preview.
- **Figures inside an article:** Standard Markdown image links use relative paths (for
  example, `![Figure 1: Coupled flow](figures/fig-1.png)`) so the Markdown bytes remain
  portable and identical to local or Git copies. Each local figure is uploaded as an AT
  Protocol image blob (`image/png`, `image/jpeg`, or `image/webp`, up to 5,000,000 bytes;
  `image/svg+xml` is excluded from v0) and listed in `figures` with the matching `path`.
  Listing every figure blob in `figures` ensures the author's PDS retains the blob (instead of
  garbage-collecting it) and binds the image's content hash into the post record's Koinos
  fingerprint. Readers validate all declared figure metadata against the Lexicon when
  verifying the post record (rejecting any record with disallowed MIME types, invalid paths,
  `alt` exceeding 1,000 bytes or 300 graphemes, or declared `size > 5,000,000`). When
  rendering a Markdown image link whose destination matches a `figures[].path`, a reader
  fetches that blob on demand from the author's PDS, verifies its byte length (`<= 5,000,000`
  and equal to `blob.size`) and `raw` CIDv1 SHA-256 digest before displaying it through an
  isolated media host, and reports any missing, altered, or served-oversized figure as
  unavailable (figure-only degradation) rather than displaying unverified bytes. External
  `https://` image URLs are not hash-verified by OSP v2.

## Exact bytes hashed for `fingerprint`

`fingerprint` is the SHA-256 digest of the record's **canonical DAG-CBOR encoding**—the exact
byte representation AT Protocol uses to store repository records and compute record CIDs.
Canonical DAG-CBOR enforces deterministic map key ordering and exact binary encoding, avoiding
JSON whitespace, key-order, or escaping drift.

Because AT Protocol constructs each record's CIDv1 with the `dag-cbor` codec (`0x71`) and
`sha2-256` multihash (`0x12`), the 32-byte digest embedded in the record's CID is identical to
`sha256(canonical_dag_cbor(record))`. Readers verify the digest directly against the canonical
DAG-CBOR bytes of the record fetched from the PDS.

In accordance with the AT Protocol Data Model and IPLD DAG-CBOR, JSON link objects of the
form `{"$link": "<cid>"}` (used in `body.ref` and `figures[].blob.ref`) are encoded in
canonical DAG-CBOR as **CBOR tag 42** (`0xd8 0x2a`) wrapping a byte string consisting of a
leading `0x00` multibase identity byte followed by the raw binary CID bytes (36 bytes for
CIDv1 `raw` `sha2-256`, 37 bytes total inside the byte string)—never as a plain CBOR map.
Existing short-post records contain no `$link` objects, so their canonical DAG-CBOR bytes,
CIDs, and fingerprints are completely unchanged.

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
2. **Compute `fingerprint`, fetch the anchored version, validate Lexicon fields, and verify any `body` blob:** Encode
   the fetched `online.opensocial.post` record in canonical DAG-CBOR (encoding IPLD `$link`
   references as CBOR tag 42), compute its SHA-256 digest, and verify that it equals the
   32-byte digest inside the post record's AT `cid`. Call `get_version(author, fingerprint)`
   and confirm an entry is returned and `version_entry.fingerprint` equals that digest.
   Validate declared record fields against the normative `online.opensocial.post` Lexicon
   limits and string formats (`text`, `createdAt`, optional `langs`, `title`, `publishedAt`, `canonicalUrl`,
   `figures`), rejecting records with invalid declared metadata as unconfirmed. Confirm
   `figures` is absent if `body` is absent. If `body` is present:
   - Validate the blob reference (`$type === "blob"`, `mimeType === "text/markdown"`, canonical
     `raw` CIDv1 `sha2-256`, integer `1 <= size <= 2097152`). If `body.size` exceeds
     `2,097,152` bytes, report the version unavailable (`body_blob_oversized`) without
     substituting `text` or another version.
   - Fetch the blob from the author's PDS (`com.atproto.sync.getBlob?did=<at_did>&cid=<cid>`).
     If missing, report unavailable (`body_blob_unavailable`). If the fetched bytes exceed
     `2,097,152` bytes, report unavailable (`body_blob_oversized`). If the byte length does not
     equal `body.size` or `sha256(bytes)` does not equal the digest inside `body.ref.$link`,
     report unavailable (`body_blob_altered`). If the bytes are not valid UTF-8, report
     unavailable (`body_blob_invalid_utf8`). Decode UTF-8 without stripping a leading BOM so
     verified bytes round-trip unmodified. Never fall back to `text` (the preview) or another
     version when `body` fails verification.
   - If `figures` is present (max 64 entries), validate each figure's declared metadata: unique
     relative `path`, optional `alt` (`<= 1,000` UTF-8 bytes and `<= 300` graphemes), and image
     blob reference (`image/png`, `image/jpeg`, or `image/webp`, `1 <= size <= 5,000,000`,
     canonical `raw` CIDv1 `sha2-256`). Reject the record as unconfirmed if any declared figure
     metadata violates these Lexicon rules. Fetch and verify each figure's bytes on demand
     before displaying it (`<= 5,000,000` and equal to `blob.size`, with matching SHA-256
     digest); when valid declared metadata references missing, altered, or served-oversized
     bytes, report that figure unavailable without exposing unverified bytes (leaving the
     verified article body readable).
3. **Match `at_uri`, `at_did`, `author`, and record key (`tid`):** Confirm `version_entry.author` equals the
   decoded `koinosAccount` from step 1, the fetched post record's AT URI equals
   `version_entry.at_uri` and starts with `at://<version_entry.at_did>/online.opensocial.post/`,
   the record key segment is a valid AT Protocol TID
   (`^[234567abcdefghij][234567abcdefghijklmnopqrstuvwxyz]{12}$`), and `version_entry.at_did`
   matches `get_account(author).at_did`.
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
   CID checked against its canonical DAG-CBOR SHA-256), its canonical DAG-CBOR fingerprint
   (and any `body` blob), its anchored `get_version(parent_author, parent_fingerprint)` entry
   (confirming `reply.uri` equals the parent entry's `at_uri`), its version lineage, its post
   head status (noting if the replied-to version is no longer the parent post's head), and any
   ancestor reply parent. If the parent cannot be fetched or fails any check (including a
   missing, altered, or oversized parent `body` blob), mark the reply itself as unconfirmed
   (`parent unavailable`). Never confirm a reply against an unverified parent. If
   `reply.selector` is present, validate its `#textQuoteSelector` limits (`exact`: 1–4,000
   UTF-8 bytes and at most 1,000 graphemes; optional `prefix` and `suffix`: at most 400 UTF-8
   bytes and 100 graphemes), rejecting invalid selectors as unconfirmed
   (`invalid_reply_selector`). When the parent is confirmed, match `exact` (with optional
   `prefix` and `suffix`) against the parent's verified authoritative body (the full UTF-8
   Markdown `body` when present, otherwise `text`, never the short preview of a long-form
   post) with bounded retained matches; if the supplied selector has no match in the parent's
   authoritative body, mark the reply unconfirmed (`selector_mismatch`).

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
