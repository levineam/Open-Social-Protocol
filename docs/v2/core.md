# OSP v2 core

`OSP v2 core` is the Koinos contract for Open Social Protocol v2. Social content (posts,
edits, replies, and future social graph records) lives in each author's AT Protocol repository.
This contract records only what requires a shared, ordered, tamper-evident log:

- which Koinos account is linked to which AT Protocol DID,
- which expiring app keys may act for an account, and
- an ordered SHA-256 fingerprint for each immutable post version.

## Terms and limits

| Term | Type / encoding | Constraints |
| --- | --- | --- |
| `account` | Koinos address (`bytes`) | Exactly 25 bytes. Applies to every address argument (`account`, `app_key`, `author`, `signer`, and `parent_author` when set). |
| `at_did` | AT Protocol DID (`string`, UTF-8) | At most 256 bytes; must start with `did:`. |
| `app_key` | Koinos address (`bytes`) | Exactly 25 bytes; must differ from `account`. At most 16 app keys per account (expired entries count until revoked). |
| `expires_at` | Block timestamp (`uint64`, ms) | Must be strictly greater than the current block time and at most 365 days ahead. |
| `fingerprint` | SHA-256 digest (`bytes`) | Exactly 32 bytes; SHA-256 of the canonical DAG-CBOR bytes of one post version's AT record. Same 32-byte requirement applies to `previous_fingerprint`, `post_id`, `parent_post_id`, and `parent_fingerprint` when set. |
| `at_uri` | AT URI (`string`, UTF-8) | At most 512 bytes; must start with `at://<author_at_did>/`. |
| `post_id` | SHA-256 digest (`bytes`) | Exactly 32 bytes; equals the `fingerprint` of a post's first version. |

## Authorization

All write methods verify authority with Koinos's caller-aware account authority check
(`System.checkAccountAuthority`), preventing another contract from consuming a user's
transaction authority unless that account's own contract authorizes it.

- `register`, `add_app_key`, and `revoke_app_key` require `account`'s own authority.
- `anchor_version` requires `author` to be registered and checks `signer`:
  - if `signer == author`, it requires `author`'s authority;
  - otherwise `signer` must be an app key registered under `author` whose `expires_at` is
    strictly later than the current block time, and it requires `app_key`'s authority.

## Methods

### Write methods

| Method | Required authority | Effect |
| --- | --- | --- |
| `register(account, at_did)` | `account` | Creates the account record linking `account` to `at_did`. In v0 the link is set once: a second `register` for the same account fails. |
| `add_app_key(account, app_key, expires_at)` | `account` | Adds or replaces an app key entry for `account`. Rejects if `account` is unregistered, `app_key == account`, `expires_at` is not later than current block time or exceeds 365 days ahead, or adding a new key would exceed 16 entries (expired entries count until revoked). |
| `revoke_app_key(account, app_key)` | `account` | Removes the app key entry. Fails if `account` is unregistered or `app_key` is not present. |
| `anchor_version(author, signer, at_uri, fingerprint, previous_fingerprint, parent_author, parent_post_id, parent_fingerprint)` | `author` or active `app_key` | Records one immutable post version and updates post head state. |

#### `anchor_version` rules

- **Ownership:** `at_uri` must start with `at://`, followed by `author`'s linked `at_did`,
  followed by `/`. An account can anchor only records from its own AT repository.
- **New post:** When `previous_fingerprint` is empty, this call anchors version 1 and sets
  `post_id = fingerprint` and `version = 1`.
- **Edit:** When `previous_fingerprint` is non-empty, `(author, previous_fingerprint)` must
  already be anchored, must belong to `author`, and must equal the current `head_fingerprint`
  of its post. The new version inherits `post_id`, increments `version` (`version_count + 1`),
  and advances the post's `head_fingerprint`. Requiring edits to build on the current head
  prevents edit forks within a post.
- **Reply:** `parent_author`, `parent_post_id`, and `parent_fingerprint` must be either all
  empty or all set. When set, `(parent_author, parent_fingerprint)` must already be anchored
  and its stored `post_id` must equal `parent_post_id`. Replies name the exact parent version
  they answer.
