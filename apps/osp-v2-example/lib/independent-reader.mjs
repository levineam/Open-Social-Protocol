/**
 * Second OSP v2 reader built from docs/v2/records.md and docs/v2/core.md.
 * Intentionally imports nothing from lib/dagcbor.mjs or lib/verify.mjs so tests
 * cross-check byte-for-byte recovery and verification across two separate
 * implementations.
 */
import { createHash } from 'node:crypto';

const B32_CHARS = 'abcdefghijklmnopqrstuvwxyz234567';
const B58_CHARS = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const BODY_LIMIT = 2_097_152;
const FIGURE_LIMIT = 5_000_000;
const FIGURE_COUNT_LIMIT = 64;
const MAX_QUOTE_MATCHES = 16;
const FIGURE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const TID_RE = /^[234567abcdefghij][234567abcdefghijklmnopqrstuvwxyz]{12}$/;
const STRICT_UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

function validTid(rkey) {
  return typeof rkey === 'string' && TID_RE.test(rkey);
}

// AT Protocol string formats: datetime, language (BCP-47) and uri.
const DATETIME_RE = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)(?:\.\d+)?(?:Z|[+-](\d\d):(\d\d))$/;
const LANGUAGE_RE =
  /^(?:(?:en-GB-oed|i-ami|i-bnn|i-default|i-enochian|i-hak|i-klingon|i-lux|i-mingo|i-navajo|i-pwn|i-tao|i-tay|i-tsu|sgn-BE-FR|sgn-BE-NL|sgn-CH-DE|art-lojban|cel-gaulish|no-bok|no-nyn|zh-guoyu|zh-hakka|zh-min|zh-min-nan|zh-xiang)|(?:[a-z]{2,3}(?:-[a-z]{3}){0,3}|[a-z]{4}|[a-z]{5,8})(?:-[a-z]{4})?(?:-(?:[a-z]{2}|\d{3}))?(?:-(?:[a-z\d]{5,8}|\d[a-z\d]{3}))*(?:-[\da-wy-z](?:-[a-z\d]{2,8})+)*(?:-x(?:-[a-z\d]{1,8})+)?|x(?:-[a-z\d]{1,8})+)$/i;
const URI_RE = /^[a-z][a-z\d+.-]*:[^\s]+$/i;

function checkDatetime(value) {
  const m = typeof value === 'string' && DATETIME_RE.exec(value);
  if (!m || value.startsWith('0000') || value.endsWith('-00:00')) return false;
  const [year, month, day, hour, minute, second, offHour, offMinute] = m.slice(1).map(Number);
  const daysInMonth = new Date(Date.UTC(year < 100 ? year + 2000 : year, month, 0)).getUTCDate();
  return (
    month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth && hour <= 23 && minute <= 59 &&
    second <= 59 && !(offHour > 23) && !(offMinute > 59)
  );
}

const checkLanguage = (value) => typeof value === 'string' && LANGUAGE_RE.test(value);
const checkUri = (value) => typeof value === 'string' && URI_RE.test(value);

function checkLexString(val, minBytes, maxBytes, maxGraphemes = Number.POSITIVE_INFINITY) {
  if (typeof val !== 'string') return false;
  const bytes = Buffer.byteLength(val, 'utf8');
  if (bytes < minBytes || bytes > maxBytes) return false;
  if (Number.isFinite(maxGraphemes)) {
    let n = 0;
    for (const _ of GRAPHEMES.segment(val)) {
      n += 1;
      if (n > maxGraphemes) return false;
    }
  }
  return true;
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest();
}

function sha256Hex(bytes) {
  return sha256(bytes).toString('hex');
}

function b32Encode(bytes) {
  let acc = 0;
  let bits = 0;
  let out = '';
  for (const byte of bytes) {
    acc = (acc << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += B32_CHARS[(acc >>> bits) & 31];
      acc &= (1 << bits) - 1;
    }
  }
  if (bits > 0) {
    out += B32_CHARS[(acc << (5 - bits)) & 31];
  }
  return out;
}

function b32Decode(text) {
  if (typeof text !== 'string' || text.length === 0) {
    throw new Error('empty base32 input');
  }
  let acc = 0;
  let bits = 0;
  const bytes = [];
  for (let i = 0; i < text.length; i += 1) {
    const val = B32_CHARS.indexOf(text[i]);
    if (val < 0) throw new Error(`bad base32 char: ${text[i]}`);
    acc = (acc << 5) | val;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((acc >>> bits) & 0xff);
      acc &= (1 << bits) - 1;
    }
  }
  if (bits >= 5 || acc !== 0) {
    throw new Error('non-canonical base32 tail');
  }
  return Uint8Array.from(bytes);
}

