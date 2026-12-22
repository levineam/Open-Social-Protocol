import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
  blobCidFromDigest,
  cidForBlob,
  cidForRecord,
  encodeDagCbor,
  fingerprintHex,
  parseBlobCid,
  parseCid,
} from '../lib/dagcbor.mjs';
import {
  MAX_BODY_BYTES,
  MAX_FIGURE_BYTES,
  MAX_SELECTOR_MATCHES,
  isValidTid,
  matchTextQuoteSelector,
  validateFigurePath,
  verifyAnchorLog,
} from '../lib/verify.mjs';
import { readAnchorLogIndependently } from '../lib/independent-reader.mjs';
import { deriveSyntheticKoinosAddress, loadFixture } from '../fixtures/generate.mjs';

const SYNTHETIC_PNG = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
  0xde, 0x00, 0x00, 0x00, 0x0c, 0x49, 0x44, 0x41,
  0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00,
  0x00, 0x03, 0x01, 0x01, 0x00, 0x18, 0xdd, 0x8d,
  0xb0, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e,
  0x44, 0xae, 0x42, 0x60, 0x82,
]);

function sha256Hex(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * Build a deterministic synthetic Markdown article >= 130,000 UTF-8 bytes
 * containing YAML front matter, sections, a Markdown table, a local figure
 * reference (`figures/coupled-flow.png`), a deep quotable claim past byte
 * 100,000, and inline citations + References.
 */
function buildSyntheticArticle({ revision = 1 } = {}) {
  const header = [
    '---',
    `title: "Synthetic Thermodynamics of Coupled Ledgers (Revision ${revision})"`,
    'author: "Alice (Synthetic)"',
    'publishedAt: "2026-12-20T12:00:00Z"',
    '---',
    '',
    `# Synthetic Thermodynamics of Coupled Ledgers (Revision ${revision})`,
    '',
    'This synthetic paper exercises long-form AT Protocol Markdown blobs in Open Social Protocol v2.',
    'It is intentionally larger than 130,000 bytes (over 3x the 40,000-byte inline post limit) and',
    'includes a data table, a local figure blob reference, and scholarly citations [^1][^2].',
    '',
    '## 1. Summary Table',
    '',
    '| Subsystem | Flux (J/s) | Entropy Rate (J/K/s) | Reference |',
    '| --- | ---: | ---: | --- |',
    `| Primary reservoir | ${revision === 1 ? '412.5' : '418.0'} | 1.375 | [^1] |`,
    '| Exchange channel | 289.0 | 0.963 | [^2] |',
    '| Dissipation sink | 123.5 | 0.412 | [^3] |',
    '',
    '## 2. Architecture Figure',
    '',
    '![Figure 1: Coupled energy transfer across synthetic reservoirs](figures/coupled-flow.png)',
    '',
    'The figure above is stored as a content-addressed AT Protocol image blob and referenced by',
    'its relative path so the Markdown bytes remain identical across Git and AT repositories.',
    '',
  ].join('\n');

  const sectionLines = [];
  for (let i = 1; i <= 320; i += 1) {
    sectionLines.push(
      `### Section 3.${i}: Synthetic Derivation Step ${i}`,
      '',
      `In synthetic trial ${i} (revision ${revision}), conservation of total energy constrains the coupled transfer across node ${i} while irreversible dissipation strictly increases total entropy (ΔS ≥ 0) — see [^1] and [^2]. ` +
        `Repeated measurements confirm that byte-exact archival prevents subtle rounding drift across independent verification clients and mirrors in group ${i % 7}.`,
      '',
    );
  }

  const deepClaimV1 =
    'Exact conservation holds only when the boundary work term accounts for every irreversible dissipation channel [Ref-42].';
  const deepClaimV2 =
    'Exact conservation holds only when the revised boundary work term accounts for both thermal and informational dissipation channels [Ref-42].';

  const deepSection = [
    '## 4. Deep Verification Passage',
    '',
    'After reviewing all 320 synthetic trials, we state the primary empirical conclusion explicitly: ',
    revision === 1 ? deepClaimV1 : deepClaimV2,
    ' Subsequent edits refine this boundary statement without mutating prior anchored versions.',
    '',
    '## References',
    '',
    '[^1]: Synthetic Author A (2024). *Foundations of Synthetic Dissipation*, Journal of Test Systems, 12(3), 44–68.',
    '[^2]: Synthetic Author B (2025). *Content-Addressed Verification of Long Manuscripts*, Archive Notes, 7(1), 1–19.',
    '[^3]: Synthetic Author C (2026). *Version-Pinned Discourse Over Immutable Logs*, Protocol Monograph, pp. 102–118.',
    '',
  ].join('\n');

  const markdown = `${header}${sectionLines.join('\n')}${deepSection}`;
  const bytes = Buffer.from(markdown, 'utf8');
  return {
    markdown,
    bytes: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    quotedPassage: revision === 1 ? deepClaimV1 : deepClaimV2,
  };
}

function makeBlobRef(bytes, mimeType) {
  return {
    $type: 'blob',
    ref: { $link: cidForBlob(bytes) },
    mimeType,
    size: bytes.byteLength,
  };
}

function buildLongFormScenario() {
  const aliceDid = 'did:plc:4ryk2gyqe3snlgjqj4uvfgku';
  const benDid = 'did:plc:7mhoqtqmxd3zs3vvuwz6bwhk';
  const aliceAccount = deriveSyntheticKoinosAddress('osp-v2-example:account:alice');
  const benAccount = deriveSyntheticKoinosAddress('osp-v2-example:account:ben');

  const accounts = [
    {
      name: 'Alice',
      app: 'App A',
      account: aliceAccount,
      at_did: aliceDid,
      registered_at: 1797523200000,
      app_keys: [],
    },
    {
      name: 'Ben',
      app: 'App B',
      account: benAccount,
      at_did: benDid,
      registered_at: 1797523260000,
      app_keys: [],
    },
  ];

  const records = {};
  const blobs = {};

  const aliceLinkUri = `at://${aliceDid}/online.opensocial.link/self`;
  const aliceLinkVal = {
    $type: 'online.opensocial.link',
    koinosAccount: aliceAccount,
    createdAt: '2026-12-20T11:00:00Z',
  };
  records[aliceLinkUri] = { cid: cidForRecord(aliceLinkVal), value: aliceLinkVal };

  const benLinkUri = `at://${benDid}/online.opensocial.link/self`;
  const benLinkVal = {
    $type: 'online.opensocial.link',
    koinosAccount: benAccount,
    createdAt: '2026-12-20T11:01:00Z',
  };
  records[benLinkUri] = { cid: cidForRecord(benLinkVal), value: benLinkVal };

  // 1. Alice publishes version 1 of a ~130,000+ byte Markdown article with table, figure, and citations.
  const articleV1 = buildSyntheticArticle({ revision: 1 });
  const figureCid = cidForBlob(SYNTHETIC_PNG);
  const v1BodyCid = cidForBlob(articleV1.bytes);
  blobs[`${aliceDid}:${v1BodyCid}`] = Uint8Array.from(articleV1.bytes);
  blobs[`${aliceDid}:${figureCid}`] = Uint8Array.from(SYNTHETIC_PNG);

  const v1Preview =
    'Preview: Synthetic Thermodynamics of Coupled Ledgers (Revision 1) — open the Markdown body blob to read the full paper.';
  const v1Uri = `at://${aliceDid}/online.opensocial.post/3lf5a2b2c3d2a`;
  const v1Value = {
    $type: 'online.opensocial.post',
    text: v1Preview,
    title: 'Synthetic Thermodynamics of Coupled Ledgers (Revision 1)',
    publishedAt: '2026-12-20T12:00:00Z',
    canonicalUrl: 'https://example.test/articles/synthetic-coupled-ledgers',
    langs: ['en'],
    body: makeBlobRef(articleV1.bytes, 'text/markdown'),
    figures: [
      {
        path: 'figures/coupled-flow.png',
        blob: makeBlobRef(SYNTHETIC_PNG, 'image/png'),
        alt: 'Coupled energy transfer across synthetic reservoirs',
      },
    ],
    createdAt: '2026-12-20T12:00:00Z',
  };
  const v1Fp = fingerprintHex(v1Value);
  const v1Cid = cidForRecord(v1Value);
  records[v1Uri] = { cid: v1Cid, value: v1Value };

  // 2. Alice edits the article to version 2 with its own ~130,000+ byte Markdown body blob.
  const articleV2 = buildSyntheticArticle({ revision: 2 });
  const v2BodyCid = cidForBlob(articleV2.bytes);
  blobs[`${aliceDid}:${v2BodyCid}`] = Uint8Array.from(articleV2.bytes);

  const v2Preview =
    'Preview: Synthetic Thermodynamics of Coupled Ledgers (Revision 2) — updated boundary work analysis.';
  const v2Uri = `at://${aliceDid}/online.opensocial.post/3lf5b7y6x7w2b`;
  const v2Value = {
    $type: 'online.opensocial.post',
    text: v2Preview,
    title: 'Synthetic Thermodynamics of Coupled Ledgers (Revision 2)',
    publishedAt: '2026-12-20T12:00:00Z',
    canonicalUrl: 'https://example.test/articles/synthetic-coupled-ledgers',
    langs: ['en'],
    body: makeBlobRef(articleV2.bytes, 'text/markdown'),
    figures: [
      {
        path: 'figures/coupled-flow.png',
        blob: makeBlobRef(SYNTHETIC_PNG, 'image/png'),
        alt: 'Coupled energy transfer across synthetic reservoirs',
      },
    ],
    previous: {
      uri: v1Uri,
      cid: v1Cid,
      postId: v1Fp,
    },
    createdAt: '2026-12-20T13:00:00Z',
  };
  const v2Fp = fingerprintHex(v2Value);
  const v2Cid = cidForRecord(v2Value);
  records[v2Uri] = { cid: v2Cid, value: v2Value };

  // 3. AFTER Alice's edit to v2, Ben replies to Alice's version 1 with a TextQuoteSelector
  //    quoting a passage deep inside v1's full Markdown body (absent from v1's preview and changed in v2).
  const benReplyUri = `at://${benDid}/online.opensocial.post/3lf5c4m5n6p2c`;
  const benReplyValue = {
    $type: 'online.opensocial.post',
    text: 'In Revision 1, does [Ref-42] include informational dissipation as well as thermal?',
    langs: ['en'],
    createdAt: '2026-12-20T14:00:00Z',
    reply: {
      uri: v1Uri,
      cid: v1Cid,
      postId: v1Fp,
      author: aliceAccount,
      selector: {
        exact: articleV1.quotedPassage,
        prefix: 'explicitly: \n',
        suffix: '\n Subsequent edits',
      },
    },
  };
  const benReplyFp = fingerprintHex(benReplyValue);
  const benReplyCid = cidForRecord(benReplyValue);
  records[benReplyUri] = { cid: benReplyCid, value: benReplyValue };

  // Anchor order: v1 (block 200001) -> v2 edit (block 200002) -> Ben reply to v1 AFTER edit (block 200003).
  const anchorLog = [
    {
      author: aliceAccount,
      signer: aliceAccount,
      at_uri: v1Uri,
      fingerprint: v1Fp,
      previous_fingerprint: '',
      post_id: v1Fp,
      version: 1,
      parent_author: '',
      parent_post_id: '',
      parent_fingerprint: '',
      at_did: aliceDid,
      block_height: 200001,
      block_time: 1797768000000,
      author_sequence: 1,
    },
    {
      author: aliceAccount,
      signer: aliceAccount,
      at_uri: v2Uri,
      fingerprint: v2Fp,
      previous_fingerprint: v1Fp,
      post_id: v1Fp,
      version: 2,
      parent_author: '',
      parent_post_id: '',
      parent_fingerprint: '',
      at_did: aliceDid,
      block_height: 200002,
      block_time: 1797771600000,
      author_sequence: 2,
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
      parent_post_id: v1Fp,
      parent_fingerprint: v1Fp,
      at_did: benDid,
      block_height: 200003,
      block_time: 1797775200000,
      author_sequence: 1,
    },
  ];

  return {
    aliceDid,
    benDid,
    aliceAccount,
    benAccount,
    accounts,
    records,
    blobs,
    anchorLog,
    articleV1,
    articleV2,
    v1Uri,
    v1Cid,
    v1Fp,
    v1BodyCid,
    v1Preview,
    v2Uri,
    v2Cid,
    v2Fp,
    v2BodyCid,
    v2Preview,
    figureCid,
    benReplyUri,
    benReplyCid,
    benReplyFp,
  };
}

function runBothReaders({ accounts, anchorLog, records, blobs }) {
  const readerA = verifyAnchorLog({ accounts, anchorLog, records, blobs });
  const readerB = readAnchorLogIndependently({ accounts, anchorLog, records, blobs });
  return [
    ['Reader A (lib/verify.mjs)', readerA],
    ['Reader B (lib/independent-reader.mjs)', readerB],
  ];
}

test('AT blob CIDv1 (raw 0x55) and DAG-CBOR Tag 42 IPLD links encode canonically and bind into record fingerprint', () => {
  const zeroDigest = '00'.repeat(32);
  const rawCid = blobCidFromDigest(zeroDigest);
  assert.ok(rawCid.startsWith('bafkrei'));
  assert.equal(rawCid.length, 59);
  assert.equal(parseBlobCid(rawCid).digestHex, zeroDigest);
  assert.throws(() => parseCid(rawCid), /dag-cbor codec/);

  // IPLD DAG-CBOR link encoding: CBOR tag 42 (d8 2a) + byte string length 37 (58 25) + 0x00 + 36-byte CIDv1.
  const encodedLink = encodeDagCbor({ $link: rawCid });
  assert.equal(
    Buffer.from(encodedLink).toString('hex'),
    `d82a58250001551220${zeroDigest}`,
  );

  // Changing a single byte of the Markdown body changes both the blob CID and the record fingerprint.
  const bodyA = Buffer.from('# Paper\n\nOriginal sentence.\n', 'utf8');
  const bodyB = Buffer.from('# Paper\n\nOriginal sentence!\n', 'utf8');
  const recA = {
    $type: 'online.opensocial.post',
    text: 'Preview',
    body: makeBlobRef(bodyA, 'text/markdown'),
    createdAt: '2026-12-20T12:00:00Z',
  };
  const recB = {
    ...recA,
    body: makeBlobRef(bodyB, 'text/markdown'),
  };
  assert.notEqual(recA.body.ref.$link, recB.body.ref.$link);
  assert.notEqual(fingerprintHex(recA), fingerprintHex(recB));
  assert.notEqual(cidForRecord(recA), cidForRecord(recB));

  // Changing a single byte of a figure image also changes the record fingerprint.
  const altPng = Uint8Array.from(SYNTHETIC_PNG);
  altPng[altPng.length - 1] ^= 0x01;
  const figRecA = {
    ...recA,
    figures: [{ path: 'figures/coupled-flow.png', blob: makeBlobRef(SYNTHETIC_PNG, 'image/png') }],
  };
  const figRecB = {
    ...recA,
    figures: [{ path: 'figures/coupled-flow.png', blob: makeBlobRef(altPng, 'image/png') }],
  };
  assert.notEqual(fingerprintHex(figRecA), fingerprintHex(figRecB));
});

test('130,000-byte Markdown article with table, figure and citations recovers byte-for-byte in both independent readers, edits to v2, and replies to v1 after the edit with full-body quote matching', () => {
  const s = buildLongFormScenario();

  // Confirm synthetic article size and contents.
  assert.ok(
    s.articleV1.bytes.byteLength >= 130_000,
    `expected >= 130,000 bytes, got ${s.articleV1.bytes.byteLength}`,
  );
  assert.ok(s.articleV2.bytes.byteLength >= 130_000);
  assert.ok(s.articleV1.bytes.byteLength <= MAX_BODY_BYTES);
  assert.match(s.articleV1.markdown, /\| Subsystem \| Flux \(J\/s\) \|/);
  assert.match(s.articleV1.markdown, /!\[Figure 1:[^\]]+\]\(figures\/coupled-flow\.png\)/);
  assert.match(s.articleV1.markdown, /\[\^1\]:/);
  assert.equal(s.v1Preview.includes(s.articleV1.quotedPassage), false);
  const expectedOffset = s.articleV1.markdown.indexOf(s.articleV1.quotedPassage);
  assert.ok(expectedOffset > 100_000, `quoted passage should be deep in article (offset=${expectedOffset})`);

  // Distinct blob CIDs and record fingerprints across versions; postId preserved.
  assert.notEqual(s.v1BodyCid, s.v2BodyCid);
  assert.notEqual(s.v1Fp, s.v2Fp);

  const v1ExpectedSha = sha256Hex(s.articleV1.bytes);
  const v2ExpectedSha = sha256Hex(s.articleV2.bytes);
  const figExpectedSha = sha256Hex(SYNTHETIC_PNG);

  for (const [label, view] of runBothReaders(s)) {
    assert.equal(view.entries.length, 3, `${label}: expected 3 entries`);
    const [v1, v2, reply] = view.entries;

    // Version 1 recovered byte-for-byte (older version after edit).
    assert.equal(v1.status, 'confirmed', `${label}: v1 confirmed`);
    assert.equal(v1.isLongForm, true, `${label}: v1 isLongForm`);
    assert.equal(v1.version, 1, `${label}: v1 version`);
    assert.equal(v1.versionCount, 2, `${label}: v1 versionCount`);
    assert.equal(v1.isHead, false, `${label}: v1 is not head after edit`);
    assert.equal(v1.postId, s.v1Fp, `${label}: v1 postId`);
    assert.equal(v1.bodyCid, s.v1BodyCid, `${label}: v1 bodyCid`);
    assert.equal(v1.bodySha256, v1ExpectedSha, `${label}: v1 bodySha256`);
    assert.equal(v1.preview, s.v1Preview, `${label}: v1 preview`);
    assert.equal(v1.body, s.articleV1.markdown, `${label}: v1 exact Markdown string`);
    assert.equal(v1.content, s.articleV1.markdown, `${label}: v1 authoritative content`);
    assert.equal(
      Buffer.compare(Buffer.from(v1.bodyBytes), Buffer.from(s.articleV1.bytes)),
      0,
      `${label}: v1 recovered byte-for-byte`,
    );
    assert.equal(v1.figures.length, 1, `${label}: v1 has 1 figure`);
    assert.equal(v1.figures[0].path, 'figures/coupled-flow.png');
    assert.equal(v1.figures[0].status, 'deferred', `${label}: figure fetched on demand, not eagerly`);
    assert.equal(v1.figures[0].bytes, null, `${label}: figure bytes not copied before load()`);
    const loadedFig = v1.figures[0].load();
    assert.equal(loadedFig.status, 'confirmed', `${label}: figure confirmed on load()`);
    assert.equal(loadedFig.sha256, figExpectedSha);
    assert.equal(
      Buffer.compare(Buffer.from(loadedFig.bytes), Buffer.from(SYNTHETIC_PNG)),
      0,
      `${label}: figure PNG recovered byte-for-byte`,
    );

    // Version 2 recovered byte-for-byte (current head).
    assert.equal(v2.status, 'confirmed', `${label}: v2 confirmed`);
    assert.equal(v2.isLongForm, true, `${label}: v2 isLongForm`);
    assert.equal(v2.version, 2, `${label}: v2 version`);
    assert.equal(v2.versionCount, 2, `${label}: v2 versionCount`);
    assert.equal(v2.isHead, true, `${label}: v2 is head`);
    assert.equal(v2.postId, s.v1Fp, `${label}: v2 inherits postId`);
    assert.equal(v2.bodyCid, s.v2BodyCid, `${label}: v2 bodyCid`);
    assert.equal(v2.bodySha256, v2ExpectedSha, `${label}: v2 bodySha256`);
    assert.equal(
      Buffer.compare(Buffer.from(v2.bodyBytes), Buffer.from(s.articleV2.bytes)),
      0,
      `${label}: v2 recovered byte-for-byte`,
    );

    // Ben's reply (published AFTER Alice's edit to v2) still pins to v1 and matches quote in v1's full body.
    assert.equal(reply.status, 'confirmed', `${label}: reply confirmed`);
    assert.equal(reply.parentContext.fingerprint, s.v1Fp, `${label}: reply pinned to v1`);
    assert.equal(reply.parentContext.version, 1, `${label}: parent version 1`);
    assert.equal(reply.parentContext.versionCount, 2, `${label}: parent versionCount 2`);
    assert.equal(reply.parentContext.isHead, false, `${label}: parent is older version`);
    assert.equal(reply.parentContext.bodyCid, s.v1BodyCid, `${label}: parent bodyCid is v1`);
    assert.equal(reply.parentContext.body, s.articleV1.markdown, `${label}: parent full body`);
    assert.ok(reply.selectorMatch, `${label}: selectorMatch computed`);
    assert.equal(reply.selectorMatch.source, 'body', `${label}: matched against body blob, not preview`);
    assert.equal(reply.selectorMatch.matched, true, `${label}: quote matched`);
    assert.equal(reply.selectorMatch.unique, true, `${label}: quote match is unique`);
    assert.equal(reply.selectorMatch.start, expectedOffset, `${label}: exact start offset in full body`);
    assert.equal(
      reply.selectorMatch.end,
      expectedOffset + s.articleV1.quotedPassage.length,
      `${label}: exact end offset`,
    );
  }
});

