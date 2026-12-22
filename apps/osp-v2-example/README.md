# OSP v2 Cross-App Conversation Example

A self-contained Node 24 example with **zero external dependencies** (Node built-in modules
only). It runs offline from a fresh checkout without `npm install` and is intentionally not
listed in the root `package.json` workspaces.

It demonstrates a five-step public conversation across two independent applications (**App A**
and **App B**) using the Open Social Protocol v2 record formats and reader verification
checklist:

1. **Alice (App A)** publishes version 1: `"The footbridge is open."`
2. **Ben (App B)** replies `"Is the ramp open too?"` to Alice's exact version 1.
3. **Alice (App A)** edits her post to version 2:
   `"The footbridge is open. The ramp is closed until Friday."`
4. **Both App A and App B** independently verify the shared anchor log and records, and both
   determine that Ben answered version 1 (no longer head), not version 2.
5. **Version 1's AT record is removed** from Alice's PDS while the Koinos anchor remains: the
   reader reports version 1 as unavailable (`anchored_record_unavailable`), marks Ben's reply
   unconfirmed (`parent_unavailable`) while still listing the reply and its parent context, and
   never substitutes version 2's text in version 1's place.

## How to run

From the repository root (Node 24+):

```sh
node apps/osp-v2-example/run.mjs
node --test "apps/osp-v2-example/test/*.test.mjs"
```

To materialize or regenerate the static JSON fixture files (`fixtures/accounts.json`,
`fixtures/anchor-log.json`, `fixtures/records.json`, and `fixtures/expected.json`) from
`fixtures/story-source.json` using the canonical DAG-CBOR encoder:

```sh
node apps/osp-v2-example/fixtures/generate.mjs
```

If the materialized JSON files are not yet on disk, `run.mjs` and the test suite generate the
exact same fixture in memory using `lib/dagcbor.mjs`. When the JSON files are present, the
tests verify that the stored fingerprints and CIDs match the encoder output byte-for-byte.

## Layout

| Path | Role |
| --- | --- |
| `lib/dagcbor.mjs` | Minimal canonical DAG-CBOR encoder (map keys sorted by UTF-8 byte length then bytewise; IPLD Tag 42 CID links `{ "$link": "<cid>" }`; strings, unsigned/negative integers, arrays, booleans, null) and CIDv1 (`dag-cbor` `0x71` for records, `raw` `0x55` for AT blobs, `sha2-256` `0x12`, base32 lowercase with `"b"` prefix) builder/parser |
| `lib/verify.mjs` | Full 6-step reader verification checklist from [`docs/v2/records.md`](../../docs/v2/records.md) against a synthetic Koinos anchor log, PDS record store, and AT blob store (including `body` Markdown blobs up to 2 MiB, `figures` image blobs, and full-body `#textQuoteSelector` matching) |
| `lib/independent-reader.mjs` | Second reader built from [`docs/v2/records.md`](../../docs/v2/records.md) with zero imports from `lib/dagcbor.mjs` or `lib/verify.mjs`, used to cross-check byte-for-byte recovery and verification |
| `fixtures/story-source.json` | Synthetic participants, DIDs, timestamps, TIDs, and post texts for the 5-step story |
| `fixtures/generate.mjs` | Encodes the story records with `lib/dagcbor.mjs` and loads or writes the JSON fixtures and expected fingerprints/CIDs |
| `run.mjs` | Runs the 5-step story and prints every verification check |
| `test/example.test.mjs` | `node --test` suite covering DAG-CBOR vectors, CIDv1 encoding, the 5-step story, the removed-original case, and tampered-record failures |
| `test/long-form.test.mjs` | `node --test` suite publishing a synthetic 130,000-byte Markdown article (with table, figure blob, and citations), recovering it byte-for-byte in both independent readers, editing to v2, replying to v1 after the edit with full-body quote matching, and testing missing, altered, and oversized bodies |

## What is synthetic

Everything in this example runs locally without network access—**no live server test has been
run** against a live AT Protocol PDS or a live Koinos node:

- **Identities:** Alice and Ben use synthetic `did:plc:` strings and deterministically derived
  25-byte Base58Check Koinos addresses. No real private keys exist for them, and no PLC
  directory lookup is performed.
- **AT PDS records and blobs:** Records (`online.opensocial.link/self` and
  `online.opensocial.post/*`) and AT blobs (`body` Markdown and `figures` images) are stored
  in local in-memory/JSON maps keyed by AT URI or `(did, cid)` instead of fetched over HTTP
  from a PDS.
- **Koinos anchor log:** Contract state (`get_account`, `get_version`, `get_post`) is derived
  from an ordered JSON list of synthetic `opensocial.version_anchored` entries rather than
  queried from a Koinos JSON-RPC node.

The cryptography, canonical DAG-CBOR encoding, SHA-256 fingerprints, CIDv1 formatting,
Base58Check address validation, and six-step reader checklist are real and match the
specification.

## Full independent reader

This example is a minimal offline walkthrough. The full independent reader—built from the
published spec, record formats, and contract ABI to verify live Koinos RPC contract history
and AT Protocol PDS/PLC records—is a separate project and will be linked here once public.

## Related documentation

- [OSP v2 quickstart](../../docs/v2/quickstart.md)
- [OSP v2 overview](../../docs/v2/overview.md)
- [OSP v2 core contract specification](../../docs/v2/core.md)
- [OSP v2 AT Protocol record formats](../../docs/v2/records.md)
- [OSP v1 to v2 migration plan](../../docs/v2/migration.md)