function parseCidV1(cidText, expectedCodec = null) {
  if (typeof cidText !== 'string' || cidText[0] !== 'b') {
    throw new Error(`not a base32lower CID: ${cidText}`);
  }
  const raw = b32Decode(cidText.slice(1));
  if (raw.length !== 36 || raw[0] !== 0x01 || raw[2] !== 0x12 || raw[3] !== 0x20) {
    throw new Error(`unsupported CID header: ${cidText}`);
  }
  const codec = raw[1];
  if (codec !== 0x71 && codec !== 0x55) {
    throw new Error(`unsupported CID codec 0x${codec.toString(16)}`);
  }
  if (expectedCodec !== null && codec !== expectedCodec) {
    throw new Error(`expected codec 0x${expectedCodec.toString(16)}, got 0x${codec.toString(16)}`);
  }
  const canonical = `b${b32Encode(raw)}`;
  if (canonical !== cidText) {
    throw new Error(`non-canonical CID: ${cidText}`);
  }
  const digest = raw.subarray(4);
  return {
    cid: canonical,
    codec,
    raw,
    digestHex: Buffer.from(digest).toString('hex'),
  };
}

function cidForRecordDigestHex(hexDigest) {
  const raw = new Uint8Array(36);
  raw[0] = 0x01;
  raw[1] = 0x71;
  raw[2] = 0x12;
  raw[3] = 0x20;
  raw.set(Buffer.from(hexDigest, 'hex'), 4);
  return `b${b32Encode(raw)}`;
}

function checkKoinosAddress(address) {
  if (typeof address !== 'string' || address.length < 25 || address.length > 40) {
    throw new Error(`invalid address length: ${address}`);
  }
  let zeros = 0;
  while (zeros < address.length && address[zeros] === '1') zeros += 1;
  let value = 0n;
  for (let i = zeros; i < address.length; i += 1) {
    const idx = B58_CHARS.indexOf(address[i]);
    if (idx < 0) throw new Error(`invalid base58 char in address: ${address}`);
    value = value * 58n + BigInt(idx);
  }
  const rev = [];
  while (value > 0n) {
    rev.push(Number(value & 0xffn));
    value >>= 8n;
  }
  rev.reverse();
  const decoded = new Uint8Array(zeros + rev.length);
  decoded.set(rev, zeros);
  if (decoded.length !== 25) {
    throw new Error(`address decoded to ${decoded.length} bytes`);
  }
  const checksum = sha256(sha256(decoded.subarray(0, 21))).subarray(0, 4);
  for (let i = 0; i < 4; i += 1) {
    if (decoded[21 + i] !== checksum[i]) {
      throw new Error(`bad Base58Check checksum: ${address}`);
    }
  }
  return decoded;
}

function cborHead(major, n) {
  const m = major << 5;
  if (n < 24n) return Uint8Array.of(m | Number(n));
  if (n <= 0xffn) return Uint8Array.of(m | 24, Number(n));
  if (n <= 0xffffn) return Uint8Array.of(m | 25, Number(n >> 8n), Number(n & 0xffn));
  if (n <= 0xffffffffn) {
    const out = new Uint8Array(5);
    out[0] = m | 26;
    new DataView(out.buffer).setUint32(1, Number(n), false);
    return out;
  }
  const out = new Uint8Array(9);
  out[0] = m | 27;
  new DataView(out.buffer).setBigUint64(1, n, false);
  return out;
}

function isPlain(val) {
  if (typeof val !== 'object' || val === null) return false;
  const proto = Object.getPrototypeOf(val);
  return proto === Object.prototype || proto === null;
}

