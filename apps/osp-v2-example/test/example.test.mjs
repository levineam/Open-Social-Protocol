import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  cidForRecord,
  cidFromFingerprint,
  encodeDagCbor,
  fingerprintHex,
  parseCid,
} from '../lib/dagcbor.mjs';
import { decodeKoinosAddress, verifyAnchorLog } from '../lib/verify.mjs';
import { buildFixture, hasMaterializedFiles, loadFixture } from '../fixtures/generate.mjs';
import { runStory } from '../run.mjs';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const RUN_SCRIPT = path.resolve(TEST_DIR, '..', 'run.mjs');

function hex(bytes) {
  return Buffer.from(bytes).toString('hex');
}

test('canonical DAG-CBOR encodes primitives, integers, arrays, and sorted map keys', () => {
  assert.equal(hex(encodeDagCbor(0)), '00');
  assert.equal(hex(encodeDagCbor(23)), '17');
  assert.equal(hex(encodeDagCbor(24)), '1818');
  assert.equal(hex(encodeDagCbor(255)), '18ff');
  assert.equal(hex(encodeDagCbor(256)), '190100');
  assert.equal(hex(encodeDagCbor(65535)), '19ffff');
  assert.equal(hex(encodeDagCbor(65536)), '1a00010000');

  assert.equal(hex(encodeDagCbor(-1)), '20');
  assert.equal(hex(encodeDagCbor(-24)), '37');
  assert.equal(hex(encodeDagCbor(-25)), '3818');
  assert.equal(hex(encodeDagCbor(-1000)), '3903e7');

  assert.equal(hex(encodeDagCbor(false)), 'f4');
  assert.equal(hex(encodeDagCbor(true)), 'f5');
  assert.equal(hex(encodeDagCbor(null)), 'f6');

  assert.equal(hex(encodeDagCbor('')), '60');
  assert.equal(hex(encodeDagCbor('a')), '6161');
  assert.equal(hex(encodeDagCbor('IETF')), '6449455446');

  assert.equal(hex(encodeDagCbor([])), '80');
  assert.equal(hex(encodeDagCbor([1, 2, 3])), '83010203');

  // Map keys must be sorted by UTF-8 byte length first, then bytewise.
  const mapA = { bb: 1, a: 2, aa: 3, b: 4 };
  const mapB = { a: 2, b: 4, aa: 3, bb: 1 };
  assert.equal(hex(encodeDagCbor(mapA)), 'a46161026162046261610362626201');
  assert.equal(hex(encodeDagCbor(mapA)), hex(encodeDagCbor(mapB)));

  // Record key order independence.
  const rec1 = {
    createdAt: '2026-12-17T16:05:00Z',
    langs: ['en'],
    $type: 'online.opensocial.post',
    text: 'The footbridge is open.',
  };
  const rec2 = {
    text: 'The footbridge is open.',
    $type: 'online.opensocial.post',
    langs: ['en'],
    createdAt: '2026-12-17T16:05:00Z',
  };
  assert.equal(hex(encodeDagCbor(rec1)), hex(encodeDagCbor(rec2)));
  assert.equal(cidForRecord(rec1), cidForRecord(rec2));

  assert.throws(() => encodeDagCbor(undefined), TypeError);
  assert.throws(() => encodeDagCbor(Number.NaN), TypeError);
  assert.throws(() => encodeDagCbor(Number.POSITIVE_INFINITY), TypeError);
  assert.throws(() => encodeDagCbor(1.5), TypeError);
});

