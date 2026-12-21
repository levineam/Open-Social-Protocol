import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cidForRecord, fingerprintHex } from '../lib/dagcbor.mjs';
import { encodeBase58Check } from '../lib/verify.mjs';

const DATA_DIR = path.dirname(fileURLToPath(import.meta.url));
const SOURCE_PATH = path.join(DATA_DIR, 'story-source.json');

const MATERIALIZED_FILES = {
  accounts: path.join(DATA_DIR, 'accounts.json'),
  anchorLog: path.join(DATA_DIR, 'anchor-log.json'),
  records: path.join(DATA_DIR, 'records.json'),
  expected: path.join(DATA_DIR, 'expected.json'),
};

/**
 * Derive a deterministic, valid 25-byte Base58Check Koinos address (version 0x00)
 * from a synthetic label. No real private key exists for these addresses.
 */
export function deriveSyntheticKoinosAddress(seed) {
  const hash20 = createHash('sha256').update(seed, 'utf8').digest().subarray(0, 20);
  const payload = new Uint8Array(21);
  payload[0] = 0x00;
  payload.set(hash20, 1);
  return encodeBase58Check(payload);
}

/**
 * Encode all synthetic records using canonical DAG-CBOR and build the synthetic
 * Koinos account registry, ordered `version_anchored` log, PDS records, and
 * expected fingerprints and CIDs.
 */
export function buildFixture() {
  const source = JSON.parse(fs.readFileSync(SOURCE_PATH, 'utf8'));

  const aliceSrc = source.participants.alice;
  const benSrc = source.participants.ben;

  const aliceAccount = deriveSyntheticKoinosAddress(aliceSrc.addressSeed);
  const benAccount = deriveSyntheticKoinosAddress(benSrc.addressSeed);

  const accounts = [
    {
      name: aliceSrc.name,
      app: aliceSrc.app,
      account: aliceAccount,
      at_did: aliceSrc.atDid,
      registered_at: aliceSrc.registeredAt,
      app_keys: [],
    },
    {
      name: benSrc.name,
      app: benSrc.app,
      account: benAccount,
      at_did: benSrc.atDid,
      registered_at: benSrc.registeredAt,
      app_keys: [],
    },
  ];

  const records = {};

  // Two-way link records (`online.opensocial.link/self`).
  const aliceLinkUri = `at://${aliceSrc.atDid}/online.opensocial.link/self`;
  const aliceLinkValue = {
    $type: 'online.opensocial.link',
    koinosAccount: aliceAccount,
    createdAt: aliceSrc.linkCreatedAt,
  };
  const aliceLinkFp = fingerprintHex(aliceLinkValue);
  const aliceLinkCid = cidForRecord(aliceLinkValue);
  records[aliceLinkUri] = { cid: aliceLinkCid, value: aliceLinkValue };

  const benLinkUri = `at://${benSrc.atDid}/online.opensocial.link/self`;
  const benLinkValue = {
    $type: 'online.opensocial.link',
    koinosAccount: benAccount,
    createdAt: benSrc.linkCreatedAt,
  };
  const benLinkFp = fingerprintHex(benLinkValue);
  const benLinkCid = cidForRecord(benLinkValue);
  records[benLinkUri] = { cid: benLinkCid, value: benLinkValue };

  // Step 1: Alice (App A) posts version 1.
  const v1Src = source.posts.aliceV1;
  const aliceV1Uri = `at://${aliceSrc.atDid}/online.opensocial.post/${v1Src.tid}`;
  const aliceV1Value = {
    $type: 'online.opensocial.post',
    text: v1Src.text,
    langs: v1Src.langs,
    createdAt: v1Src.createdAt,
  };
  const aliceV1Fp = fingerprintHex(aliceV1Value);
  const aliceV1Cid = cidForRecord(aliceV1Value);
  records[aliceV1Uri] = { cid: aliceV1Cid, value: aliceV1Value };

  // Step 2: Ben (App B) replies to Alice's exact version 1.
  const replySrc = source.posts.benReply;
  const benReplyUri = `at://${benSrc.atDid}/online.opensocial.post/${replySrc.tid}`;
  const benReplyValue = {
    $type: 'online.opensocial.post',
    text: replySrc.text,
    langs: replySrc.langs,
    createdAt: replySrc.createdAt,
    reply: {
      uri: aliceV1Uri,
      cid: aliceV1Cid,
      postId: aliceV1Fp,
      author: aliceAccount,
    },
  };
  const benReplyFp = fingerprintHex(benReplyValue);
  const benReplyCid = cidForRecord(benReplyValue);
  records[benReplyUri] = { cid: benReplyCid, value: benReplyValue };

  // Step 3: Alice (App A) edits her post to version 2.
  const v2Src = source.posts.aliceV2;
  const aliceV2Uri = `at://${aliceSrc.atDid}/online.opensocial.post/${v2Src.tid}`;
  const aliceV2Value = {
    $type: 'online.opensocial.post',
    text: v2Src.text,
    langs: v2Src.langs,
    createdAt: v2Src.createdAt,
    previous: {
      uri: aliceV1Uri,
      cid: aliceV1Cid,
      postId: aliceV1Fp,
    },
  };
  const aliceV2Fp = fingerprintHex(aliceV2Value);
  const aliceV2Cid = cidForRecord(aliceV2Value);
  records[aliceV2Uri] = { cid: aliceV2Cid, value: aliceV2Value };

  // Ordered Koinos `opensocial.version_anchored` log as OSP v2 core records it.
  const anchorLog = [
    {
      author: aliceAccount,
      signer: aliceAccount,
      at_uri: aliceV1Uri,
      fingerprint: aliceV1Fp,
      previous_fingerprint: '',
      post_id: aliceV1Fp,
      version: 1,
      parent_author: '',
      parent_post_id: '',
      parent_fingerprint: '',
      at_did: aliceSrc.atDid,
      block_height: v1Src.blockHeight,
      block_time: v1Src.blockTime,
      author_sequence: 1,
    },
    {
      author: benAccount,
      signer: benAccount,
      at_uri: benReplyUri,
      fingerprint: benReplyFp,
      previous_fingerprint: '',
      post_id: benReplyFp,
      version: 1,
      parent_author: aliceAccount,
      parent_post_id: aliceV1Fp,
      parent_fingerprint: aliceV1Fp,
      at_did: benSrc.atDid,
      block_height: replySrc.blockHeight,
      block_time: replySrc.blockTime,
      author_sequence: 1,
    },
    {
      author: aliceAccount,
      signer: aliceAccount,
      at_uri: aliceV2Uri,
      fingerprint: aliceV2Fp,
      previous_fingerprint: aliceV1Fp,
      post_id: aliceV1Fp,
      version: 2,
      parent_author: '',
      parent_post_id: '',
      parent_fingerprint: '',
      at_did: aliceSrc.atDid,
      block_height: v2Src.blockHeight,
      block_time: v2Src.blockTime,
      author_sequence: 2,
    },
  ];

  const expected = {
    accounts: {
      alice: {
        account: aliceAccount,
        at_did: aliceSrc.atDid,
        link_uri: aliceLinkUri,
        link_fingerprint: aliceLinkFp,
        link_cid: aliceLinkCid,
      },
      ben: {
        account: benAccount,
        at_did: benSrc.atDid,
        link_uri: benLinkUri,
        link_fingerprint: benLinkFp,
        link_cid: benLinkCid,
      },
    },
    records: {
      aliceV1: {
        at_uri: aliceV1Uri,
        post_id: aliceV1Fp,
        fingerprint: aliceV1Fp,
        cid: aliceV1Cid,
        version: 1,
      },
      benReply: {
        at_uri: benReplyUri,
        post_id: benReplyFp,
        fingerprint: benReplyFp,
        cid: benReplyCid,
        version: 1,
        parent_fingerprint: aliceV1Fp,
      },
      aliceV2: {
        at_uri: aliceV2Uri,
        post_id: aliceV1Fp,
        previous_fingerprint: aliceV1Fp,
        fingerprint: aliceV2Fp,
        cid: aliceV2Cid,
        version: 2,
      },
    },
  };

  return { accounts, anchorLog, records, expected };
}

