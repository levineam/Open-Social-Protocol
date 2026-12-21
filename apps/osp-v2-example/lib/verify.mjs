import { createHash } from 'node:crypto';
import { cidFromFingerprint, fingerprintHex, parseCid } from './dagcbor.mjs';

const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const BASE58_MAP = new Map([...BASE58_ALPHABET].map((ch, idx) => [ch, BigInt(idx)]));

export function encodeBase58(bytes) {
  let leadingZeros = 0;
  while (leadingZeros < bytes.length && bytes[leadingZeros] === 0) {
    leadingZeros += 1;
  }
  let num = 0n;
  for (let i = leadingZeros; i < bytes.length; i += 1) {
    num = (num << 8n) | BigInt(bytes[i]);
  }
  let encoded = '';
  while (num > 0n) {
    encoded = BASE58_ALPHABET[Number(num % 58n)] + encoded;
    num /= 58n;
  }
  return '1'.repeat(leadingZeros) + encoded;
}

export function decodeBase58(str) {
  if (typeof str !== 'string' || str.length === 0) {
    throw new Error('Base58 string must be non-empty');
  }
  let leadingZeros = 0;
  while (leadingZeros < str.length && str[leadingZeros] === '1') {
    leadingZeros += 1;
  }
  let num = 0n;
  for (let i = leadingZeros; i < str.length; i += 1) {
    const digit = BASE58_MAP.get(str[i]);
    if (digit === undefined) {
      throw new Error(`Invalid Base58 character "${str[i]}" at index ${i}`);
    }
    num = num * 58n + digit;
  }
  const tail = [];
  while (num > 0n) {
    tail.push(Number(num & 0xffn));
    num >>= 8n;
  }
  tail.reverse();
  const out = new Uint8Array(leadingZeros + tail.length);
  out.set(tail, leadingZeros);
  return out;
}

function doubleSha256(bytes) {
  const first = createHash('sha256').update(bytes).digest();
  return createHash('sha256').update(first).digest();
}

export function encodeBase58Check(payload) {
  const checksum = doubleSha256(payload).subarray(0, 4);
  const full = new Uint8Array(payload.length + 4);
  full.set(payload, 0);
  full.set(checksum, payload.length);
  return encodeBase58(full);
}

/**
 * Decode and validate a 25-byte Base58Check Koinos account address.
 */
export function decodeKoinosAddress(address) {
  if (typeof address !== 'string' || address.length < 25 || address.length > 40) {
    throw new Error(`Koinos address length out of bounds: "${address}"`);
  }
  const bytes = decodeBase58(address);
  if (bytes.length !== 25) {
    throw new Error(`Expected 25-byte Koinos address, got ${bytes.length} bytes`);
  }
  const expectedChecksum = doubleSha256(bytes.subarray(0, 21)).subarray(0, 4);
  for (let i = 0; i < 4; i += 1) {
    if (bytes[21 + i] !== expectedChecksum[i]) {
      throw new Error(`Invalid Base58Check checksum for Koinos address "${address}"`);
    }
  }
  return bytes;
}

/**
 * Build a read-only view of synthetic OSP v2 core contract state from an account
 * registry and an ordered JSON list of `version_anchored` entries.
 */
export function createKoinosCoreView({ accounts, anchorLog }) {
  const accountsByAddress = new Map();
  for (const acct of accounts) {
    accountsByAddress.set(acct.account, acct);
  }

  const versionsByKey = new Map();
  const postsByKey = new Map();

  for (const entry of anchorLog) {
    const versionKey = `${entry.author}:${entry.fingerprint}`;
    versionsByKey.set(versionKey, entry);

    const postKey = `${entry.author}:${entry.post_id}`;
    const current = postsByKey.get(postKey);
    if (!current) {
      postsByKey.set(postKey, {
        author: entry.author,
        post_id: entry.post_id,
        head_fingerprint: entry.fingerprint,
        version_count: 1,
      });
    } else {
      postsByKey.set(postKey, {
        author: entry.author,
        post_id: entry.post_id,
        head_fingerprint: entry.fingerprint,
        version_count: current.version_count + 1,
      });
    }
  }

  return {
    get_account(account) {
      return accountsByAddress.get(account) ?? null;
    },
    get_version(author, fingerprint) {
      return versionsByKey.get(`${author}:${fingerprint}`) ?? null;
    },
    get_post(author, postId) {
      return postsByKey.get(`${author}:${postId}`) ?? null;
    },
    list_version_anchored() {
      return [...anchorLog];
    },
  };
}