test('CIDv1 (dag-cbor 0x71, sha2-256) builds and parses canonical base32 lowercase with "b" prefix', () => {
  const zeroDigest = '00'.repeat(32);
  const zeroCid = cidFromFingerprint(zeroDigest);
  assert.ok(zeroCid.startsWith('bafyrei'));
  assert.equal(zeroCid.length, 59);
  assert.match(zeroCid, /^b[a-z2-7]{58}$/);
  assert.equal(parseCid(zeroCid).fingerprintHex, zeroDigest);

  const sample = {
    $type: 'online.opensocial.post',
    text: 'The footbridge is open.',
    langs: ['en'],
    createdAt: '2026-12-17T16:05:00Z',
  };
  const fp = fingerprintHex(sample);
  const cid = cidForRecord(sample);
  assert.ok(cid.startsWith('bafyrei'));
  assert.equal(cid.length, 59);
  assert.equal(parseCid(cid).fingerprintHex, fp);

  assert.throws(() => parseCid(`z${cid.slice(1)}`));
  assert.throws(() => parseCid(cid.toUpperCase()));
  assert.throws(() => parseCid(cid.slice(0, -1)));
});

test('synthetic fixture matches encoder output and valid 25-byte Base58Check addresses', () => {
  const fixture = loadFixture();
  const rebuilt = buildFixture();

  if (hasMaterializedFiles()) {
    assert.deepEqual(fixture.accounts, rebuilt.accounts);
    assert.deepEqual(fixture.anchorLog, rebuilt.anchorLog);
    assert.deepEqual(fixture.records, rebuilt.records);
    assert.deepEqual(fixture.expected, rebuilt.expected);
  }

  for (const acct of fixture.accounts) {
    assert.equal(decodeKoinosAddress(acct.account).length, 25);
    assert.ok(acct.at_did.startsWith('did:plc:'));
  }

  for (const info of Object.values(fixture.expected.records)) {
    const stored = fixture.records[info.at_uri];
    assert.ok(stored, `missing stored record for ${info.at_uri}`);
    assert.equal(fingerprintHex(stored.value), info.fingerprint);
    assert.equal(cidForRecord(stored.value), info.cid);
    assert.equal(stored.cid, info.cid);
  }

  for (const entry of fixture.anchorLog) {
    assert.equal(typeof entry.author_sequence, 'number');
    assert.ok(entry.author_sequence >= 1);
    assert.equal('sequence' in entry, false);
  }
});