export function hasMaterializedFiles() {
  return Object.values(MATERIALIZED_FILES).every((filePath) => fs.existsSync(filePath));
}

export function writeFixtureFiles() {
  const fixture = buildFixture();
  fs.writeFileSync(MATERIALIZED_FILES.accounts, `${JSON.stringify(fixture.accounts, null, 2)}\n`);
  fs.writeFileSync(MATERIALIZED_FILES.anchorLog, `${JSON.stringify(fixture.anchorLog, null, 2)}\n`);
  fs.writeFileSync(MATERIALIZED_FILES.records, `${JSON.stringify(fixture.records, null, 2)}\n`);
  fs.writeFileSync(MATERIALIZED_FILES.expected, `${JSON.stringify(fixture.expected, null, 2)}\n`);
  return fixture;
}

/**
 * Load materialized JSON fixtures from fixtures/ if present, or compute them in memory
 * directly with the canonical DAG-CBOR encoder.
 */
export function loadFixture() {
  if (hasMaterializedFiles()) {
    return {
      accounts: JSON.parse(fs.readFileSync(MATERIALIZED_FILES.accounts, 'utf8')),
      anchorLog: JSON.parse(fs.readFileSync(MATERIALIZED_FILES.anchorLog, 'utf8')),
      records: JSON.parse(fs.readFileSync(MATERIALIZED_FILES.records, 'utf8')),
      expected: JSON.parse(fs.readFileSync(MATERIALIZED_FILES.expected, 'utf8')),
      source: 'disk',
    };
  }
  return {
    ...buildFixture(),
    source: 'generated',
  };
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const fixture = writeFixtureFiles();
  console.log('Generated synthetic OSP v2 fixtures in apps/osp-v2-example/fixtures/:');
  for (const [label, info] of Object.entries(fixture.expected.records)) {
    console.log(`  ${label}: fingerprint=${info.fingerprint} cid=${info.cid}`);
  }
}