/**
 * Wrap a plain object or Map of `at_uri -> { cid, value }` as a synthetic AT PDS store.
 */
export function createRepoView(records) {
  const map = records instanceof Map ? records : new Map(Object.entries(records));
  return {
    getRecord(atUri) {
      return map.get(atUri) ?? null;
    },
  };
}

function isPlainRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Checklist step 1 (also reused for reply parent verification in step 6):
 * Confirm the two-way binding between an AT `did:plc:` repository's
 * `online.opensocial.link/self` record and OSP v2 core's `get_account(author)`.
 */
export function verifyAccountLink(did, expectedAuthor, { core, repo }) {
  if (typeof did !== 'string' || !did.startsWith('did:plc:')) {
    return {
      ok: false,
      reason: 'unsupported_did_method',
      detail: `v0 supports did:plc only, got "${did}"`,
    };
  }
  if (expectedAuthor !== undefined && expectedAuthor !== null) {
    try {
      decodeKoinosAddress(expectedAuthor);
    } catch (err) {
      return {
        ok: false,
        reason: 'invalid_koinos_address',
        detail: err.message,
      };
    }
  }

  const linkUri = `at://${did}/online.opensocial.link/self`;
  const linkRecord = repo.getRecord(linkUri);
  if (!linkRecord || !isPlainRecord(linkRecord.value)) {
    return {
      ok: false,
      reason: 'link_record_missing',
      detail: `Missing link record at ${linkUri}`,
    };
  }

  const { value, cid } = linkRecord;
  if (value.$type !== 'online.opensocial.link') {
    return {
      ok: false,
      reason: 'invalid_link_type',
      detail: `Expected $type "online.opensocial.link", got "${value.$type}"`,
    };
  }
  if (typeof value.createdAt !== 'string' || value.createdAt.length === 0) {
    return {
      ok: false,
      reason: 'invalid_link_created_at',
      detail: 'Link record is missing createdAt',
    };
  }

  try {
    decodeKoinosAddress(value.koinosAccount);
  } catch (err) {
    return {
      ok: false,
      reason: 'invalid_link_koinos_account',
      detail: err.message,
    };
  }

  let parsedCid;
  try {
    parsedCid = parseCid(cid);
  } catch (err) {
    return {
      ok: false,
      reason: 'invalid_link_cid',
      detail: err.message,
    };
  }

  let computedLinkFp;
  try {
    computedLinkFp = fingerprintHex(value);
  } catch (err) {
    return { ok: false, reason: 'link_dag_cbor_encode_failed', detail: err.message };
  }
  if (parsedCid.fingerprintHex !== computedLinkFp) {
    return {
      ok: false,
      reason: 'link_cid_mismatch',
      detail: `Link record CID digest ${parsedCid.fingerprintHex} !== computed ${computedLinkFp}`,
    };
  }

  const accountRecord = core.get_account(value.koinosAccount);
  if (!accountRecord) {
    return {
      ok: false,
      reason: 'account_not_registered',
      detail: `Koinos account ${value.koinosAccount} is not registered in OSP v2 core`,
    };
  }
  if (accountRecord.at_did !== did) {
    return {
      ok: false,
      reason: 'two_way_link_mismatch',
      detail: `Core maps ${value.koinosAccount} to ${accountRecord.at_did}, not ${did}`,
    };
  }
  if (expectedAuthor && value.koinosAccount !== expectedAuthor) {
    return {
      ok: false,
      reason: 'author_link_mismatch',
      detail: `Link record names ${value.koinosAccount}, expected ${expectedAuthor}`,
    };
  }

  return {
    ok: true,
    linkUri,
    linkCid: parsedCid.cid,
    koinosAccount: value.koinosAccount,
    accountRecord,
  };
}

function failResult(entry, reason, detail, checks) {
  return {
    status: 'unconfirmed',
    reason,
    detail,
    entry,
    atUri: entry.at_uri,
    author: entry.author,
    atDid: entry.at_did,
    postId: entry.post_id,
    fingerprint: entry.fingerprint,
    cid: null,
    version: entry.version,
    versionCount: null,
    headFingerprint: null,
    isHead: false,
    text: null,
    record: null,
    parentContext: null,
    checks,
  };
}