test('missing body blob is reported unavailable in both readers, never replaced by preview or v2', () => {
  const s = buildLongFormScenario();
  const blobsWithoutV1 = { ...s.blobs };
  delete blobsWithoutV1[`${s.aliceDid}:${s.v1BodyCid}`];

  for (const [label, view] of runBothReaders({ ...s, blobs: blobsWithoutV1 })) {
    const [v1, v2, reply] = view.entries;

    assert.equal(v1.status, 'unavailable', `${label}: v1 unavailable`);
    assert.equal(v1.reason, 'body_blob_unavailable', `${label}: v1 reason`);
    assert.equal(v1.body, null, `${label}: v1 body null`);
    assert.equal(v1.bodyBytes, null, `${label}: v1 bodyBytes null`);
    assert.equal(v1.content, null, `${label}: v1 content null`);
    assert.equal(v1.text, null, `${label}: preview never shown as text`);
    assert.equal(v1.preview, null, `${label}: preview null when unavailable`);
    assert.equal(v1.record, null, `${label}: record null when unavailable`);

    // Version 2 remains confirmed and unaffected.
    assert.equal(v2.status, 'confirmed', `${label}: v2 remains confirmed`);
    assert.equal(
      Buffer.compare(Buffer.from(v2.bodyBytes), Buffer.from(s.articleV2.bytes)),
      0,
      `${label}: v2 bytes intact`,
    );

    // Reply to unavailable v1 becomes unconfirmed (parent_unavailable) without exposing preview or v2.
    assert.equal(reply.status, 'unconfirmed', `${label}: reply unconfirmed`);
    assert.equal(reply.reason, 'parent_unavailable', `${label}: reply parent_unavailable`);
    assert.equal(reply.selectorMatch, null, `${label}: no quote match on unavailable parent`);
    assert.equal(reply.parentContext.status, 'unavailable', `${label}: parentContext unavailable`);
    assert.equal(reply.parentContext.reason, 'body_blob_unavailable');
    assert.equal(reply.parentContext.text, null);
    assert.equal(reply.parentContext.body, null);
    assert.equal(reply.parentContext.content, null);
    assert.equal(reply.parentContext.preview, null);
  }
});