function encodeCbor(val, parts = []) {
  if (val === null) {
    parts.push(Uint8Array.of(0xf6));
  } else if (val === false) {
    parts.push(Uint8Array.of(0xf4));
  } else if (val === true) {
    parts.push(Uint8Array.of(0xf5));
  } else if (typeof val === 'number') {
    if (!Number.isSafeInteger(val)) throw new TypeError(`unsupported number: ${val}`);
    const b = BigInt(val);
    parts.push(b >= 0n ? cborHead(0, b) : cborHead(1, -1n - b));
  } else if (typeof val === 'bigint') {
    parts.push(val >= 0n ? cborHead(0, val) : cborHead(1, -1n - val));
  } else if (typeof val === 'string') {
    const utf8 = Buffer.from(val, 'utf8');
    parts.push(cborHead(3, BigInt(utf8.length)), utf8);
  } else if (val instanceof Uint8Array) {
    parts.push(cborHead(2, BigInt(val.length)), val);
  } else if (Array.isArray(val)) {
    parts.push(cborHead(4, BigInt(val.length)));
    for (const item of val) encodeCbor(item, parts);
  } else if (isPlain(val)) {
    const keys = Object.keys(val);
    if (keys.length === 1 && keys[0] === '$link') {
      const parsed = parseCidV1(val.$link);
      const taggedBytes = new Uint8Array(1 + parsed.raw.length);
      taggedBytes[0] = 0x00;
      taggedBytes.set(parsed.raw, 1);
      parts.push(cborHead(6, 42n), cborHead(2, BigInt(taggedBytes.length)), taggedBytes);
    } else {
      const sorted = keys
        .map((k) => ({ k, b: Buffer.from(k, 'utf8') }))
        .sort((a, b) => a.b.length - b.b.length || Buffer.compare(a.b, b.b));
      parts.push(cborHead(5, BigInt(sorted.length)));
      for (const { k, b } of sorted) {
        parts.push(cborHead(3, BigInt(b.length)), b);
        encodeCbor(val[k], parts);
      }
    }
  } else {
    throw new TypeError(`unsupported CBOR type: ${typeof val}`);
  }
  return parts;
}

function recordFingerprintHex(record) {
  return sha256Hex(Buffer.concat(encodeCbor(record)));
}

function safeRelativeFigurePath(p) {
  if (typeof p !== 'string' || p.length === 0 || Buffer.byteLength(p, 'utf8') > 256) return false;
  if (p.startsWith('/') || p.includes('\\') || p.includes(':') || /[\u0000-\u001f\u007f]/.test(p)) {
    return false;
  }
  return p.split('/').every((seg) => seg.length > 0 && seg !== '.' && seg !== '..');
}

function findQuote(haystack, selector) {
  const { exact, prefix, suffix } = selector;
  const hits = [];
  let truncated = false;
  let pos = 0;
  while (pos <= haystack.length - exact.length) {
    const idx = haystack.indexOf(exact, pos);
    if (idx === -1) break;
    const end = idx + exact.length;
    const okPre = !prefix || (idx >= prefix.length && haystack.slice(idx - prefix.length, idx) === prefix);
    const okSuf =
      !suffix || (end + suffix.length <= haystack.length && haystack.slice(end, end + suffix.length) === suffix);
    if (okPre && okSuf) {
      if (hits.length >= MAX_QUOTE_MATCHES) {
        truncated = true;
        break;
      }
      hits.push({ start: idx, end });
    }
    pos = idx + 1;
  }
  return {
    matched: hits.length > 0,
    unique: hits.length === 1 && !truncated,
    count: hits.length,
    truncated,
    start: hits.length > 0 ? hits[0].start : null,
    end: hits.length > 0 ? hits[0].end : null,
    matches: hits,
    exact,
    prefix: typeof prefix === 'string' ? prefix : null,
    suffix: typeof suffix === 'string' ? suffix : null,
  };
}

function validSelector(s) {
  if (!isPlain(s)) return false;
  if (!checkLexString(s.exact, 1, 4000, 1000)) return false;
  if (s.prefix !== undefined && !checkLexString(s.prefix, 0, 400, 100)) return false;
  if (s.suffix !== undefined && !checkLexString(s.suffix, 0, 400, 100)) return false;
  return true;
}

function buildBlobLookup(blobs) {
  if (typeof blobs === 'function') {
    return (did, cid) => blobs(did, cid) ?? null;
  }
  const map = new Map();
  if (blobs instanceof Map) {
    for (const [k, v] of blobs.entries()) {
      if (v instanceof Uint8Array) map.set(k, v);
    }
  } else if (blobs && typeof blobs === 'object') {
    for (const [k, v] of Object.entries(blobs)) {
      if (v instanceof Uint8Array) {
        map.set(k, v);
      } else if (v && typeof v === 'object') {
        for (const [cid, bytes] of Object.entries(v)) {
          if (bytes instanceof Uint8Array) map.set(`${k}:${cid}`, bytes);
        }
      }
    }
  }
  return (did, cid) => map.get(`${did}:${cid}`) ?? null;
}