function unavailableResult(entry, core, detail, checks) {
  const postState = core.get_post(entry.author, entry.post_id);
  let expectedCid = null;
  try {
    expectedCid = cidFromFingerprint(entry.fingerprint);
  } catch {
    expectedCid = null;
  }
  return {
    status: 'unavailable',
    reason: 'anchored_record_unavailable',
    detail,
    entry,
    atUri: entry.at_uri,
    author: entry.author,
    atDid: entry.at_did,
    postId: entry.post_id,
    fingerprint: entry.fingerprint,
    cid: expectedCid,
    version: entry.version,
    versionCount: postState ? postState.version_count : entry.version,
    headFingerprint: postState ? postState.head_fingerprint : entry.fingerprint,
    isHead: postState ? postState.head_fingerprint === entry.fingerprint : false,
    text: null,
    record: null,
    parentContext: null,
    checks,
  };
}

function parentUnavailableResult({
  entry,
  versionEntry,
  computedFingerprint,
  parsedCid,
  postState,
  isHead,
  value,
  parentContext,
  detail,
  checks,
}) {
  return {
    status: 'unconfirmed',
    reason: 'parent_unavailable',
    detail,
    entry,
    atUri: versionEntry.at_uri,
    author: versionEntry.author,
    atDid: versionEntry.at_did,
    postId: versionEntry.post_id,
    fingerprint: computedFingerprint,
    cid: parsedCid.cid,
    version: versionEntry.version,
    versionCount: postState.version_count,
    headFingerprint: postState.head_fingerprint,
    isHead,
    text: value.text,
    record: value,
    parentContext,
    checks,
  };
}

/**
 * Run the full 6-step reader verification checklist from docs/v2/records.md
 * against one `version_anchored` entry.
 */