test('altered body blob (flipped bit or changed length) is reported unavailable in both readers, never replaced by preview or v2', () => {
  const s = buildLongFormScenario();

  // Case A: Same byte length, 1 bit flipped.
  const flipped = Uint8Array.from(s.articleV1.bytes);
  flipped[50_000] ^= 0x01;
  const blobsFlipped = { ...s.blobs, [`${s.aliceDid}:${s.v1BodyCid}`]: flipped };

  // Case B: Different byte length (1 byte appended).
  const extended = new Uint8Array(s.articleV1.bytes.byteLength + 1);
  extended.set(s.articleV1.bytes, 0);
  extended[extended.length - 1] = 0x20;
  const blobsExtended = { ...s.blobs, [`${s.aliceDid}:${s.v1BodyCid}`]: extended };

  for (const [caseName, blobs] of [
    ['bit-flipped', blobsFlipped],
    ['length-extended', blobsExtended],
  ]) {
    for (const [label, view] of runBothReaders({ ...s, blobs })) {
      const [v1, v2, reply] = view.entries;
      assert.equal(v1.status, 'unavailable', `${label} (${caseName}): v1 unavailable`);
      assert.equal(v1.reason, 'body_blob_altered', `${label} (${caseName}): body_blob_altered`);
      assert.equal(v1.body, null);
      assert.equal(v1.bodyBytes, null);
      assert.equal(v1.content, null);
      assert.equal(v1.text, null);
      assert.equal(v1.preview, null);
      assert.equal(v2.status, 'confirmed', `${label} (${caseName}): v2 stays confirmed`);
      assert.equal(reply.status, 'unconfirmed', `${label} (${caseName}): reply unconfirmed`);
      assert.equal(reply.reason, 'parent_unavailable');
      assert.equal(reply.parentContext.status, 'unavailable');
      assert.equal(reply.parentContext.reason, 'body_blob_altered');
      assert.equal(reply.parentContext.body, null);
      assert.equal(reply.parentContext.text, null);
    }
  }
});

