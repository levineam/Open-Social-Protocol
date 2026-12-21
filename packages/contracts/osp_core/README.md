# OSP v2 core contract

Minimal Koinos smart contract for Open Social Protocol v2. Public social content
(posts, edits, replies) lives in each author's AT Protocol repository; this contract
records only what requires a shared, ordered, tamper-evident log: Koinos-to-AT DID
account links, expiring per-account app keys, and ordered 32-byte SHA-256 post-version
fingerprints. Normative semantics: `docs/v2/core.md` and `docs/v2/overview.md`. Wire
format: `packages/proto/osp/osp_core.proto`.

## Layout

| Path | Purpose |
| --- | --- |
| `assembly/OspCore.ts` | Contract implementation (class `OspCore`) |
| `assembly/Osp_core.ts` | Re-export matching the generated `Osp_core` dispatcher import |
| `assembly/index.ts`, `assembly/Osp_core.boilerplate.ts` | Generated entry-point dispatch (do not edit) |
| `assembly/proto/osp_core.ts` | Generated message classes (do not edit) |
| `assembly/__tests__/OspCore.spec.ts` | Unit tests (as-pect 8 + Koinos mock VM) |
| `abi/osp_core.abi` | Generated Koinos ABI |

## State spaces

| Space id | Map | Key | Value |
| --- | --- | --- | --- |
| 1 | `accounts` | `account` (25 bytes) | `account_record{account, at_did, registered_at, app_keys}` |
| 2 | `versions` | `u8(author.length) \|\| author \|\| fingerprint` (58 bytes) | `version_entry{author, signer, at_uri, fingerprint, previous_fingerprint, post_id, version, parent_post_id, parent_fingerprint, at_did, block_height, block_time, author_sequence, parent_author}` |
| 3 | `posts` | `u8(author.length) \|\| author \|\| post_id` (58 bytes) | `post_record{post_id, head_fingerprint, version_count}` |
| 4 | `sequences` | `author` (25 bytes) | `sequence_record{value}` (defaults to `0`) |

Keying versions by `(author, fingerprint)` and posts by `(author, post_id)` prevents any
account from blocking, overwriting, or colliding with another author's entries. There is
intentionally no unique `at_did -> account` index (see `docs/v2/core.md` for the two-way
link trust model).

## Authority model

Every write method enforces caller-aware account authority via
`System.checkAccountAuthority`, so a foreign contract cannot consume a user's
transaction authority unless that account's own contract authorizes it.

| Method | Required authority |
| --- | --- |
| `register` | `account` |
| `add_app_key` | `account` |
| `revoke_app_key` | `account` |
| `anchor_version` | `author` when `signer == author`; otherwise an active (unexpired) `app_key` registered under `author` |

Read methods require no authority and return a null `value` for missing keys or invalid
key lengths rather than reverting.

## Methods

Entry points are the first 4 bytes of `sha256(method name)`; see `abi/osp_core.abi`.

### Write methods

| Method | Rules | Event |
| --- | --- | --- |
| `register(account, at_did)` | `account` 25 bytes; `at_did` 1..256 UTF-8 bytes starting with `did:` (more than 4 bytes); account must not already be registered. Sets `registered_at` to head block time and empty `app_keys`. | `opensocial.account_registered` |
| `add_app_key(account, app_key, expires_at)` | `account` and `app_key` 25 bytes and distinct; `account` registered; `now < expires_at <= now + 365 days`. Replaces expiry if `app_key` is already listed; otherwise appends up to 16 entries (expired entries count until revoked). | `opensocial.app_key_added` |
| `revoke_app_key(account, app_key)` | `account` and `app_key` 25 bytes; `account` registered; `app_key` must be present. Removes the entry. | `opensocial.app_key_revoked` |
| `anchor_version(author, signer, at_uri, fingerprint, previous_fingerprint, parent_post_id, parent_fingerprint, parent_author)` | See rules below. Returns the stored `version_entry`. | `opensocial.version_anchored` (omitted on idempotent replay) |

#### `anchor_version` rules

* **Ownership:** `at_uri` must be 1..512 UTF-8 bytes starting with `at://<author_at_did>/`.
* **Idempotency:** If `(author, fingerprint)` already exists and `author`, `signer`,
  `at_uri`, `previous_fingerprint`, `parent_author`, `parent_post_id`, and
  `parent_fingerprint` all match, returns the stored `version_entry` without changing
  state or emitting an event. Any differing argument reverts with `osp: fingerprint exists`.