test('5-step cross-app story passes and handles removed version 1 without substituting version 2', () => {
  const fixture = loadFixture();
  const { output, stages } = runStory(fixture);

  // Verify step-by-step output headings and texts.
  assert.match(output, /Step 1: Alice \(App A\) posts version 1/);
  assert.match(output, /"The footbridge is open\."/);
  assert.match(output, /Step 2: Ben \(App B\) replies to Alice version 1/);
  assert.match(output, /"Is the ramp open too\?"/);
  assert.match(output, /Step 3: Alice \(App A\) edits her post to version 2/);
  assert.match(output, /"The footbridge is open\. The ramp is closed until Friday\."/);
  assert.match(output, /Step 4: Both App A and App B independently verify the conversation/);
  assert.match(output, /Both App A and App B agree that Ben answered version 1, not version 2\./);
  assert.match(output, /Step 5: Version 1 AT record removed from PDS \(Koinos anchor remains\)/);
  assert.match(output, /anchored_record_unavailable/);
  assert.match(output, /Ben reply: status=unconfirmed \(parent_unavailable\)/);
  assert.match(
    output,
    /Version 1 is unavailable \(anchored_record_unavailable\), Ben reply is unconfirmed \(parent_unavailable\), and version 2 text is never substituted in its place\./,
  );
  assert.match(output, /All 5 story steps verified\./);

  // Both App A and App B independently confirm Ben answered version 1.
  for (const view of [stages.appAView, stages.appBView]) {
    assert.equal(view.entries.length, 3);
    for (const item of view.entries) {
      assert.equal(item.status, 'confirmed');
      assert.equal(item.checks.length, 6);
      assert.ok(item.checks.every((c) => c.ok));
    }

    const [v1, reply, v2] = view.entries;
    assert.equal(v1.version, 1);
    assert.equal(v1.versionCount, 2);
    assert.equal(v1.isHead, false);
    assert.equal(v2.version, 2);
    assert.equal(v2.versionCount, 2);
    assert.equal(v2.isHead, true);
    assert.equal(v2.postId, v1.fingerprint);

    assert.equal(reply.parentContext.fingerprint, v1.fingerprint);
    assert.equal(reply.parentContext.version, 1);
    assert.equal(reply.parentContext.versionCount, 2);
    assert.equal(reply.parentContext.isHead, false);
    assert.equal(reply.parentContext.text, 'The footbridge is open.');
  }

  // Step 5: With version 1 removed, reader reports it unavailable and never shows v2 text in its place.
  const [missingV1, benReplyAfterDelete, aliceV2AfterDelete] = stages.stage5.entries;
  assert.equal(missingV1.status, 'unavailable');
  assert.equal(missingV1.reason, 'anchored_record_unavailable');
  assert.equal(missingV1.text, null);
  assert.equal(missingV1.version, 1);
  assert.equal(missingV1.versionCount, 2);
  assert.equal(missingV1.isHead, false);

  assert.equal(aliceV2AfterDelete.status, 'confirmed');
  assert.equal(aliceV2AfterDelete.isHead, true);
  assert.equal(
    aliceV2AfterDelete.text,
    'The footbridge is open. The ramp is closed until Friday.',
  );

  assert.equal(benReplyAfterDelete.status, 'unconfirmed');
  assert.equal(benReplyAfterDelete.reason, 'parent_unavailable');
  assert.equal(benReplyAfterDelete.text, 'Is the ramp open too?');
  assert.equal(benReplyAfterDelete.checks.length, 6);
  assert.ok(benReplyAfterDelete.checks.slice(0, 5).every((c) => c.ok));
  assert.equal(benReplyAfterDelete.checks[5].step, 6);
  assert.equal(benReplyAfterDelete.checks[5].ok, false);
  assert.equal(benReplyAfterDelete.parentContext.version, 1);
  assert.equal(benReplyAfterDelete.parentContext.isHead, false);
  assert.equal(benReplyAfterDelete.parentContext.status, 'unavailable');
  assert.equal(benReplyAfterDelete.parentContext.reason, 'anchored_record_unavailable');
  assert.equal(benReplyAfterDelete.parentContext.text, null);
  const aliceV1Key = `${missingV1.author}:${missingV1.fingerprint}`;
  assert.deepEqual(stages.stage5.repliesByParentKey.get(aliceV1Key), [benReplyAfterDelete]);
});

test('run.mjs CLI exits 0 and prints the expected story output', () => {
  const stdout = execFileSync(process.execPath, [RUN_SCRIPT], { encoding: 'utf8' });
  const { output } = runStory();
  assert.equal(stdout, output);
});