test('oversized body blob (declared over 2 MiB or served over 2 MiB) is reported unavailable in both readers, never replaced by preview or another version', () => {
  const s = buildLongFormScenario();
  const oversizedBytes = new Uint8Array(MAX_BODY_BYTES + 1);
  oversizedBytes.fill(0x61); // 'a'

  // Case A: Record itself declares a 2 MiB + 1 byte blob (with matching CID and anchor).
  const oversizedBlobCid = cidForBlob(oversizedBytes);
  const oversizedUri = `at://${s.aliceDid}/online.opensocial.post/3lf5d7z6y7x2d`;
  const oversizedValue = {
    $type: 'online.opensocial.post',
    text: 'Preview that must never be substituted for an oversized body.',
    title: 'Oversized Article',
    body: {
      $type: 'blob',
      ref: { $link: oversizedBlobCid },
      mimeType: 'text/markdown',
      size: oversizedBytes.byteLength,
    },
    createdAt: '2026-12-20T15:00:00Z',
  };
  const oversizedFp = fingerprintHex(oversizedValue);
  const oversizedCid = cidForRecord(oversizedValue);

  const recordsA = { ...s.records, [oversizedUri]: { cid: oversizedCid, value: oversizedValue } };
  const blobsA = { ...s.blobs, [`${s.aliceDid}:${oversizedBlobCid}`]: oversizedBytes };
  const anchorLogA = [
    ...s.anchorLog,
    {
      author: s.aliceAccount,
      signer: s.aliceAccount,
      at_uri: oversizedUri,
      fingerprint: oversizedFp,
      previous_fingerprint: '',
      post_id: oversizedFp,
      version: 1,
      parent_author: '',
      parent_post_id: '',
      parent_fingerprint: '',
      at_did: s.aliceDid,
      block_height: 200004,
      block_time: 1797778800000,
      author_sequence: 3,
    },
  ];

  for (const [label, view] of runBothReaders({
    accounts: s.accounts,
    anchorLog: anchorLogA,
    records: recordsA,
    blobs: blobsA,
  })) {
    const oversizedEntry = view.entries[3];
    assert.equal(oversizedEntry.status, 'unavailable', `${label} (declared): unavailable`);
    assert.equal(oversizedEntry.reason, 'body_blob_oversized', `${label} (declared): reason`);
    assert.equal(oversizedEntry.body, null);
    assert.equal(oversizedEntry.bodyBytes, null);
    assert.equal(oversizedEntry.content, null);
    assert.equal(oversizedEntry.text, null);
    assert.equal(oversizedEntry.preview, null);
  }

  // Case B: Record declares a valid size (~130 KB), but PDS serves > 2 MiB bytes for that CID.
  const blobsB = { ...s.blobs, [`${s.aliceDid}:${s.v1BodyCid}`]: oversizedBytes };
  for (const [label, view] of runBothReaders({ ...s, blobs: blobsB })) {
    const [v1, v2, reply] = view.entries;
    assert.equal(v1.status, 'unavailable', `${label} (served): unavailable`);
    assert.equal(v1.reason, 'body_blob_oversized', `${label} (served): reason`);
    assert.equal(v1.body, null);
    assert.equal(v1.bodyBytes, null);
    assert.equal(v1.content, null);
    assert.equal(v1.text, null);
    assert.equal(v1.preview, null);
    assert.equal(v2.status, 'confirmed', `${label} (served): v2 unaffected`);
    assert.equal(reply.status, 'unconfirmed', `${label} (served): reply unconfirmed`);
    assert.equal(reply.reason, 'parent_unavailable');
    assert.equal(reply.parentContext.reason, 'body_blob_oversized');
  }
});