- **Idempotency:** Anchoring a `(author, fingerprint)` that already exists with identical
  arguments returns the stored version entry, mutates no state, and emits no event, provided
  the call still has current authorization. Authorization runs before duplicate detection, so
  an identical retry signed by an expired or revoked app key fails rather than returning the
  stored entry. Calling with an existing `(author, fingerprint)` and any differing argument
  fails.

### Read methods

- `get_account(account)`: returns the account record (`at_did`, `registered_at`, and the app
  key list).
- `get_version(author, fingerprint)`: returns the stored version entry.
- `get_post(author, post_id)`: returns the post state (`head_fingerprint` and `version_count`).

Read methods return an empty result when a key is missing or has an invalid byte length rather
than reverting.

## Storage keys

| Logical store | Key | Stored value |
| --- | --- | --- |
| Account | `account` (25 bytes) | `account`, `at_did`, `registered_at` (block time, ms), and app key list (`app_key`, `expires_at`) |
| Version | `(author, fingerprint)` (25 bytes + 32 bytes) | `author`, `signer`, `at_uri`, `fingerprint`, `previous_fingerprint`, `post_id`, `version` (1-based within the post), `parent_author`, `parent_post_id`, `parent_fingerprint`, author's `at_did` at anchor time, `block_height`, `block_time`, and `author_sequence` (1-based per-author anchor counter) |
| Post state | `(author, post_id)` (25 bytes + 32 bytes) | `post_id` (32 bytes), `head_fingerprint` (32 bytes), and `version_count` (updated on every new version) |
| Sequence | `author` (25 bytes) | Per-author monotonic `value` counter (`uint64`) stored in its own storage space, incremented on each non-duplicate `anchor_version` to assign `author_sequence` |

Keying versions by `(author, fingerprint)` and posts by `(author, post_id)` ensures that one
account anchoring a fingerprint can never block, overwrite, or conflict with another account's
entries. There is intentionally no unique `at_did -> account` reverse index (see
[Trust limit](#trust-limit-by-design)).

## Events

All contract events use the `opensocial.` prefix:

| Event | Emitted by | Payload |
| --- | --- | --- |
| `opensocial.account_registered` | `register` | Newly registered account link details |
| `opensocial.app_key_added` | `add_app_key` | Added or updated app key and `expires_at` |
| `opensocial.app_key_revoked` | `revoke_app_key` | Revoked app key for `account` |
| `opensocial.version_anchored` | `anchor_version` (non-duplicate) | The stored version entry |

Idempotent duplicate calls to `anchor_version` emit no event.

## Errors

Every rejected call reverts with a short `osp:`-prefixed message, including:

- `osp: not registered`
- `osp: already registered`
- `osp: unauthorized`
- `osp: app key expired`
- `osp: previous not head`
- `osp: author mismatch`
- `osp: parent mismatch`
- `osp: bad length`
- `osp: uri not author repo`

One exception applies: an unknown entry point is rejected by the generated Koinos contract
dispatcher, which exits with an error code and no error message.

## Trust limit (by design)

The contract cannot inspect AT Protocol, so `register` does not prove that `account` controls
`at_did`. Readers treat an anchored version as confirmed only when the AT repository's
`online.opensocial.link/self` record names the same Koinos account (the two-way link; see
[records.md](records.md)).

A claimant who registers someone else's `at_did` can anchor fingerprints only under the
claimant's own Koinos account. Because versions and posts are keyed by `author`, a false claim
cannot block, overwrite, or impersonate the real author's entries. A unique `at_did -> account`
index was explicitly rejected because whoever registered first could squat another user's DID.

## Out of scope in v0 and upgrades

The following capabilities are intentionally outside `OSP v2 core` v0:

- account relinking
- guardian or social recovery
- follows or social graph edges
- post content storage
- human-readable names (usernames are AT Protocol handles; Koinos Nicknames are optional)
- rewards or token accounting
- call batching
- a separate admin or owner role

Contract upgrades use Koinos's native contract upload mechanism controlled by the contract
account's authority.