test('tampered record is reported unavailable per records.md (both original CID and recomputed unanchored CID)', () => {
  const fixture = loadFixture();
  const v1Uri = fixture.expected.records.aliceV1.at_uri;
  const v2Uri = fixture.expected.records.aliceV2.at_uri;

  // Case A: PDS alters post text without changing CID.
  const tamperedRecordsA = structuredClone(fixture.records);
  tamperedRecordsA[v1Uri].value.text = 'The footbridge is closed.';
  const resultA = verifyAnchorLog({
    accounts: fixture.accounts,
    anchorLog: fixture.anchorLog,
    records: tamperedRecordsA,
  });
  assert.equal(resultA.entries[0].status, 'unavailable');
  assert.equal(resultA.entries[0].reason, 'anchored_record_unavailable');
  assert.equal(resultA.entries[0].text, null);
  assert.equal(resultA.entries[0].record, null);
  assert.equal(resultA.entries[0].checks[1].ok, false);
  // Ben's reply must be unconfirmed (parent_unavailable) and never display tampered parent text.
  assert.equal(resultA.entries[1].status, 'unconfirmed');
  assert.equal(resultA.entries[1].reason, 'parent_unavailable');
  assert.equal(resultA.entries[1].text, 'Is the ramp open too?');
  assert.equal(resultA.entries[1].parentContext.status, 'unavailable');
  assert.equal(resultA.entries[1].parentContext.reason, 'anchored_record_unavailable');
  assert.equal(resultA.entries[1].parentContext.text, null);

  // Case B: PDS alters post text AND recomputes a matching CID that was never anchored on Koinos.
  const tamperedRecordsB = structuredClone(fixture.records);
  tamperedRecordsB[v2Uri].value.text = 'The footbridge is open. The ramp is open too.';
  tamperedRecordsB[v2Uri].cid = cidForRecord(tamperedRecordsB[v2Uri].value);
  const resultB = verifyAnchorLog({
    accounts: fixture.accounts,
    anchorLog: fixture.anchorLog,
    records: tamperedRecordsB,
  });
  assert.equal(resultB.entries[2].status, 'unavailable');
  assert.equal(resultB.entries[2].reason, 'anchored_record_unavailable');
  assert.equal(resultB.entries[2].text, null);
  assert.equal(resultB.entries[2].record, null);
  assert.equal(resultB.entries[2].checks[1].ok, false);
});

test('broken two-way account link marks both author posts and replies to them unconfirmed', () => {
  const fixture = loadFixture();
  const aliceLinkUri = fixture.expected.accounts.alice.link_uri;
  const benAccount = fixture.expected.accounts.ben.account;

  const tamperedRecords = structuredClone(fixture.records);
  tamperedRecords[aliceLinkUri].value.koinosAccount = benAccount;
  tamperedRecords[aliceLinkUri].cid = cidForRecord(tamperedRecords[aliceLinkUri].value);

  const result = verifyAnchorLog({
    accounts: fixture.accounts,
    anchorLog: fixture.anchorLog,
    records: tamperedRecords,
  });
  assert.equal(result.entries[0].status, 'unconfirmed');
  assert.equal(result.entries[0].reason, 'two_way_link_mismatch');
  assert.equal(result.entries[1].status, 'unconfirmed');
  assert.equal(result.entries[1].reason, 'parent_unavailable');
  assert.equal(result.entries[1].parentContext.status, 'unconfirmed');
  assert.equal(result.entries[1].parentContext.reason, 'two_way_link_mismatch');
  assert.equal(result.entries[1].parentContext.text, null);
  assert.equal(result.entries[2].status, 'unconfirmed');
  assert.equal(result.entries[2].reason, 'two_way_link_mismatch');
});