test('missing, altered, or served-oversized figure blobs degrade on demand without exposing unverified bytes; invalid declared figure metadata is rejected', () => {
  assert.equal(validateFigurePath('figures/coupled-flow.png'), true);
  assert.equal(validateFigurePath('fig-1.webp'), true);
  assert.equal(validateFigurePath('../escape.png'), false);
  assert.equal(validateFigurePath('/absolute.png'), false);
  assert.equal(validateFigurePath('https://example.test/fig.png'), false);
  assert.equal(validateFigurePath('figures//double.png'), false);

  const s = buildLongFormScenario();

  // Missing figure blob (valid declared metadata -> figure-only degradation on demand).
  const blobsMissingFig = { ...s.blobs };
  delete blobsMissingFig[`${s.aliceDid}:${s.figureCid}`];
  for (const [label, view] of runBothReaders({ ...s, blobs: blobsMissingFig })) {
    const v1 = view.entries[0];
    assert.equal(v1.status, 'confirmed', `${label}: verified article text stays readable`);
    assert.equal(v1.figures[0].status, 'deferred');
    const loaded = v1.figures[0].load();
    assert.equal(loaded.status, 'unavailable');
    assert.equal(loaded.reason, 'figure_blob_unavailable');
    assert.equal(loaded.bytes, null);
  }

  // Altered figure blob (valid declared metadata -> figure-only degradation on demand).
  const badFig = Uint8Array.from(SYNTHETIC_PNG);
  badFig[10] ^= 0xff;
  const blobsAlteredFig = { ...s.blobs, [`${s.aliceDid}:${s.figureCid}`]: badFig };
  for (const [label, view] of runBothReaders({ ...s, blobs: blobsAlteredFig })) {
    const v1 = view.entries[0];
    assert.equal(v1.status, 'confirmed');
    const loaded = v1.figures[0].load();
    assert.equal(loaded.status, 'unavailable');
    assert.equal(loaded.reason, 'figure_blob_altered');
    assert.equal(loaded.bytes, null);
  }

  // Served oversized figure blob (valid declared metadata, PDS serves > MAX_FIGURE_BYTES -> figure-only degradation).
  const servedHugeFig = new Uint8Array(MAX_FIGURE_BYTES + 1);
  const blobsServedHugeFig = { ...s.blobs, [`${s.aliceDid}:${s.figureCid}`]: servedHugeFig };
  for (const [label, view] of runBothReaders({ ...s, blobs: blobsServedHugeFig })) {
    const v1 = view.entries[0];
    assert.equal(v1.status, 'confirmed', `${label}: valid record stays confirmed`);
    const loaded = v1.figures[0].load();
    assert.equal(loaded.status, 'unavailable');
    assert.equal(loaded.reason, 'figure_blob_oversized');
    assert.equal(loaded.bytes, null);
  }

  // Declared oversized figure blob (> MAX_FIGURE_BYTES) violates Lexicon maxSize and rejects the record.
  const hugeFigRef = {
    path: 'figures/huge.png',
    blob: {
      $type: 'blob',
      ref: { $link: s.figureCid },
      mimeType: 'image/png',
      size: MAX_FIGURE_BYTES + 1,
    },
  };
  const hugeFigUri = `at://${s.aliceDid}/online.opensocial.post/3lf5e2a2b3c2e`;
  const hugeFigVal = {
    $type: 'online.opensocial.post',
    text: 'Article with oversized figure.',
    body: makeBlobRef(s.articleV1.bytes, 'text/markdown'),
    figures: [hugeFigRef],
    createdAt: '2026-12-20T16:00:00Z',
  };
  const hugeFigFp = fingerprintHex(hugeFigVal);
  const hugeFigCid = cidForRecord(hugeFigVal);
  const hugeAnchor = [
    {
      author: s.aliceAccount,
      signer: s.aliceAccount,
      at_uri: hugeFigUri,
      fingerprint: hugeFigFp,
      previous_fingerprint: '',
      post_id: hugeFigFp,
      version: 1,
      parent_author: '',
      parent_post_id: '',
      parent_fingerprint: '',
      at_did: s.aliceDid,
      block_height: 200005,
      block_time: 1797782400000,
      author_sequence: 1,
    },
  ];
  for (const [label, view] of runBothReaders({
    accounts: s.accounts,
    anchorLog: hugeAnchor,
    records: { ...s.records, [hugeFigUri]: { cid: hugeFigCid, value: hugeFigVal } },
    blobs: s.blobs,
  })) {
    assert.equal(
      view.entries[0].status,
      'unconfirmed',
      `${label}: declared oversized figure violates Lexicon maxSize`,
    );
    assert.equal(view.entries[0].reason, 'invalid_post_fields');
  }

  // Invalid path traversal rejected.
  const badPathUri = `at://${s.aliceDid}/online.opensocial.post/3lf5f2a2b3c2f`;
  const badPathVal = {
    $type: 'online.opensocial.post',
    text: 'Article with bad figure path.',
    body: makeBlobRef(s.articleV1.bytes, 'text/markdown'),
    figures: [{ path: '../secret.png', blob: makeBlobRef(SYNTHETIC_PNG, 'image/png') }],
    createdAt: '2026-12-20T16:05:00Z',
  };
  const badPathFp = fingerprintHex(badPathVal);
  const badPathCid = cidForRecord(badPathVal);
  for (const [label, view] of runBothReaders({
    accounts: s.accounts,
    anchorLog: [
      {
        author: s.aliceAccount,
        signer: s.aliceAccount,
        at_uri: badPathUri,
        fingerprint: badPathFp,
        previous_fingerprint: '',
        post_id: badPathFp,
        version: 1,
        parent_author: '',
        parent_post_id: '',
        parent_fingerprint: '',
        at_did: s.aliceDid,
        block_height: 200006,
        block_time: 1797786000000,
        author_sequence: 1,
      },
    ],
    records: { ...s.records, [badPathUri]: { cid: badPathCid, value: badPathVal } },
    blobs: s.blobs,
  })) {
    assert.equal(view.entries[0].status, 'unconfirmed', `${label}: traversal path rejected`);
    assert.equal(view.entries[0].reason, 'invalid_post_fields');
  }

  // figures without body is rejected.
  const noBodyFigUri = `at://${s.aliceDid}/online.opensocial.post/3lf5g2a2b3c2g`;
  const noBodyFigVal = {
    $type: 'online.opensocial.post',
    text: 'Short post trying to attach figures without body.',
    figures: [{ path: 'figures/coupled-flow.png', blob: makeBlobRef(SYNTHETIC_PNG, 'image/png') }],
    createdAt: '2026-12-20T16:10:00Z',
  };
  const noBodyFigFp = fingerprintHex(noBodyFigVal);
  const noBodyFigCid = cidForRecord(noBodyFigVal);
  for (const [label, view] of runBothReaders({
    accounts: s.accounts,
    anchorLog: [
      {
        author: s.aliceAccount,
        signer: s.aliceAccount,
        at_uri: noBodyFigUri,
        fingerprint: noBodyFigFp,
        previous_fingerprint: '',
        post_id: noBodyFigFp,
        version: 1,
        parent_author: '',
        parent_post_id: '',
        parent_fingerprint: '',
        at_did: s.aliceDid,
        block_height: 200007,
        block_time: 1797789600000,
        author_sequence: 1,
      },
    ],
    records: { ...s.records, [noBodyFigUri]: { cid: noBodyFigCid, value: noBodyFigVal } },
    blobs: s.blobs,
  })) {
    assert.equal(view.entries[0].status, 'unconfirmed', `${label}: figures without body rejected`);
    assert.equal(view.entries[0].reason, 'invalid_post_fields');
  }
});