export function verifyAnchoredVersion(entry, { core, repo, visited = new Set() }) {
  const checks = [];

  // Step 1: Fetch the link record and confirm the two-way account link.
  const linkCheck = verifyAccountLink(entry.at_did, entry.author, { core, repo });
  checks.push({
    step: 1,
    name: 'two_way_account_link',
    ok: linkCheck.ok,
    detail: linkCheck.ok
      ? `${linkCheck.koinosAccount} <-> ${entry.at_did}`
      : linkCheck.detail,
  });
  if (!linkCheck.ok) {
    return failResult(entry, linkCheck.reason, linkCheck.detail, checks);
  }

  // Step 2: Compute fingerprint and fetch the anchored version.
  const postRecord = repo.getRecord(entry.at_uri);
  if (!postRecord) {
    checks.push({
      step: 2,
      name: 'fingerprint_and_anchor',
      ok: false,
      detail: `AT record missing at ${entry.at_uri} (anchored_record_unavailable)`,
    });
    return unavailableResult(
      entry,
      core,
      `Anchored record missing from PDS at ${entry.at_uri}; newer versions are never substituted`,
      checks,
    );
  }

  if (!isPlainRecord(postRecord.value)) {
    const detail = `Post record at ${entry.at_uri} is not an object`;
    checks.push({ step: 2, name: 'fingerprint_and_anchor', ok: false, detail });
    return failResult(entry, 'invalid_record_shape', detail, checks);
  }

  const { value, cid } = postRecord;

  let parsedCid;
  try {
    parsedCid = parseCid(cid);
  } catch (err) {
    checks.push({ step: 2, name: 'fingerprint_and_anchor', ok: false, detail: err.message });
    return failResult(entry, 'invalid_post_cid', err.message, checks);
  }

  let computedFingerprint;
  try {
    computedFingerprint = fingerprintHex(value);
  } catch (err) {
    checks.push({ step: 2, name: 'fingerprint_and_anchor', ok: false, detail: err.message });
    return failResult(entry, 'dag_cbor_encode_failed', err.message, checks);
  }

  if (parsedCid.fingerprintHex !== computedFingerprint) {
    const detail = `Record CID digest ${parsedCid.fingerprintHex} !== computed DAG-CBOR SHA-256 ${computedFingerprint} (anchored_record_unavailable)`;
    checks.push({ step: 2, name: 'fingerprint_and_anchor', ok: false, detail });
    return unavailableResult(entry, core, detail, checks);
  }

  const versionEntry = core.get_version(entry.author, computedFingerprint);
  if (
    !versionEntry ||
    versionEntry.fingerprint !== computedFingerprint ||
    computedFingerprint !== entry.fingerprint
  ) {
    const detail = `Computed fingerprint ${computedFingerprint} does not match anchored entry ${entry.fingerprint} (anchored_record_unavailable)`;
    checks.push({ step: 2, name: 'fingerprint_and_anchor', ok: false, detail });
    return unavailableResult(entry, core, detail, checks);
  }

  if (
    value.$type !== 'online.opensocial.post' ||
    typeof value.text !== 'string' ||
    value.text.length === 0 ||
    typeof value.createdAt !== 'string' ||
    value.createdAt.length === 0
  ) {
    const detail = `Invalid online.opensocial.post fields at ${entry.at_uri}`;
    checks.push({ step: 2, name: 'fingerprint_and_anchor', ok: false, detail });
    return failResult(entry, 'invalid_post_fields', detail, checks);
  }

  checks.push({
    step: 2,
    name: 'fingerprint_and_anchor',
    ok: true,
    detail: `sha256(dag-cbor) == CID digest == anchored ${computedFingerprint.slice(0, 12)}...`,
  });

  // Step 3: Match at_uri, at_did, and author.
  const expectedPrefix = `at://${versionEntry.at_did}/online.opensocial.post/`;
  const step3Ok =
    versionEntry.author === linkCheck.koinosAccount &&
    entry.at_uri === versionEntry.at_uri &&
    versionEntry.at_uri.startsWith(expectedPrefix) &&
    versionEntry.at_did === linkCheck.accountRecord.at_did;

  checks.push({
    step: 3,
    name: 'uri_did_author_match',
    ok: step3Ok,
    detail: step3Ok
      ? `${versionEntry.at_uri} owned by ${versionEntry.author}`
      : `Mismatch between author (${versionEntry.author}), DID (${versionEntry.at_did}), and URI (${versionEntry.at_uri})`,
  });
  if (!step3Ok) {
    return failResult(entry, 'uri_did_author_mismatch', checks.at(-1).detail, checks);
  }

  // Step 4: Verify version lineage.
  if (value.previous === undefined) {
    const isV1 =
      (!versionEntry.previous_fingerprint || versionEntry.previous_fingerprint === '') &&
      versionEntry.post_id === computedFingerprint &&
      versionEntry.version === 1;
    checks.push({
      step: 4,
      name: 'version_lineage',
      ok: isV1,
      detail: isV1
        ? `version 1 (post_id == fingerprint ${computedFingerprint.slice(0, 12)}...)`
        : 'Missing previous reference on a non-v1 anchored entry',
    });
    if (!isV1) {
      return failResult(entry, 'lineage_mismatch', checks.at(-1).detail, checks);
    }
  } else {
    if (!isPlainRecord(value.previous)) {
      const detail = 'previous must be an object';
      checks.push({ step: 4, name: 'version_lineage', ok: false, detail });
      return failResult(entry, 'invalid_previous_ref', detail, checks);
    }
    let prevParsed;
    try {
      prevParsed = parseCid(value.previous.cid);
    } catch (err) {
      checks.push({ step: 4, name: 'version_lineage', ok: false, detail: err.message });
      return failResult(entry, 'invalid_previous_cid', err.message, checks);
    }
    if (
      'fingerprint' in value.previous &&
      value.previous.fingerprint !== prevParsed.fingerprintHex
    ) {
      const detail = `Explicit previous.fingerprint ${value.previous.fingerprint} disagrees with previous.cid digest ${prevParsed.fingerprintHex}`;
      checks.push({ step: 4, name: 'version_lineage', ok: false, detail });
      return failResult(entry, 'explicit_previous_fingerprint_mismatch', detail, checks);
    }
    const prevAnchor = core.get_version(versionEntry.author, prevParsed.fingerprintHex);
    const lineageOk =
      prevParsed.fingerprintHex === versionEntry.previous_fingerprint &&
      value.previous.postId === versionEntry.post_id &&
      prevAnchor !== null &&
      value.previous.uri === prevAnchor.at_uri &&
      prevAnchor.at_did === versionEntry.at_did &&
      prevAnchor.post_id === versionEntry.post_id &&
      versionEntry.version === prevAnchor.version + 1;

    checks.push({
      step: 4,
      name: 'version_lineage',
      ok: lineageOk,
      detail: lineageOk
        ? `version ${versionEntry.version} replaces ${prevParsed.fingerprintHex.slice(0, 12)}... (post_id ${versionEntry.post_id.slice(0, 12)}...)`
        : `previous reference does not match anchored lineage for ${entry.at_uri}`,
    });
    if (!lineageOk) {
      return failResult(entry, 'lineage_mismatch', checks.at(-1).detail, checks);
    }
  }

  // Step 5: Check post head status.
  const postState = core.get_post(versionEntry.author, versionEntry.post_id);
  if (!postState) {
    const detail = `No post state found for (${versionEntry.author}, ${versionEntry.post_id})`;
    checks.push({ step: 5, name: 'post_head_status', ok: false, detail });
    return failResult(entry, 'post_state_missing', detail, checks);
  }
  const isHead = computedFingerprint === postState.head_fingerprint;
  checks.push({
    step: 5,
    name: 'post_head_status',
    ok: true,
    detail: isHead
      ? `current head (version ${versionEntry.version} of ${postState.version_count})`
      : `older version (version ${versionEntry.version} of ${postState.version_count}; head is ${postState.head_fingerprint.slice(0, 12)}...)`,
  });

  // Step 6: Verify reply parent (if any).
  const hasReplyField = value.reply !== undefined;
  const hasAnchorParent = Boolean(
    versionEntry.parent_fingerprint || versionEntry.parent_author || versionEntry.parent_post_id,
  );
  if (hasReplyField !== hasAnchorParent) {
    const detail = `Reply presence mismatch: record has reply=${hasReplyField}, anchor has parent=${hasAnchorParent}`;
    checks.push({ step: 6, name: 'reply_parent', ok: false, detail });
    return failResult(entry, 'reply_anchor_presence_mismatch', detail, checks);
  }

  let parentContext = null;
  if (!hasReplyField) {
    checks.push({
      step: 6,
      name: 'reply_parent',
      ok: true,
      detail: 'top-level post (no reply parent)',
    });
  } else {
    if (!isPlainRecord(value.reply)) {
      const detail = 'reply must be an object';
      checks.push({ step: 6, name: 'reply_parent', ok: false, detail });
      return failResult(entry, 'invalid_reply_ref', detail, checks);
    }
    let parentParsed;
    try {
      parentParsed = parseCid(value.reply.cid);
    } catch (err) {
      checks.push({ step: 6, name: 'reply_parent', ok: false, detail: err.message });
      return failResult(entry, 'invalid_reply_cid', err.message, checks);
    }
    if (
      'fingerprint' in value.reply &&
      value.reply.fingerprint !== parentParsed.fingerprintHex
    ) {
      const detail = `Explicit reply.fingerprint ${value.reply.fingerprint} disagrees with reply.cid digest ${parentParsed.fingerprintHex}`;
      checks.push({ step: 6, name: 'reply_parent', ok: false, detail });
      return failResult(entry, 'explicit_reply_fingerprint_mismatch', detail, checks);
    }

    const replyMatchesAnchor =
      Boolean(versionEntry.parent_author) &&
      Boolean(versionEntry.parent_post_id) &&
      Boolean(versionEntry.parent_fingerprint) &&
      value.reply.author === versionEntry.parent_author &&
      value.reply.postId === versionEntry.parent_post_id &&
      parentParsed.fingerprintHex === versionEntry.parent_fingerprint;

    if (!replyMatchesAnchor) {
      const detail = `Reply target does not match anchored parent (${versionEntry.parent_author}, ${versionEntry.parent_fingerprint})`;
      checks.push({ step: 6, name: 'reply_parent', ok: false, detail });
      return failResult(entry, 'reply_parent_mismatch', detail, checks);
    }

    const parentEntry = core.get_version(versionEntry.parent_author, parentParsed.fingerprintHex);
    const parentPostState = core.get_post(
      versionEntry.parent_author,
      versionEntry.parent_post_id,
    );

    if (!parentEntry) {
      const detail = `Anchored parent version missing for (${versionEntry.parent_author}, ${parentParsed.fingerprintHex})`;
      parentContext = {
        author: versionEntry.parent_author,
        atDid: null,
        atUri: typeof value.reply.uri === 'string' ? value.reply.uri : null,
        postId: versionEntry.parent_post_id,
        fingerprint: parentParsed.fingerprintHex,
        cid: parentParsed.cid,
        version: null,
        versionCount: parentPostState ? parentPostState.version_count : null,
        headFingerprint: parentPostState ? parentPostState.head_fingerprint : null,
        isHead: false,
        status: 'unavailable',
        reason: 'parent_anchor_missing',
        text: null,
      };
      checks.push({ step: 6, name: 'reply_parent', ok: false, detail });
      return parentUnavailableResult({
        entry,
        versionEntry,
        computedFingerprint,
        parsedCid,
        postState,
        isHead,
        value,
        parentContext,
        detail,
        checks,
      });
    }

    if (
      value.reply.uri !== parentEntry.at_uri ||
      parentEntry.post_id !== versionEntry.parent_post_id
    ) {
      const detail = `Reply parent URI or postId does not match anchored parent entry ${parentEntry.at_uri}`;
      const parentHeadFingerprint = parentPostState ? parentPostState.head_fingerprint : null;
      parentContext = {
        author: parentEntry.author,
        atDid: parentEntry.at_did,
        atUri: parentEntry.at_uri,
        postId: parentEntry.post_id,
        fingerprint: parentEntry.fingerprint,
        cid: parentParsed.cid,
        version: parentEntry.version,
        versionCount: parentPostState ? parentPostState.version_count : null,
        headFingerprint: parentHeadFingerprint,
        isHead:
          parentHeadFingerprint !== null
            ? parentEntry.fingerprint === parentHeadFingerprint
            : false,
        status: 'unconfirmed',
        reason: 'parent_uri_or_post_id_mismatch',
        text: null,
      };
      checks.push({ step: 6, name: 'reply_parent', ok: false, detail });
      return parentUnavailableResult({
        entry,
        versionEntry,
        computedFingerprint,
        parsedCid,
        postState,
        isHead,
        value,
        parentContext,
        detail,
        checks,
      });
    }

    const selfKey = `${versionEntry.author}:${computedFingerprint}`;
    const nextVisited = new Set(visited);
    nextVisited.add(selfKey);
    const parentKey = `${parentEntry.author}:${parentEntry.fingerprint}`;

    if (nextVisited.has(parentKey)) {
      const detail = `Reply parent cycle detected at ${parentEntry.at_uri}`;
      const parentHeadFingerprint = parentPostState ? parentPostState.head_fingerprint : null;
      parentContext = {
        author: parentEntry.author,
        atDid: parentEntry.at_did,
        atUri: parentEntry.at_uri,
        postId: parentEntry.post_id,
        fingerprint: parentEntry.fingerprint,
        cid: parentParsed.cid,
        version: parentEntry.version,
        versionCount: parentPostState ? parentPostState.version_count : null,
        headFingerprint: parentHeadFingerprint,
        isHead:
          parentHeadFingerprint !== null
            ? parentEntry.fingerprint === parentHeadFingerprint
            : false,
        status: 'unconfirmed',
        reason: 'reply_parent_cycle',
        text: null,
      };
      checks.push({ step: 6, name: 'reply_parent', ok: false, detail });
      return parentUnavailableResult({
        entry,
        versionEntry,
        computedFingerprint,
        parsedCid,
        postState,
        isHead,
        value,
        parentContext,
        detail,
        checks,
      });
    }

    // Recursively verify the parent version using the full checklist.
    // Per docs/v2/records.md, a reply must never be confirmed against an unverified parent.
    const parentResult = verifyAnchoredVersion(parentEntry, {
      core,
      repo,
      visited: nextVisited,
    });
    const parentVersionCount =
      parentResult.versionCount ?? (parentPostState ? parentPostState.version_count : null);
    const parentHeadFingerprint =
      parentResult.headFingerprint ?? (parentPostState ? parentPostState.head_fingerprint : null);
    const parentIsHead =
      parentHeadFingerprint !== null
        ? parentEntry.fingerprint === parentHeadFingerprint
        : false;
    const parentCidMatches = parentResult.cid === parentParsed.cid;
    const parentConfirmed = parentResult.status === 'confirmed' && parentCidMatches;
    const parentStatus = parentConfirmed
      ? 'confirmed'
      : parentResult.status === 'confirmed'
        ? 'unconfirmed'
        : parentResult.status;
    const parentReason = parentConfirmed
      ? null
      : parentResult.status === 'confirmed'
        ? 'parent_cid_mismatch'
        : parentResult.reason;

    parentContext = {
      author: parentEntry.author,
      atDid: parentEntry.at_did,
      atUri: parentEntry.at_uri,
      postId: parentEntry.post_id,
      fingerprint: parentEntry.fingerprint,
      cid: parentParsed.cid,
      version: parentEntry.version,
      versionCount: parentVersionCount,
      headFingerprint: parentHeadFingerprint,
      isHead: parentIsHead,
      status: parentStatus,
      reason: parentReason,
      text: parentConfirmed ? parentResult.text : null,
    };

    if (!parentConfirmed) {
      const versionLabel =
        parentVersionCount !== null
          ? `version ${parentEntry.version} of ${parentVersionCount}`
          : `version ${parentEntry.version}`;
      const detail = `parent ${versionLabel} is ${parentContext.status} (${parentContext.reason}); reply unconfirmed (parent_unavailable)`;
      checks.push({ step: 6, name: 'reply_parent', ok: false, detail });
      return parentUnavailableResult({
        entry,
        versionEntry,
        computedFingerprint,
        parsedCid,
        postState,
        isHead,
        value,
        parentContext,
        detail,
        checks,
      });
    }

    checks.push({
      step: 6,
      name: 'reply_parent',
      ok: true,
      detail: `answers version ${parentEntry.version} of ${parentVersionCount} (${parentIsHead ? 'current head' : 'older version; post was later edited'}; parent record ${parentContext.status})`,
    });
  }

  return {
    status: 'confirmed',
    reason: null,
    detail: null,
    entry,
    atUri: versionEntry.at_uri,
    author: versionEntry.author,
    atDid: versionEntry.at_did,
    postId: versionEntry.post_id,
    fingerprint: computedFingerprint,
    cid: parsedCid.cid,
    version: versionEntry.version,
    versionCount: postState.version_count,
    headFingerprint: postState.head_fingerprint,
    isHead,
    text: value.text,
    record: value,
    parentContext,
    checks,
  };
}