test('nested reply verification recurses through ancestor reply parents per records.md', () => {
  const fixture = loadFixture();
  const alice = fixture.expected.accounts.alice;
  const ben = fixture.expected.accounts.ben;
  const benReplyInfo = fixture.expected.records.benReply;

  const nestedReplyUri = `at://${alice.at_did}/online.opensocial.post/3lf2cbk4m5n2a`;
  const nestedReplyValue = {
    $type: 'online.opensocial.post',
    text: 'No, the ramp is still closed.',
    langs: ['en'],
    createdAt: '2026-12-17T16:15:00Z',
    reply: {
      uri: benReplyInfo.at_uri,
      cid: benReplyInfo.cid,
      postId: benReplyInfo.post_id,
      author: ben.account,
    },
  };
  const nestedReplyFp = fingerprintHex(nestedReplyValue);
  const nestedReplyCid = cidForRecord(nestedReplyValue);

  const recordsWithNested = {
    ...structuredClone(fixture.records),
    [nestedReplyUri]: { cid: nestedReplyCid, value: nestedReplyValue },
  };
  const anchorLogWithNested = [
    ...structuredClone(fixture.anchorLog),
    {
      author: alice.account,
      signer: alice.account,
      at_uri: nestedReplyUri,
      fingerprint: nestedReplyFp,
      previous_fingerprint: '',
      post_id: nestedReplyFp,
      version: 1,
      parent_author: ben.account,
      parent_post_id: benReplyInfo.post_id,
      parent_fingerprint: benReplyInfo.fingerprint,
      at_did: alice.at_did,
      block_height: 100004,
      block_time: 1797524100000,
      author_sequence: 3,
    },
  ];

  // With all ancestor records present, the nested reply is confirmed.
  const fullResult = verifyAnchorLog({
    accounts: fixture.accounts,
    anchorLog: anchorLogWithNested,
    records: recordsWithNested,
  });
  assert.equal(fullResult.entries[3].status, 'confirmed');
  assert.equal(fullResult.entries[3].parentContext.status, 'confirmed');
  assert.equal(fullResult.entries[3].parentContext.text, 'Is the ramp open too?');

  // Removing the grandparent (Alice v1) invalidates both Ben's reply and Alice's nested reply.
  const recordsWithoutGrandparent = structuredClone(recordsWithNested);
  delete recordsWithoutGrandparent[fixture.expected.records.aliceV1.at_uri];
  const brokenResult = verifyAnchorLog({
    accounts: fixture.accounts,
    anchorLog: anchorLogWithNested,
    records: recordsWithoutGrandparent,
  });
  assert.equal(brokenResult.entries[0].status, 'unavailable');
  assert.equal(brokenResult.entries[1].status, 'unconfirmed');
  assert.equal(brokenResult.entries[1].reason, 'parent_unavailable');
  assert.equal(brokenResult.entries[3].status, 'unconfirmed');
  assert.equal(brokenResult.entries[3].reason, 'parent_unavailable');
  assert.equal(brokenResult.entries[3].text, 'No, the ramp is still closed.');
  assert.equal(brokenResult.entries[3].parentContext.status, 'unconfirmed');
  assert.equal(brokenResult.entries[3].parentContext.reason, 'parent_unavailable');
  assert.equal(brokenResult.entries[3].parentContext.text, null);
});

test('explicit disagreeing fingerprint field on reply is rejected per records.md rule', () => {
  const fixture = loadFixture();
  const benReplyUri = fixture.expected.records.benReply.at_uri;

  const tamperedRecords = structuredClone(fixture.records);
  tamperedRecords[benReplyUri].value.reply.fingerprint = '00'.repeat(32);
  const newFp = fingerprintHex(tamperedRecords[benReplyUri].value);
  tamperedRecords[benReplyUri].cid = cidForRecord(tamperedRecords[benReplyUri].value);

  const tamperedAnchorLog = structuredClone(fixture.anchorLog);
  tamperedAnchorLog[1].fingerprint = newFp;
  tamperedAnchorLog[1].post_id = newFp;

  const result = verifyAnchorLog({
    accounts: fixture.accounts,
    anchorLog: tamperedAnchorLog,
    records: tamperedRecords,
  });
  assert.equal(result.entries[1].status, 'unconfirmed');
  assert.equal(result.entries[1].reason, 'explicit_reply_fingerprint_mismatch');
});

test('a link record that cannot be DAG-CBOR encoded fails its own check without aborting the run', async () => {
  const fixture = await loadFixture();
  const records = structuredClone(fixture.records);
  const linkUri = Object.keys(records).find((uri) => uri.endsWith('/online.opensocial.link/self'));
  records[linkUri].value.note = 1.5; // an extra field the encoder rejects (floats are not valid DAG-CBOR here)
  const result = verifyAnchorLog({ accounts: fixture.accounts, anchorLog: fixture.anchorLog, records });
  assert.ok(result, 'verifier returns a result instead of throwing');
  const text = JSON.stringify(result);
  assert.match(text, /link_dag_cbor_encode_failed/, 'the bad link fails with its own reason');
});