test('existing short-post fixtures remain unchanged and agree across both independent readers', () => {
  const fixture = loadFixture();
  const [readerA, readerB] = runBothReaders({
    accounts: fixture.accounts,
    anchorLog: fixture.anchorLog,
    records: fixture.records,
    blobs: null,
  });

  assert.equal(readerA[1].entries.length, 3);
  assert.equal(readerB[1].entries.length, 3);
  for (let i = 0; i < 3; i += 1) {
    const a = readerA[1].entries[i];
    const b = readerB[1].entries[i];
    assert.equal(a.status, 'confirmed');
    assert.equal(b.status, 'confirmed');
    assert.equal(a.isLongForm, false);
    assert.equal(b.isLongForm, false);
    assert.equal(a.fingerprint, b.fingerprint);
    assert.equal(a.cid, b.cid);
    assert.equal(a.text, b.text);
    assert.equal(a.content, b.content);
  }

  // Also verify matchTextQuoteSelector disambiguates repeated text with prefix/suffix.
  const q = matchTextQuoteSelector('alpha beta alpha gamma', {
    exact: 'alpha',
    prefix: 'beta ',
    suffix: ' gamma',
  });
  assert.equal(q.matched, true);
  assert.equal(q.unique, true);
  assert.equal(q.start, 11);
  assert.equal(q.end, 16);
});

test('regression (finding 1): reply targeting v1 with a quote from v2 is rejected with selector_mismatch', () => {
  const s = buildLongFormScenario();
  const wrongQuoteUri = `at://${s.benDid}/online.opensocial.post/3lf5h2a2b3c2d`;
  const wrongQuoteVal = {
    $type: 'online.opensocial.post',
    text: 'Quoting v2 text while targeting v1 must not be confirmed.',
    langs: ['en'],
    createdAt: '2026-12-20T14:30:00Z',
    reply: {
      uri: s.v1Uri,
      cid: s.v1Cid,
      postId: s.v1Fp,
      author: s.aliceAccount,
      selector: {
        exact: s.articleV2.quotedPassage,
      },
    },
  };
  const wrongQuoteFp = fingerprintHex(wrongQuoteVal);
  const wrongQuoteCid = cidForRecord(wrongQuoteVal);
  const anchorLog = [
    ...s.anchorLog.slice(0, 2),
    {
      author: s.benAccount,
      signer: s.benAccount,
      at_uri: wrongQuoteUri,
      fingerprint: wrongQuoteFp,
      previous_fingerprint: '',
      post_id: wrongQuoteFp,
      version: 1,
      parent_author: s.aliceAccount,
      parent_post_id: s.v1Fp,
      parent_fingerprint: s.v1Fp,
      at_did: s.benDid,
      block_height: 200004,
      block_time: 1797776000000,
      author_sequence: 1,
    },
  ];
  const records = {
    ...s.records,
    [wrongQuoteUri]: { cid: wrongQuoteCid, value: wrongQuoteVal },
  };

  for (const [label, view] of runBothReaders({
    accounts: s.accounts,
    anchorLog,
    records,
    blobs: s.blobs,
  })) {
    const reply = view.entries[2];
    assert.equal(reply.status, 'unconfirmed', `${label}: mismatched quote must not confirm`);
    assert.equal(reply.reason, 'selector_mismatch', `${label}: reason selector_mismatch`);
    assert.ok(reply.selectorMatch, `${label}: selectorMatch present`);
    assert.equal(reply.selectorMatch.matched, false, `${label}: selectorMatch.matched is false`);
  }
});

test('regression (finding 2): invalid AT Protocol TID record keys are rejected by both readers', () => {
  const s = buildLongFormScenario();
  const invalidTids = [
    '3lf5a1b2c3d2a', // contains prohibited digit '1'
    '3lf5b9y8x7w2b', // contains prohibited digits '8' and '9'
    'zlf5a2b2c3d2a', // leading character outside [234567abcdefghij]
    '3lf5a2b2c3d2', // 12 chars instead of 13
  ];

  for (const badTid of invalidTids) {
    const uri = `at://${s.aliceDid}/online.opensocial.post/${badTid}`;
    const val = {
      $type: 'online.opensocial.post',
      text: `Post with invalid TID ${badTid}`,
      createdAt: '2026-12-20T16:20:00Z',
    };
    const fp = fingerprintHex(val);
    const cid = cidForRecord(val);
    const anchorLog = [
      {
        author: s.aliceAccount,
        signer: s.aliceAccount,
        at_uri: uri,
        fingerprint: fp,
        previous_fingerprint: '',
        post_id: fp,
        version: 1,
        parent_author: '',
        parent_post_id: '',
        parent_fingerprint: '',
        at_did: s.aliceDid,
        block_height: 200010,
        block_time: 1797790000000,
        author_sequence: 1,
      },
    ];
    for (const [label, view] of runBothReaders({
      accounts: s.accounts,
      anchorLog,
      records: { ...s.records, [uri]: { cid, value: val } },
      blobs: s.blobs,
    })) {
      assert.equal(
        view.entries[0].status,
        'unconfirmed',
        `${label}: invalid TID "${badTid}" must be rejected`,
      );
      assert.equal(
        view.entries[0].reason,
        'invalid_record_key',
        `${label}: invalid TID "${badTid}" reason`,
      );
    }
  }
});

test('regression (finding 4): valid UTF-8 Markdown with leading BOM round-trips byte-for-byte without shifting quote offsets', () => {
  const s = buildLongFormScenario();
  const bom = Uint8Array.from([0xef, 0xbb, 0xbf]);
  const bomBytes = new Uint8Array(bom.byteLength + s.articleV1.bytes.byteLength);
  bomBytes.set(bom, 0);
  bomBytes.set(s.articleV1.bytes, bom.byteLength);
  const expectedMarkdown = `\uFEFF${s.articleV1.markdown}`;
  const expectedOffset = expectedMarkdown.indexOf(s.articleV1.quotedPassage);

  const bomBodyCid = cidForBlob(bomBytes);
  const bomUri = `at://${s.aliceDid}/online.opensocial.post/3lf5j2a2b3c2d`;
  const bomVal = {
    $type: 'online.opensocial.post',
    text: 'Preview for BOM-prefixed Markdown article.',
    body: makeBlobRef(bomBytes, 'text/markdown'),
    createdAt: '2026-12-20T16:30:00Z',
  };
  const bomFp = fingerprintHex(bomVal);
  const bomCid = cidForRecord(bomVal);

  const replyUri = `at://${s.benDid}/online.opensocial.post/3lf5k2a2b3c2d`;
  const replyVal = {
    $type: 'online.opensocial.post',
    text: 'Quoting passage inside BOM-prefixed article.',
    createdAt: '2026-12-20T16:31:00Z',
    reply: {
      uri: bomUri,
      cid: bomCid,
      postId: bomFp,
      author: s.aliceAccount,
      selector: {
        exact: s.articleV1.quotedPassage,
        prefix: 'explicitly: \n',
        suffix: '\n Subsequent edits',
      },
    },
  };
  const replyFp = fingerprintHex(replyVal);
  const replyCid = cidForRecord(replyVal);

  const records = {
    ...s.records,
    [bomUri]: { cid: bomCid, value: bomVal },
    [replyUri]: { cid: replyCid, value: replyVal },
  };
  const blobs = {
    ...s.blobs,
    [`${s.aliceDid}:${bomBodyCid}`]: bomBytes,
  };
  const anchorLog = [
    {
      author: s.aliceAccount,
      signer: s.aliceAccount,
      at_uri: bomUri,
      fingerprint: bomFp,
      previous_fingerprint: '',
      post_id: bomFp,
      version: 1,
      parent_author: '',
      parent_post_id: '',
      parent_fingerprint: '',
      at_did: s.aliceDid,
      block_height: 200011,
      block_time: 1797791000000,
      author_sequence: 1,
    },
    {
      author: s.benAccount,
      signer: s.benAccount,
      at_uri: replyUri,
      fingerprint: replyFp,
      previous_fingerprint: '',
      post_id: replyFp,
      version: 1,
      parent_author: s.aliceAccount,
      parent_post_id: bomFp,
      parent_fingerprint: bomFp,
      at_did: s.benDid,
      block_height: 200012,
      block_time: 1797791100000,
      author_sequence: 1,
    },
  ];

  for (const [label, view] of runBothReaders({
    accounts: s.accounts,
    anchorLog,
    records,
    blobs,
  })) {
    const [post, reply] = view.entries;
    assert.equal(post.status, 'confirmed', `${label}: BOM article confirmed`);
    assert.equal(post.content.startsWith('\uFEFF'), true, `${label}: leading BOM preserved`);
    assert.equal(
      Buffer.byteLength(post.content, 'utf8'),
      bomBytes.byteLength,
      `${label}: re-encoded UTF-8 byte length matches original exactly`,
    );
    assert.equal(
      Buffer.compare(Buffer.from(post.content, 'utf8'), Buffer.from(bomBytes)),
      0,
      `${label}: content re-encodes byte-for-byte`,
    );
    assert.equal(reply.status, 'confirmed', `${label}: reply to BOM article confirmed`);
    assert.equal(reply.selectorMatch.start, expectedOffset, `${label}: quote offset unshifted`);
    assert.equal(
      post.content.slice(reply.selectorMatch.start, reply.selectorMatch.end),
      s.articleV1.quotedPassage,
      `${label}: quote slice matches exact passage`,
    );
  }
});