/**
 * Independently verify an OSP v2 anchor log, AT records, and AT blobs strictly
 * from docs/v2/records.md without sharing code with lib/verify.mjs or lib/dagcbor.mjs.
 */
export function readAnchorLogIndependently({ accounts, anchorLog, records, blobs = null }) {
  const accountByAddr = new Map(accounts.map((a) => [a.account, a]));
  const versionByKey = new Map();
  const postByKey = new Map();

  for (const row of anchorLog) {
    versionByKey.set(`${row.author}:${row.fingerprint}`, row);
    const pKey = `${row.author}:${row.post_id}`;
    const prev = postByKey.get(pKey);
    postByKey.set(pKey, {
      post_id: row.post_id,
      head_fingerprint: row.fingerprint,
      version_count: prev ? prev.version_count + 1 : 1,
    });
  }

  const recordMap = records instanceof Map ? records : new Map(Object.entries(records));
  const getBlob = buildBlobLookup(blobs);

  function unavailable(entry, reason, detail) {
    const post = postByKey.get(`${entry.author}:${entry.post_id}`);
    let expectedCid = null;
    try {
      expectedCid = cidForRecordDigestHex(entry.fingerprint);
    } catch {
      expectedCid = null;
    }
    return {
      status: 'unavailable',
      reason,
      detail,
      atUri: entry.at_uri,
      author: entry.author,
      atDid: entry.at_did,
      postId: entry.post_id,
      fingerprint: entry.fingerprint,
      cid: expectedCid,
      version: entry.version,
      versionCount: post ? post.version_count : entry.version,
      headFingerprint: post ? post.head_fingerprint : entry.fingerprint,
      isHead: post ? post.head_fingerprint === entry.fingerprint : false,
      isLongForm: false,
      text: null,
      preview: null,
      body: null,
      bodyBytes: null,
      bodyCid: null,
      bodySha256: null,
      content: null,
      figures: [],
      record: null,
      parentContext: null,
      selectorMatch: null,
    };
  }

  function unconfirmed(entry, reason, detail, extras = {}) {
    return {
      status: 'unconfirmed',
      reason,
      detail,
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
      isLongForm: false,
      text: null,
      preview: null,
      body: null,
      bodyBytes: null,
      bodyCid: null,
      bodySha256: null,
      content: null,
      figures: [],
      record: null,
      parentContext: null,
      selectorMatch: null,
      ...extras,
    };
  }

  function verifyOne(entry, stack = new Set()) {
    // 1. Two-way account link
    if (typeof entry.at_did !== 'string' || !entry.at_did.startsWith('did:plc:')) {
      return unconfirmed(entry, 'unsupported_did_method', 'v0 requires did:plc');
    }
    try {
      checkKoinosAddress(entry.author);
    } catch (err) {
      return unconfirmed(entry, 'invalid_koinos_address', err.message);
    }
    const linkRec = recordMap.get(`at://${entry.at_did}/online.opensocial.link/self`);
    if (!linkRec || !isPlain(linkRec.value)) {
      return unconfirmed(entry, 'link_record_missing', 'missing link record');
    }
    if (
      linkRec.value.$type !== 'online.opensocial.link' ||
      !checkLexString(linkRec.value.createdAt, 1, 64) ||
      !checkDatetime(linkRec.value.createdAt)
    ) {
      return unconfirmed(entry, 'invalid_link_type', 'invalid link fields');
    }
    try {
      checkKoinosAddress(linkRec.value.koinosAccount);
      const parsedLinkCid = parseCidV1(linkRec.cid, 0x71);
      if (recordFingerprintHex(linkRec.value) !== parsedLinkCid.digestHex) {
        return unconfirmed(entry, 'link_cid_mismatch', 'link record CID mismatch');
      }
    } catch (err) {
      return unconfirmed(entry, 'invalid_link_cid', err.message);
    }
    const acct = accountByAddr.get(linkRec.value.koinosAccount);
    if (!acct) return unconfirmed(entry, 'account_not_registered', 'account not registered');
    if (acct.at_did !== entry.at_did) {
      return unconfirmed(entry, 'two_way_link_mismatch', 'core at_did mismatch');
    }
    if (linkRec.value.koinosAccount !== entry.author) {
      return unconfirmed(entry, 'author_link_mismatch', 'link koinosAccount mismatch');
    }

    // 2. Record digest, anchor match, and optional body/figures blob checks
    const rec = recordMap.get(entry.at_uri);
    if (!rec) {
      return unavailable(entry, 'anchored_record_unavailable', 'record missing');
    }
    if (!isPlain(rec.value)) {
      return unconfirmed(entry, 'invalid_record_shape', 'record value not an object');
    }
    let parsedRecCid;
    let computedFp;
    try {
      parsedRecCid = parseCidV1(rec.cid, 0x71);
      computedFp = recordFingerprintHex(rec.value);
    } catch (err) {
      return unconfirmed(entry, 'dag_cbor_encode_failed', err.message);
    }
    if (parsedRecCid.digestHex !== computedFp) {
      return unavailable(entry, 'anchored_record_unavailable', 'record CID digest mismatch');
    }
    const anchored = versionByKey.get(`${entry.author}:${computedFp}`);
    if (!anchored || anchored.fingerprint !== computedFp || computedFp !== entry.fingerprint) {
      return unavailable(entry, 'anchored_record_unavailable', 'computed fingerprint not anchored');
    }
    const val = rec.value;
    if (
      val.$type !== 'online.opensocial.post' ||
      !checkLexString(val.text, 1, 40000, 10000) ||
      !checkLexString(val.createdAt, 1, 64) ||
      !checkDatetime(val.createdAt) ||
      (val.langs !== undefined &&
        (!Array.isArray(val.langs) ||
          val.langs.length > 3 ||
          !val.langs.every(checkLanguage))) ||
      (val.title !== undefined && !checkLexString(val.title, 1, 1000, 300)) ||
      (val.publishedAt !== undefined && !(checkLexString(val.publishedAt, 1, 64) && checkDatetime(val.publishedAt))) ||
      (val.canonicalUrl !== undefined && !(checkLexString(val.canonicalUrl, 1, 2048) && checkUri(val.canonicalUrl)))
    ) {
      return unconfirmed(entry, 'invalid_post_fields', 'invalid base post fields');
    }
    if (val.body === undefined && val.figures !== undefined) {
      return unconfirmed(entry, 'invalid_post_fields', 'figures without body');
    }

    let isLongForm = false;
    let preview = null;
    let body = null;
    let bodyBytes = null;
    let bodyCid = null;
    let bodySha256 = null;
    let content = val.text;
    const figures = [];

    if (val.body !== undefined) {
      if (anchored.at_did !== acct.at_did) {
        return unconfirmed(entry, 'uri_did_author_mismatch', 'anchored DID mismatch');
      }
      if (
        !isPlain(val.body) ||
        val.body.$type !== 'blob' ||
        val.body.mimeType !== 'text/markdown' ||
        !isPlain(val.body.ref) ||
        Object.keys(val.body.ref).length !== 1 ||
        typeof val.body.ref.$link !== 'string' ||
        typeof val.body.size !== 'number' ||
        !Number.isInteger(val.body.size) ||
        val.body.size < 1
      ) {
        return unconfirmed(entry, 'invalid_body_blob', 'invalid body blob metadata');
      }
      let parsedBlobCid;
      try {
        parsedBlobCid = parseCidV1(val.body.ref.$link, 0x55);
      } catch (err) {
        return unconfirmed(entry, 'invalid_body_blob', err.message);
      }
      if (val.body.size > BODY_LIMIT) {
        return unavailable(entry, 'body_blob_oversized', `declared size ${val.body.size} > ${BODY_LIMIT}`);
      }
      const rawBody = getBlob(anchored.at_did, parsedBlobCid.cid);
      if (!(rawBody instanceof Uint8Array)) {
        return unavailable(entry, 'body_blob_unavailable', 'body blob missing');
      }
      if (rawBody.byteLength > BODY_LIMIT) {
        return unavailable(entry, 'body_blob_oversized', `fetched size ${rawBody.byteLength} > ${BODY_LIMIT}`);
      }
      const actualSha = sha256Hex(rawBody);
      if (rawBody.byteLength !== val.body.size || actualSha !== parsedBlobCid.digestHex) {
        return unavailable(entry, 'body_blob_altered', 'body blob hash or size mismatch');
      }
      try {
        body = STRICT_UTF8.decode(rawBody);
      } catch {
        return unavailable(entry, 'body_blob_invalid_utf8', 'body blob invalid UTF-8');
      }

      if (val.figures !== undefined) {
        if (!Array.isArray(val.figures) || val.figures.length > FIGURE_COUNT_LIMIT) {
          return unconfirmed(entry, 'invalid_post_fields', 'invalid figures array');
        }
        const seen = new Set();
        for (const fig of val.figures) {
          if (!isPlain(fig) || !safeRelativeFigurePath(fig.path) || seen.has(fig.path)) {
            return unconfirmed(entry, 'invalid_post_fields', 'invalid or duplicate figure path');
          }
          if (fig.alt !== undefined && !checkLexString(fig.alt, 0, 1000, 300)) {
            return unconfirmed(entry, 'invalid_post_fields', 'invalid figure alt');
          }
          seen.add(fig.path);
          if (
            !isPlain(fig.blob) ||
            fig.blob.$type !== 'blob' ||
            !FIGURE_MIMES.has(fig.blob.mimeType) ||
            !isPlain(fig.blob.ref) ||
            Object.keys(fig.blob.ref).length !== 1 ||
            typeof fig.blob.ref.$link !== 'string' ||
            !Number.isInteger(fig.blob.size) ||
            fig.blob.size < 1 ||
            fig.blob.size > FIGURE_LIMIT
          ) {
            return unconfirmed(entry, 'invalid_post_fields', 'invalid figure blob metadata');
          }
          let figCid;
          try {
            figCid = parseCidV1(fig.blob.ref.$link, 0x55);
          } catch (err) {
            return unconfirmed(entry, 'invalid_post_fields', err.message);
          }
          const figPath = fig.path;
          const figCidStr = figCid.cid;
          const figDigestHex = figCid.digestHex;
          const figMime = fig.blob.mimeType;
          const figSize = fig.blob.size;
          const figAlt = fig.alt ?? null;
          const ownerDid = anchored.at_did;
          figures.push({
            path: figPath,
            cid: figCidStr,
            mimeType: figMime,
            size: figSize,
            alt: figAlt,
            status: 'deferred',
            reason: null,
            sha256: null,
            bytes: null,
            load() {
              const rawFig = getBlob(ownerDid, figCidStr);
              if (!(rawFig instanceof Uint8Array)) {
                return {
                  path: figPath,
                  cid: figCidStr,
                  mimeType: figMime,
                  size: figSize,
                  alt: figAlt,
                  status: 'unavailable',
                  reason: 'figure_blob_unavailable',
                  sha256: null,
                  bytes: null,
                };
              }
              if (rawFig.byteLength > FIGURE_LIMIT) {
                return {
                  path: figPath,
                  cid: figCidStr,
                  mimeType: figMime,
                  size: figSize,
                  alt: figAlt,
                  status: 'unavailable',
                  reason: 'figure_blob_oversized',
                  sha256: null,
                  bytes: null,
                };
              }
              const figSha = sha256Hex(rawFig);
              if (rawFig.byteLength !== figSize || figSha !== figDigestHex) {
                return {
                  path: figPath,
                  cid: figCidStr,
                  mimeType: figMime,
                  size: figSize,
                  alt: figAlt,
                  status: 'unavailable',
                  reason: 'figure_blob_altered',
                  sha256: null,
                  bytes: null,
                };
              }
              return {
                path: figPath,
                cid: figCidStr,
                mimeType: figMime,
                size: figSize,
                alt: figAlt,
                status: 'confirmed',
                reason: null,
                sha256: figSha,
                bytes: Uint8Array.from(rawFig),
              };
            },
          });
        }
      }

      isLongForm = true;
      preview = val.text;
      bodyBytes = Uint8Array.from(rawBody);
      bodyCid = parsedBlobCid.cid;
      bodySha256 = actualSha;
      content = body;
    }

    // 3. URI / DID / author match and TID syntax
    const uriPrefix = `at://${anchored.at_did}/online.opensocial.post/`;
    if (
      anchored.author !== linkRec.value.koinosAccount ||
      entry.at_uri !== anchored.at_uri ||
      !anchored.at_uri.startsWith(uriPrefix) ||
      anchored.at_did !== acct.at_did
    ) {
      return unconfirmed(entry, 'uri_did_author_mismatch', 'URI/DID/author mismatch');
    }
    const rkey = anchored.at_uri.slice(uriPrefix.length);
    if (!validTid(rkey)) {
      return unconfirmed(entry, 'invalid_record_key', `invalid TID record key: ${rkey}`);
    }

    // 4. Lineage
    if (val.previous === undefined) {
      if (anchored.previous_fingerprint || anchored.post_id !== computedFp || anchored.version !== 1) {
        return unconfirmed(entry, 'lineage_mismatch', 'unexpected non-v1 without previous');
      }
    } else {
      if (!isPlain(val.previous)) {
        return unconfirmed(entry, 'invalid_previous_ref', 'previous must be object');
      }
      let prevCid;
      try {
        prevCid = parseCidV1(val.previous.cid, 0x71);
      } catch (err) {
        return unconfirmed(entry, 'invalid_previous_cid', err.message);
      }
      if ('fingerprint' in val.previous && val.previous.fingerprint !== prevCid.digestHex) {
        return unconfirmed(entry, 'explicit_previous_fingerprint_mismatch', 'previous.fingerprint mismatch');
      }
      const prevRow = versionByKey.get(`${anchored.author}:${prevCid.digestHex}`);
      const prevTidOk =
        typeof val.previous.uri === 'string' &&
        val.previous.uri.startsWith(uriPrefix) &&
        validTid(val.previous.uri.slice(uriPrefix.length));
      if (
        !checkLexString(val.previous.uri, 1, 512) ||
        !checkLexString(val.previous.cid, 1, 128) ||
        !checkLexString(val.previous.postId, 64, 64) ||
        !prevTidOk ||
        !prevRow ||
        prevCid.digestHex !== anchored.previous_fingerprint ||
        val.previous.postId !== anchored.post_id ||
        val.previous.uri !== prevRow.at_uri ||
        prevRow.post_id !== anchored.post_id ||
        anchored.version !== prevRow.version + 1
      ) {
        return unconfirmed(entry, 'lineage_mismatch', 'previous lineage mismatch');
      }
    }

    // 5. Post head state
    const post = postByKey.get(`${anchored.author}:${anchored.post_id}`);
    if (!post) return unconfirmed(entry, 'post_state_missing', 'missing post state');
    const isHead = computedFp === post.head_fingerprint;

    // 6. Reply parent + quote matching
    const hasReply = val.reply !== undefined;
    const hasAnchoredParent = Boolean(
      anchored.parent_fingerprint || anchored.parent_author || anchored.parent_post_id,
    );
    if (hasReply !== hasAnchoredParent) {
      return unconfirmed(entry, 'reply_anchor_presence_mismatch', 'reply presence mismatch');
    }

    let parentContext = null;
    let selectorMatch = null;
    if (hasReply) {
      if (!isPlain(val.reply)) return unconfirmed(entry, 'invalid_reply_ref', 'reply not object');
      if (val.reply.selector !== undefined && !validSelector(val.reply.selector)) {
        return unconfirmed(entry, 'invalid_reply_selector', 'invalid reply selector');
      }
      let pCid;
      try {
        pCid = parseCidV1(val.reply.cid, 0x71);
      } catch (err) {
        return unconfirmed(entry, 'invalid_reply_cid', err.message);
      }
      if (
        !checkLexString(val.reply.uri, 1, 512) ||
        !checkLexString(val.reply.cid, 1, 128) ||
        !checkLexString(val.reply.postId, 64, 64) ||
        !checkLexString(val.reply.author, 25, 40)
      ) {
        return unconfirmed(entry, 'invalid_reply_ref', 'invalid reply reference field lengths');
      }
      if ('fingerprint' in val.reply && val.reply.fingerprint !== pCid.digestHex) {
        return unconfirmed(entry, 'explicit_reply_fingerprint_mismatch', 'reply.fingerprint mismatch');
      }
      if (
        val.reply.author !== anchored.parent_author ||
        val.reply.postId !== anchored.parent_post_id ||
        pCid.digestHex !== anchored.parent_fingerprint
      ) {
        return unconfirmed(entry, 'reply_parent_mismatch', 'reply target mismatch');
      }
      const parentRow = versionByKey.get(`${anchored.parent_author}:${pCid.digestHex}`);
      const parentPost = postByKey.get(`${anchored.parent_author}:${anchored.parent_post_id}`);
      const ownFields = {
        atUri: anchored.at_uri,
        cid: parsedRecCid.cid,
        versionCount: post.version_count,
        headFingerprint: post.head_fingerprint,
        isHead,
        isLongForm,
        text: val.text,
        preview,
        body,
        bodyBytes,
        bodyCid,
        bodySha256,
        content,
        figures,
        record: val,
      };
      if (!parentRow || val.reply.uri !== parentRow.at_uri || parentRow.post_id !== anchored.parent_post_id) {
        parentContext = {
          author: anchored.parent_author,
          atDid: parentRow ? parentRow.at_did : null,
          atUri: parentRow ? parentRow.at_uri : val.reply.uri,
          postId: anchored.parent_post_id,
          fingerprint: pCid.digestHex,
          cid: pCid.cid,
          version: parentRow ? parentRow.version : null,
          versionCount: parentPost ? parentPost.version_count : null,
          headFingerprint: parentPost ? parentPost.head_fingerprint : null,
          isHead: false,
          status: parentRow ? 'unconfirmed' : 'unavailable',
          reason: parentRow ? 'parent_uri_or_post_id_mismatch' : 'parent_anchor_missing',
          isLongForm: false,
          text: null,
          preview: null,
          body: null,
          bodyCid: null,
          content: null,
        };
        return unconfirmed(entry, 'parent_unavailable', 'parent missing or URI mismatch', {
          ...ownFields,
          parentContext,
        });
      }

      const selfKey = `${anchored.author}:${computedFp}`;
      const pKey = `${parentRow.author}:${parentRow.fingerprint}`;
      const nextStack = new Set(stack);
      nextStack.add(selfKey);
      if (nextStack.has(pKey)) {
        return unconfirmed(entry, 'parent_unavailable', 'reply cycle', ownFields);
      }

      const parentRes = verifyOne(parentRow, nextStack);
      const parentOk = parentRes.status === 'confirmed' && parentRes.cid === pCid.cid;
      parentContext = {
        author: parentRow.author,
        atDid: parentRow.at_did,
        atUri: parentRow.at_uri,
        postId: parentRow.post_id,
        fingerprint: parentRow.fingerprint,
        cid: pCid.cid,
        version: parentRow.version,
        versionCount: parentRes.versionCount ?? (parentPost ? parentPost.version_count : null),
        headFingerprint: parentRes.headFingerprint ?? (parentPost ? parentPost.head_fingerprint : null),
        isHead: parentPost ? parentRow.fingerprint === parentPost.head_fingerprint : false,
        status: parentOk ? 'confirmed' : parentRes.status === 'confirmed' ? 'unconfirmed' : parentRes.status,
        reason: parentOk ? null : parentRes.status === 'confirmed' ? 'parent_cid_mismatch' : parentRes.reason,
        isLongForm: parentOk ? parentRes.isLongForm : false,
        text: parentOk ? parentRes.text : null,
        preview: parentOk ? parentRes.preview : null,
        body: parentOk ? parentRes.body : null,
        bodyCid: parentOk ? parentRes.bodyCid : null,
        content: parentOk ? parentRes.content : null,
      };
      if (!parentOk) {
        return unconfirmed(entry, 'parent_unavailable', `parent ${parentContext.status} (${parentContext.reason})`, {
          ...ownFields,
          parentContext,
        });
      }
      if (val.reply.selector !== undefined) {
        const s = val.reply.selector;
        selectorMatch = {
          ...findQuote(parentRes.content, s),
          source: parentRes.isLongForm ? 'body' : 'text',
        };
        if (!selectorMatch.matched) {
          return unconfirmed(entry, 'selector_mismatch', 'reply selector did not match parent body', {
            ...ownFields,
            parentContext,
            selectorMatch,
          });
        }
      }
    }

    return {
      status: 'confirmed',
      reason: null,
      detail: null,
      atUri: anchored.at_uri,
      author: anchored.author,
      atDid: anchored.at_did,
      postId: anchored.post_id,
      fingerprint: computedFp,
      cid: parsedRecCid.cid,
      version: anchored.version,
      versionCount: post.version_count,
      headFingerprint: post.head_fingerprint,
      isHead,
      isLongForm,
      text: val.text,
      preview,
      body,
      bodyBytes,
      bodyCid,
      bodySha256,
      content,
      figures,
      record: val,
      parentContext,
      selectorMatch,
    };
  }

  const entries = anchorLog.map((entry) => {
    try {
      return verifyOne(entry);
    } catch (err) {
      return unconfirmed(entry, 'verification_error', err.message);
    }
  });

  return { entries };
}