* **New post:** When `previous_fingerprint` is empty, `post_id = fingerprint` and
  `version = 1`.
* **Edit:** When `previous_fingerprint` is 32 bytes, `(author, previous_fingerprint)`
  must exist, belong to `author`, and match the post's current `head_fingerprint`. The
  new version inherits `post_id`, increments `version`, and advances `head_fingerprint`.
* **Reply:** `parent_author`, `parent_post_id`, and `parent_fingerprint` must be either
  all empty or all set (25, 32, and 32 bytes respectively). When set,
  `(parent_author, parent_fingerprint)` must already be anchored and have
  `post_id == parent_post_id`.
* **State updates:** Increments the author's monotonic `author_sequence`, stores the
  `version_entry`, and updates `(author, post_id)` in `posts`.

### Read methods

| Method | Returns |
| --- | --- |
| `get_account(account)` | `account_record` or `null` |
| `get_version(fingerprint, author)` | `version_entry` or `null` |
| `get_post(post_id, author)` | `post_record` or `null` |

## Limits and validation

| Limit | Value | Revert message |
| --- | --- | --- |
| Addresses (`account`, `app_key`, `author`, `signer`, `parent_author` when set) | exactly 25 bytes | `osp: bad length` |
| Fingerprints / post ids (`fingerprint`, `previous_fingerprint`, `parent_post_id`, `parent_fingerprint` when set) | exactly 32 bytes | `osp: bad length` |
| `at_did` | 1..256 UTF-8 bytes, prefix `did:` (`> 4` bytes) | `osp: bad length`, `osp: bad did` |
| `at_uri` | 1..512 UTF-8 bytes, prefix `at://` (`> 5` bytes) and `at://<author_at_did>/` | `osp: bad length`, `osp: bad uri`, `osp: uri not author repo` |
| `app_key` vs `account` | must differ | `osp: app key equals account` |
| `app_keys` per account | at most 16 (expired keys count until revoked) | `osp: too many app keys` |
| `expires_at` | `now < expires_at <= now + 365 days` (31,536,000,000 ms) | `osp: bad expiry` |
| System call buffer | raised to 4096 bytes in constructor if smaller | - |

## Events

All events use the `opensocial.*` namespace and carry canonical protobuf encodings of
the matching `*_event` message:

| Event | Emitted by | Impacted |
| --- | --- | --- |
| `opensocial.account_registered` | `register` | `[account]` |
| `opensocial.app_key_added` | `add_app_key` | `[account, app_key]` |
| `opensocial.app_key_revoked` | `revoke_app_key` | `[account, app_key]` |
| `opensocial.version_anchored` | `anchor_version` (non-duplicate) | `[author]` when `signer == author`; `[author, signer]` when signed by an app key |

## Revert messages

`osp: bad length`, `osp: bad did`, `osp: bad uri`, `osp: unauthorized`,
`osp: already registered`, `osp: not registered`, `osp: app key equals account`,
`osp: bad expiry`, `osp: too many app keys`, `osp: app key not found`,
`osp: app key expired`, `osp: uri not author repo`, `osp: fingerprint exists`,
`osp: previous not found`, `osp: author mismatch`, `osp: previous not head`,
`osp: parent not found`, `osp: parent mismatch`.

Unknown entry points are rejected by the generated Koinos dispatcher (`assembly/index.ts`),
which exits with code `1` and no message.

## Build and test

From the repository root:

```sh
npm run build:v2 -w packages/contracts                       # release WASM + ABI
npm run test:v2 -w packages/contracts                        # debug build + as-pect unit tests
```

Or directly via the contract scripts:

```sh
node packages/contracts/scripts/build.mjs debug osp_core     # regenerate bindings + debug WASM
node packages/contracts/scripts/build.mjs release osp_core   # release WASM + ABI (packages/contracts/build/release/osp_core.*)
node packages/contracts/scripts/test.mjs osp_core            # as-pect 8 + Koinos mock VM unit tests
```

`osp_core` is intentionally kept out of the v1 `CONTRACTS` list in `scripts/build.mjs`, so
v1 build, test, and deployment scripts are unaffected.