test('regression (finding 5): records violating Lexicon metadata limits (figure alt, declared oversized figure, SVG MIME, selector limits) are rejected', () => {
  const s = buildLongFormScenario();
  const baseBody = Buffer.from(`${'a'.repeat(1500)} tail`, 'utf8');
  const baseBodyBytes = new Uint8Array(baseBody.buffer, baseBody.byteOffset, baseBody.byteLength);
  const baseBodyCid = cidForBlob(baseBodyBytes);
  const blobs = {
    ...s.blobs,
    [`${s.aliceDid}:${baseBodyCid}`]: baseBodyBytes,
  };

  function makeAnchoredPost(tid, value, blockHeight) {
    const uri = `at://${s.aliceDid}/online.opensocial.post/${tid}`;
    const fp = fingerprintHex(value);
    const cid = cidForRecord(value);
    return {
      uri,
      fp,
      cid,
      record: { cid, value },
      entry: {
        author: s.aliceAccount,
        signer: s.aliceAccount,
        at_uri: uri,
        fingerprint: fp,
        previous_fingerprint: '',
        post_id: fp,
        version: 1,
        parent_author: '',
        parent_post_id: '',
        parent_fingerprint: '',
        at_did: s.aliceDid,
        block_height: blockHeight,
        block_time: 1797792000000 + blockHeight,
        author_sequence: 1,
      },
    };
  }

  // 5a. Figure alt with 301 graphemes (> 300 maxGraphemes) must be rejected.
  const overAlt = makeAnchoredPost(
    '3lf5m2a2b3c2d',
    {
      $type: 'online.opensocial.post',
      text: 'Article with 301-grapheme figure alt.',
      body: makeBlobRef(baseBodyBytes, 'text/markdown'),
      figures: [
        {
          path: 'figures/coupled-flow.png',
          blob: makeBlobRef(SYNTHETIC_PNG, 'image/png'),
          alt: 'x'.repeat(301),
        },
      ],
      createdAt: '2026-12-20T16:40:00Z',
    },
    200020,
  );

  // 5b. Declared oversized figure (> 5,000,000 bytes) must be rejected as invalid record metadata.
  const overSize = makeAnchoredPost(
    '3lf5n2a2b3c2d',
    {
      $type: 'online.opensocial.post',
      text: 'Article declaring oversized figure.',
      body: makeBlobRef(baseBodyBytes, 'text/markdown'),
      figures: [
        {
          path: 'figures/huge.png',
          blob: {
            $type: 'blob',
            ref: { $link: s.figureCid },
            mimeType: 'image/png',
            size: MAX_FIGURE_BYTES + 1,
          },
        },
      ],
      createdAt: '2026-12-20T16:41:00Z',
    },
    200021,
  );

  // 5c. Disallowed SVG figure MIME type must be rejected.
  const svgBytes = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'utf8');
  const svgU8 = new Uint8Array(svgBytes.buffer, svgBytes.byteOffset, svgBytes.byteLength);
  const svgCid = cidForBlob(svgU8);
  blobs[`${s.aliceDid}:${svgCid}`] = svgU8;
  const svgFig = makeAnchoredPost(
    '3lf5p2a2b3c2d',
    {
      $type: 'online.opensocial.post',
      text: 'Article with disallowed SVG figure.',
      body: makeBlobRef(baseBodyBytes, 'text/markdown'),
      figures: [
        {
          path: 'figures/diagram.svg',
          blob: makeBlobRef(svgU8, 'image/svg+xml'),
        },
      ],
      createdAt: '2026-12-20T16:42:00Z',
    },
    200022,
  );

  // Values that fit the length limits but not the Lexicon string formats must be rejected.
  const badFormats = [
    ['createdAt', 'yesterday'],
    ['createdAt', '2026-02-30T16:40:00Z'],
    ['publishedAt', '2026-12-20'],
    ['langs', ['en_US']],
    ['canonicalUrl', 'two words'],
  ].map(([field, value], i) => [
    `${field} ${JSON.stringify(value)}`,
    makeAnchoredPost(
      `3lf5r2a2b3c2${'defgh'[i]}`,
      {
        $type: 'online.opensocial.post',
        text: 'Post with a badly formatted field.',
        createdAt: '2026-12-20T16:44:00Z',
        [field]: value,
      },
      200024,
    ),
  ]);

  for (const [caseName, item] of [
    ['figure alt > 300 graphemes', overAlt],
    ['declared figure size > maxSize', overSize],
    ['disallowed image/svg+xml figure', svgFig],
    ...badFormats,
  ]) {
    for (const [label, view] of runBothReaders({
      accounts: s.accounts,
      anchorLog: [item.entry],
      records: { ...s.records, [item.uri]: item.record },
      blobs,
    })) {
      assert.equal(view.entries[0].status, 'unconfirmed', `${label} (${caseName}): rejected`);
      assert.equal(
        view.entries[0].reason,
        'invalid_post_fields',
        `${label} (${caseName}): invalid_post_fields`,
      );
    }
  }

  // 5d. Selector length/grapheme limits (> 1000 graphemes exact, > 100 graphemes prefix/suffix).
  const parent = makeAnchoredPost(
    '3lf5q2a2b3c2d',
    {
      $type: 'online.opensocial.post',
      text: 'Valid parent with repeated text.',
      body: makeBlobRef(baseBodyBytes, 'text/markdown'),
      createdAt: '2026-12-20T16:43:00Z',
    },
    200023,
  );
  const badSelectors = [
    ['exact > 1000 graphemes', '3lf5r2a2b3c2d', { exact: 'a'.repeat(1001) }],
    ['prefix > 100 graphemes', '3lf5s2a2b3c2d', { exact: 'a', prefix: 'a'.repeat(101) }],
    ['suffix > 100 graphemes', '3lf5t2a2b3c2d', { exact: 'a', suffix: 'a'.repeat(101) }],
  ];
  for (const [caseName, tid, selector] of badSelectors) {
    const replyUri = `at://${s.benDid}/online.opensocial.post/${tid}`;
    const replyVal = {
      $type: 'online.opensocial.post',
      text: `Reply with invalid selector (${caseName})`,
      createdAt: '2026-12-20T16:44:00Z',
      reply: {
        uri: parent.uri,
        cid: parent.cid,
        postId: parent.fp,
        author: s.aliceAccount,
        selector,
      },
    };
    const replyFp = fingerprintHex(replyVal);
    const replyCid = cidForRecord(replyVal);
    const anchorLog = [
      parent.entry,
      {
        author: s.benAccount,
        signer: s.benAccount,
        at_uri: replyUri,
        fingerprint: replyFp,
        previous_fingerprint: '',
        post_id: replyFp,
        version: 1,
        parent_author: s.aliceAccount,
        parent_post_id: parent.fp,
        parent_fingerprint: parent.fp,
        at_did: s.benDid,
        block_height: 200024,
        block_time: 1797792100000,
        author_sequence: 1,
      },
    ];
    for (const [label, view] of runBothReaders({
      accounts: s.accounts,
      anchorLog,
      records: {
        ...s.records,
        [parent.uri]: parent.record,
        [replyUri]: { cid: replyCid, value: replyVal },
      },
      blobs,
    })) {
      assert.equal(view.entries[1].status, 'unconfirmed', `${label} (${caseName}): rejected`);
      assert.equal(
        view.entries[1].reason,
        'invalid_reply_selector',
        `${label} (${caseName}): invalid_reply_selector`,
      );
    }
  }
});