/**
 * Verify every entry in an ordered Koinos anchor log and assemble version-pinned
 * post history and reply threading.
 */
export function verifyAnchorLog({ accounts, anchorLog, records }) {
  const core = createKoinosCoreView({ accounts, anchorLog });
  const repo = createRepoView(records);

  const entries = core
    .list_version_anchored()
    .map((entry) => {
      // One malformed entry fails only itself; it never aborts the whole run.
      try {
        return verifyAnchoredVersion(entry, { core, repo });
      } catch (err) {
        return { ...entry, author: entry.author, fingerprint: entry.fingerprint, postId: entry.post_id ?? entry.postId,
          status: 'unconfirmed', reason: 'verification_error', detail: err.message, replies: [] };
      }
    });

  const byKey = new Map();
  const repliesByParentKey = new Map();
  const posts = new Map();

  for (const item of entries) {
    const key = `${item.author}:${item.fingerprint}`;
    byKey.set(key, item);

    const postKey = `${item.author}:${item.postId}`;
    if (!posts.has(postKey)) {
      const chainPost = core.get_post(item.author, item.postId);
      posts.set(postKey, {
        author: item.author,
        atDid: item.atDid,
        postId: item.postId,
        versionCount: chainPost ? chainPost.version_count : item.versionCount,
        headFingerprint: chainPost ? chainPost.head_fingerprint : item.headFingerprint,
        versions: [],
      });
    }
    const post = posts.get(postKey);
    post.versions.push(item);

    if (item.parentContext) {
      const parentKey = `${item.parentContext.author}:${item.parentContext.fingerprint}`;
      if (!repliesByParentKey.has(parentKey)) {
        repliesByParentKey.set(parentKey, []);
      }
      repliesByParentKey.get(parentKey).push(item);
    }
  }

  return {
    entries,
    byKey,
    repliesByParentKey,
    posts,
    core,
  };
}
