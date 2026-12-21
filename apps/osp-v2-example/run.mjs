import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadFixture } from './fixtures/generate.mjs';
import { verifyAnchorLog } from './lib/verify.mjs';

function formatChecks(checks) {
  return checks.map((check) => {
    const tag = check.ok ? 'PASS' : 'FAIL';
    return `    [${tag}] ${check.step}. ${check.name}: ${check.detail}`;
  });
}

function shortHex(hex) {
  return `${hex.slice(0, 12)}...${hex.slice(-8)}`;
}

/**
 * Execute the 5-step cross-app conversation story against the synthetic Koinos
 * anchor log and AT PDS records, returning both structured results and formatted
 * human-readable lines.
 */
export function runStory(fixture = loadFixture()) {
  const { accounts, anchorLog, records, expected } = fixture;
  const alice = accounts.find((a) => a.name === 'Alice');
  const ben = accounts.find((a) => a.name === 'Ben');
  const lines = [];

  lines.push('Open Social Protocol v2 — Cross-App Public Conversation Example');
  lines.push('===============================================================');
  lines.push(
    `Fixture source: ${fixture.source === 'disk' ? 'apps/osp-v2-example/fixtures/*.json' : 'canonical DAG-CBOR encoder (in-memory)'}`,
  );
  lines.push(`Alice (${alice.app}): ${alice.account} <-> ${alice.at_did}`);
  lines.push(`Ben   (${ben.app}): ${ben.account} <-> ${ben.at_did}`);
  lines.push('');

  // Step 1: Alice (App A) posts version 1.
  const stage1 = verifyAnchorLog({ accounts, anchorLog: anchorLog.slice(0, 1), records });
  const aliceV1 = stage1.entries[0];
  if (aliceV1.status !== 'confirmed') {
    throw new Error(`Step 1 failed: ${aliceV1.reason} (${aliceV1.detail})`);
  }
  lines.push('Step 1: Alice (App A) posts version 1');
  lines.push(`  Text:        "${aliceV1.text}"`);
  lines.push(`  AT URI:      ${aliceV1.atUri}`);
  lines.push(`  CID:         ${aliceV1.cid}`);
  lines.push(`  Fingerprint: ${aliceV1.fingerprint}`);
  lines.push(`  Post ID:     ${aliceV1.postId}`);
  lines.push('  Reader verification checklist:');
  lines.push(...formatChecks(aliceV1.checks));
  lines.push('');

  // Step 2: Ben (App B) replies to Alice's exact version 1.
  const stage2 = verifyAnchorLog({ accounts, anchorLog: anchorLog.slice(0, 2), records });
  const benReplyStep2 = stage2.entries[1];
  if (benReplyStep2.status !== 'confirmed') {
    throw new Error(`Step 2 failed: ${benReplyStep2.reason} (${benReplyStep2.detail})`);
  }
  lines.push('Step 2: Ben (App B) replies to Alice version 1');
  lines.push(`  Text:        "${benReplyStep2.text}"`);
  lines.push(`  AT URI:      ${benReplyStep2.atUri}`);
  lines.push(`  CID:         ${benReplyStep2.cid}`);
  lines.push(`  Fingerprint: ${benReplyStep2.fingerprint}`);
  lines.push(
    `  Reply to:    ${benReplyStep2.parentContext.atUri} (version ${benReplyStep2.parentContext.version}, fingerprint ${shortHex(benReplyStep2.parentContext.fingerprint)})`,
  );
  lines.push('  Reader verification checklist:');
  lines.push(...formatChecks(benReplyStep2.checks));
  lines.push('');

  // Step 3: Alice (App A) edits her post to version 2.
  const stage3 = verifyAnchorLog({ accounts, anchorLog, records });
  const aliceV2 = stage3.entries[2];
  if (aliceV2.status !== 'confirmed') {
    throw new Error(`Step 3 failed: ${aliceV2.reason} (${aliceV2.detail})`);
  }
  lines.push('Step 3: Alice (App A) edits her post to version 2');
  lines.push(`  Text:        "${aliceV2.text}"`);
  lines.push(`  AT URI:      ${aliceV2.atUri}`);
  lines.push(`  CID:         ${aliceV2.cid}`);
  lines.push(`  Fingerprint: ${aliceV2.fingerprint}`);
  lines.push(`  Post ID:     ${aliceV2.postId} (inherited from version 1)`);
  lines.push(`  Previous:    ${aliceV2.entry.previous_fingerprint}`);
  lines.push('  Reader verification checklist:');
  lines.push(...formatChecks(aliceV2.checks));
  lines.push('');

  // Step 4: Both App A and App B independently verify the full conversation.
  const appAView = verifyAnchorLog({ accounts, anchorLog, records });
  const appBView = verifyAnchorLog({ accounts, anchorLog, records });
  const appABenReply = appAView.entries[1];
  const appBBenReply = appBView.entries[1];
  const appAAliceHead = appAView.entries[2];
  const appBAliceHead = appBView.entries[2];

  const bothAgree =
    appABenReply.status === 'confirmed' &&
    appBBenReply.status === 'confirmed' &&
    appABenReply.parentContext.fingerprint === expected.records.aliceV1.fingerprint &&
    appBBenReply.parentContext.fingerprint === expected.records.aliceV1.fingerprint &&
    appABenReply.parentContext.version === 1 &&
    appBBenReply.parentContext.version === 1 &&
    appABenReply.parentContext.isHead === false &&
    appBBenReply.parentContext.isHead === false &&
    appAAliceHead.text === appBAliceHead.text;

  if (!bothAgree) {
    throw new Error('Step 4 failed: App A and App B did not converge on the same verified thread');
  }

  lines.push('Step 4: Both App A and App B independently verify the conversation');
  for (const [label, view] of [
    ['App A reader', appAView],
    ['App B reader', appBView],
  ]) {
    const v1 = view.entries[0];
    const reply = view.entries[1];
    const v2 = view.entries[2];
    lines.push(`  ${label}:`);
    lines.push(
      `    Alice post head (v${v2.version} of ${v2.versionCount}): "${v2.text}" [status=${v2.status}, isHead=${v2.isHead}]`,
    );
    lines.push(
      `    Alice earlier   (v${v1.version} of ${v1.versionCount}): "${v1.text}" [status=${v1.status}, isHead=${v1.isHead}]`,
    );
    lines.push(
      `    Ben reply: "${reply.text}" -> answered v${reply.parentContext.version} of ${reply.parentContext.versionCount} (isHead=${reply.parentContext.isHead}, text="${reply.parentContext.text}")`,
    );
  }
  lines.push('  [PASS] Both App A and App B agree that Ben answered version 1, not version 2.');
  lines.push('');

  // Step 5: Remove version 1's AT record from Alice's PDS while keeping the Koinos anchor.
  const recordsWithoutV1 = { ...records };
  delete recordsWithoutV1[expected.records.aliceV1.at_uri];
  const stage5 = verifyAnchorLog({ accounts, anchorLog, records: recordsWithoutV1 });
  const missingV1 = stage5.entries[0];
  const benReplyAfterDelete = stage5.entries[1];
  const aliceV2AfterDelete = stage5.entries[2];

  const benStep6AfterDelete = benReplyAfterDelete.checks.find((c) => c.step === 6);
  if (
    missingV1.status !== 'unavailable' ||
    missingV1.reason !== 'anchored_record_unavailable' ||
    missingV1.text !== null ||
    benReplyAfterDelete.status !== 'unconfirmed' ||
    benReplyAfterDelete.reason !== 'parent_unavailable' ||
    !benStep6AfterDelete ||
    benStep6AfterDelete.ok !== false ||
    !benReplyAfterDelete.parentContext ||
    benReplyAfterDelete.parentContext.status !== 'unavailable' ||
    benReplyAfterDelete.parentContext.reason !== 'anchored_record_unavailable' ||
    benReplyAfterDelete.parentContext.text !== null ||
    aliceV2AfterDelete.status !== 'confirmed'
  ) {
    throw new Error(
      'Step 5 failed: removed version 1 and its reply were not handled per records.md',
    );
  }

  lines.push('Step 5: Version 1 AT record removed from PDS (Koinos anchor remains)');
  lines.push(
    `  Alice v1 (v${missingV1.version} of ${missingV1.versionCount}): status=${missingV1.status} (${missingV1.reason}), text=${String(missingV1.text)}`,
  );
  lines.push(
    `  Alice v2 (v${aliceV2AfterDelete.version} of ${aliceV2AfterDelete.versionCount}, head): status=${aliceV2AfterDelete.status}, text="${aliceV2AfterDelete.text}"`,
  );
  lines.push(
    `  Ben reply: status=${benReplyAfterDelete.status} (${benReplyAfterDelete.reason}), text="${benReplyAfterDelete.text}"`,
  );
  lines.push(
    `    Parent context: version ${benReplyAfterDelete.parentContext.version} of ${benReplyAfterDelete.parentContext.versionCount}, status=${benReplyAfterDelete.parentContext.status} (${benReplyAfterDelete.parentContext.reason}), text=${String(benReplyAfterDelete.parentContext.text)}`,
  );
  lines.push(
    '  [PASS] Version 1 is unavailable (anchored_record_unavailable), Ben reply is unconfirmed (parent_unavailable), and version 2 text is never substituted in its place.',
  );
  lines.push('');
  lines.push('All 5 story steps verified.');

  return {
    lines,
    output: `${lines.join('\n')}\n`,
    stages: {
      stage1,
      stage2,
      stage3,
      appAView,
      appBView,
      stage5,
    },
  };
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const { output } = runStory();
  process.stdout.write(output);
}