test('finding 7: figures are fetched strictly on demand and retained quote matches are bounded in both readers', () => {
  assert.equal(isValidTid('3lf5a2b2c3d2a'), true);
  assert.equal(isValidTid('3lf5a1b2c3d2a'), false);

  const s = buildLongFormScenario();

  // Prove neither reader fetches figure blobs during initial verification; only on fig.load().
  for (const [label, runReader] of [
    ['Reader A (lib/verify.mjs)', verifyAnchorLog],
    ['Reader B (lib/independent-reader.mjs)', readAnchorLogIndependently],
  ]) {
    const requestedCids = [];
    const trackingBlobs = (did, cid) => {
      requestedCids.push(cid);
      return s.blobs[`${did}:${cid}`] ?? null;
    };
    const view = runReader({
      accounts: s.accounts,
      anchorLog: s.anchorLog,
      records: s.records,
      blobs: trackingBlobs,
    });
    assert.equal(view.entries[0].status, 'confirmed', `${label}: v1 confirmed`);
    assert.equal(
      requestedCids.includes(s.figureCid),
      false,
      `${label}: figure blob must not be fetched eagerly during verification`,
    );
    const loaded = view.entries[0].figures[0].load();
    assert.equal(loaded.status, 'confirmed', `${label}: figure loads on demand`);
    assert.equal(
      requestedCids.filter((c) => c === s.figureCid).length,
      1,
      `${label}: figure blob fetched once on load()`,
    );
  }

  // Prove retained quote matches are bounded to MAX_SELECTOR_MATCHES with truncated=true.
  const repeated = 'a'.repeat(5000);
  const directMatch = matchTextQuoteSelector(repeated, { exact: 'a' });
  assert.equal(directMatch.matched, true);
  assert.equal(directMatch.unique, false);
  assert.equal(directMatch.truncated, true);
  assert.equal(directMatch.count, MAX_SELECTOR_MATCHES);
  assert.equal(directMatch.matches.length, MAX_SELECTOR_MATCHES);

  const repBytes = Buffer.from(repeated, 'utf8');
  const repU8 = new Uint8Array(repBytes.buffer, repBytes.byteOffset, repBytes.byteLength);
  const repBodyCid = cidForBlob(repU8);
  const repUri = `at://${s.aliceDid}/online.opensocial.post/3lf5u2a2b3c2d`;
  const repVal = {
    $type: 'online.opensocial.post',
    text: 'Repeated body.',
    body: makeBlobRef(repU8, 'text/markdown'),
    createdAt: '2026-12-20T16:50:00Z',
  };
  const repFp = fingerprintHex(repVal);
  const repCid = cidForRecord(repVal);
  const replyUri = `at://${s.benDid}/online.opensocial.post/3lf5v2a2b3c2d`;
  const replyVal = {
    $type: 'online.opensocial.post',
    text: 'Reply with highly repeated selector.',
    createdAt: '2026-12-20T16:51:00Z',
    reply: {
      uri: repUri,
      cid: repCid,
      postId: repFp,
      author: s.aliceAccount,
      selector: { exact: 'a' },
    },
  };
  const replyFp = fingerprintHex(replyVal);
  const replyCid = cidForRecord(replyVal);

  for (const [label, view] of runBothReaders({
    accounts: s.accounts,
    anchorLog: [
      {
        author: s.aliceAccount,
        signer: s.aliceAccount,
        at_uri: repUri,
        fingerprint: repFp,
        previous_fingerprint: '',
        post_id: repFp,
        version: 1,
        parent_author: '',
        parent_post_id: '',
        parent_fingerprint: '',
        at_did: s.aliceDid,
        block_height: 200030,
        block_time: 1797793000000,
        author_sequence: 1,
      },
      {
        author: s.benAccount,
        signer: s.benAccount,
        at_uri: replyUri,
        fingerprint: replyFp,
        previous_fingerprint: '',
        post_id: replyFp,
        version: 1,
        parent_author: s.aliceAccount,
        parent_post_id: repFp,
        parent_fingerprint: repFp,
        at_did: s.benDid,
        block_height: 200031,
        block_time: 1797793100000,
        author_sequence: 1,
      },
    ],
    records: {
      ...s.records,
      [repUri]: { cid: repCid, value: repVal },
      [replyUri]: { cid: replyCid, value: replyVal },
    },
    blobs: { ...s.blobs, [`${s.aliceDid}:${repBodyCid}`]: repU8 },
  })) {
    const reply = view.entries[1];
    assert.equal(reply.status, 'confirmed', `${label}: matched reply confirmed`);
    assert.equal(reply.selectorMatch.matched, true);
    assert.equal(reply.selectorMatch.unique, false);
    assert.equal(reply.selectorMatch.truncated, true, `${label}: selector matches truncated`);
    assert.equal(
      reply.selectorMatch.matches.length,
      MAX_SELECTOR_MATCHES,
      `${label}: retained matches bounded`,
    );
  }
});

test('confirmed bytes stay the verified bytes when a blob provider reuses its buffer', () => {
  const s = buildLongFormScenario();
  const blobs = Object.fromEntries(
    Object.entries(s.blobs).map(([key, bytes]) => [key, Uint8Array.from(bytes)]),
  );
  for (const [label, view] of runBothReaders({ ...s, blobs })) {
    const article = view.entries.find((entry) => entry.bodyBytes);
    const figure = article.figures[0].load();
    const figureCid = article.figures[0].cid;
    const saved = Object.entries(blobs).map(([key, bytes]) => [key, Uint8Array.from(bytes)]);
    for (const bytes of Object.values(blobs)) bytes.fill(0);
    assert.equal(cidForBlob(article.bodyBytes), article.bodyCid, `${label}: body unchanged`);
    assert.equal(cidForBlob(figure.bytes), figureCid, `${label}: figure unchanged`);
    for (const [key, bytes] of saved) blobs[key].set(bytes);
  }
});
