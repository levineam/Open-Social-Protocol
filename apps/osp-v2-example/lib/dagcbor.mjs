import { createHash } from 'node:crypto';

export const CID_VERSION = 1;
export const DAG_CBOR_CODE = 0x71;
export const RAW_CODE = 0x55;
export const SHA2_256_CODE = 0x12;
export const SHA2_256_LENGTH = 32;
export const CBOR_TAG_CID = 42;

const BASE32_ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';
const MAX_UINT64 = (1n << 64n) - 1n;

function encodeHeader(major, value) {
  if (value < 0n || value > MAX_UINT64) {
    throw new RangeError(`CBOR argument out of uint64 range: ${value}`);
  }
  const prefix = major << 5;
  if (value < 24n) {
    return Uint8Array.of(prefix | Number(value));
  }
  if (value <= 0xffn) {
    return Uint8Array.of(prefix | 24, Number(value));
  }
  if (value <= 0xffffn) {
    const out = new Uint8Array(3);
    out[0] = prefix | 25;
    out[1] = Number((value >> 8n) & 0xffn);
    out[2] = Number(value & 0xffn);
    return out;
  }
  if (value <= 0xffffffffn) {
    const out = new Uint8Array(5);
    out[0] = prefix | 26;
    new DataView(out.buffer).setUint32(1, Number(value), false);
    return out;
  }
  const out = new Uint8Array(9);
  out[0] = prefix | 27;
  new DataView(out.buffer).setBigUint64(1, value, false);
  return out;
}

function isPlainObject(value) {
  if (typeof value !== 'object' || value === null) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function encodeInto(value, chunks) {
  if (value === null) {
    chunks.push(Uint8Array.of(0xf6));
    return;
  }
  if (value === false) {
    chunks.push(Uint8Array.of(0xf4));
    return;
  }
  if (value === true) {
    chunks.push(Uint8Array.of(0xf5));
    return;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || !Number.isInteger(value)) {
      throw new TypeError(`Unsupported non-integer number in DAG-CBOR: ${value}`);
    }
    if (!Number.isSafeInteger(value)) {
      throw new RangeError(`Unsafe integer in DAG-CBOR (use BigInt): ${value}`);
    }
    const big = BigInt(value);
    if (big >= 0n) {
      chunks.push(encodeHeader(0, big));
    } else {
      chunks.push(encodeHeader(1, -1n - big));
    }
    return;
  }
  if (typeof value === 'bigint') {
    if (value >= 0n) {
      chunks.push(encodeHeader(0, value));
    } else {
      chunks.push(encodeHeader(1, -1n - value));
    }
    return;
  }
  if (typeof value === 'string') {
    const bytes = Buffer.from(value, 'utf8');
    chunks.push(encodeHeader(3, BigInt(bytes.length)));
    chunks.push(bytes);
    return;
  }
  if (value instanceof Uint8Array) {
    chunks.push(encodeHeader(2, BigInt(value.length)));
    chunks.push(value);
    return;
  }
  if (Array.isArray(value)) {
    chunks.push(encodeHeader(4, BigInt(value.length)));
    for (let i = 0; i < value.length; i += 1) {
      encodeInto(value[i], chunks);
    }
    return;
  }
  if (isPlainObject(value)) {
    const keys = Object.keys(value);
    // AT Protocol / IPLD JSON link representation: { "$link": "<cid>" } encodes as
    // CBOR tag 42 wrapping a byte string of 0x00 || raw_cid_bytes.
    if (keys.length === 1 && keys[0] === '$link') {
      const parsed = parseAnyCid(value.$link);
      const tagged = new Uint8Array(1 + parsed.rawBytes.length);
      tagged[0] = 0x00;
      tagged.set(parsed.rawBytes, 1);
      chunks.push(encodeHeader(6, BigInt(CBOR_TAG_CID)));
      chunks.push(encodeHeader(2, BigInt(tagged.length)));
      chunks.push(tagged);
      return;
    }
    const entries = keys.map((key) => ({
      key,
      keyBytes: Buffer.from(key, 'utf8'),
    }));
    // Canonical DAG-CBOR map key order: shorter UTF-8 byte length first, then bytewise.
    entries.sort((a, b) => {
      if (a.keyBytes.length !== b.keyBytes.length) {
        return a.keyBytes.length - b.keyBytes.length;
      }
      return Buffer.compare(a.keyBytes, b.keyBytes);
    });
    chunks.push(encodeHeader(5, BigInt(entries.length)));
    for (const { key, keyBytes } of entries) {
      chunks.push(encodeHeader(3, BigInt(keyBytes.length)));
      chunks.push(keyBytes);
      encodeInto(value[key], chunks);
    }
    return;
  }
  throw new TypeError(`Unsupported value type in DAG-CBOR: ${typeof value}`);
}

/**
 * Encode a value using canonical DAG-CBOR (RFC 8949 / IPLD DAG-CBOR).
 * Supports maps (plain objects with string keys), IPLD CID links ({ "$link": "<cid>" }
 * encoded as CBOR tag 42), UTF-8 strings, unsigned and negative integers, byte strings
 * (Uint8Array), arrays, booleans, and null.
 */
export function encodeDagCbor(value) {
  const chunks = [];
  encodeInto(value, chunks);
  const buf = Buffer.concat(chunks);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

/**
 * Compute the 32-byte SHA-256 fingerprint of a record's canonical DAG-CBOR bytes.
 */
export function fingerprintBytes(record) {
  const encoded = encodeDagCbor(record);
  const digest = createHash('sha256').update(encoded).digest();
  return new Uint8Array(digest.buffer, digest.byteOffset, digest.byteLength);
}

/**
 * Compute the lowercase 64-character hex fingerprint of a record.
 */
export function fingerprintHex(record) {
  return Buffer.from(fingerprintBytes(record)).toString('hex');
}

/**
 * Encode bytes as lowercase RFC 4648 base32 without padding.
 */
export function encodeBase32Lower(bytes) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 0x1f];
      bits -= 5;
      value &= (1 << bits) - 1;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 0x1f];
  }
  return out;
}

/**
 * Decode lowercase RFC 4648 base32 without padding, rejecting non-canonical padding bits.
 */
export function decodeBase32Lower(str) {
  if (typeof str !== 'string' || str.length === 0) {
    throw new Error('Base32 string must be non-empty');
  }
  let bits = 0;
  let value = 0;
  const out = [];
  for (let i = 0; i < str.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(str[i]);
    if (idx === -1) {
      throw new Error(`Invalid base32 character "${str[i]}" at index ${i}`);
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
      value &= (1 << bits) - 1;
    }
  }
  if (bits >= 5 || value !== 0) {
    throw new Error('Non-canonical base32 padding bits');
  }
  return new Uint8Array(out);
}

function normalizeDigest(digest) {
  if (digest instanceof Uint8Array) {
    if (digest.length !== SHA2_256_LENGTH) {
      throw new Error(`Expected 32-byte SHA-256 digest, got ${digest.length} bytes`);
    }
    return digest;
  }
  if (typeof digest === 'string') {
    if (!/^[0-9a-f]{64}$/.test(digest)) {
      throw new Error(`Expected 64-char lowercase hex SHA-256 digest, got "${digest}"`);
    }
    const buf = Buffer.from(digest, 'hex');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  throw new TypeError('Digest must be a 32-byte Uint8Array or 64-char lowercase hex string');
}

function cidFromDigestAndCodec(digest, codec) {
  const bytes = normalizeDigest(digest);
  const cidBytes = new Uint8Array(4 + SHA2_256_LENGTH);
  cidBytes[0] = CID_VERSION;
  cidBytes[1] = codec;
  cidBytes[2] = SHA2_256_CODE;
  cidBytes[3] = SHA2_256_LENGTH;
  cidBytes.set(bytes, 4);
  return `b${encodeBase32Lower(cidBytes)}`;
}

/**
 * Build a canonical CIDv1 (dag-cbor 0x71, sha2-256 0x12) encoded in base32 lowercase
 * with the multibase "b" prefix from a 32-byte SHA-256 digest.
 */
export function cidFromFingerprint(digest) {
  return cidFromDigestAndCodec(digest, DAG_CBOR_CODE);
}

/**
 * Build the canonical CIDv1 (dag-cbor 0x71, sha2-256 0x12) for a record.
 */
export function cidForRecord(record) {
  return cidFromFingerprint(fingerprintBytes(record));
}

/**
 * Build a canonical CIDv1 (raw 0x55, sha2-256 0x12) encoded in base32 lowercase
 * with the multibase "b" prefix from a 32-byte SHA-256 digest (AT Protocol blob CID).
 */
export function blobCidFromDigest(digest) {
  return cidFromDigestAndCodec(digest, RAW_CODE);
}

/**
 * Compute the canonical AT Protocol blob CIDv1 (raw 0x55, sha2-256 0x12) for raw bytes.
 */
export function cidForBlob(bytes) {
  if (!(bytes instanceof Uint8Array)) {
    throw new TypeError('Blob content must be a Uint8Array');
  }
  const digest = createHash('sha256').update(bytes).digest();
  return blobCidFromDigest(new Uint8Array(digest.buffer, digest.byteOffset, digest.byteLength));
}

/**
 * Parse and validate a canonical base32-lowercase CIDv1 (dag-cbor 0x71 or raw 0x55,
 * sha2-256 0x12) string.
 */
export function parseAnyCid(cidString) {
  if (typeof cidString !== 'string' || !cidString.startsWith('b')) {
    throw new Error(`CID must be a base32 lowercase string with "b" prefix: ${cidString}`);
  }
  const cidBytes = decodeBase32Lower(cidString.slice(1));
  if (cidBytes.length !== 4 + SHA2_256_LENGTH) {
    throw new Error(`Expected 36-byte CIDv1 sha2-256, got ${cidBytes.length} bytes`);
  }
  if (cidBytes[0] !== CID_VERSION) {
    throw new Error(`Expected CIDv1 (0x01), got 0x${cidBytes[0].toString(16)}`);
  }
  const codec = cidBytes[1];
  if (codec !== DAG_CBOR_CODE && codec !== RAW_CODE) {
    throw new Error(
      `Expected dag-cbor (0x71) or raw (0x55) codec, got 0x${codec.toString(16)}`,
    );
  }
  if (cidBytes[2] !== SHA2_256_CODE || cidBytes[3] !== SHA2_256_LENGTH) {
    throw new Error(
      `Expected 32-byte sha2-256 multihash (0x12 0x20), got 0x${cidBytes[2].toString(16)} 0x${cidBytes[3].toString(16)}`,
    );
  }
  const digest = cidBytes.slice(4);
  const canonical = cidFromDigestAndCodec(digest, codec);
  if (canonical !== cidString) {
    throw new Error(`Non-canonical CID encoding: ${cidString}`);
  }
  const digestHex = Buffer.from(digest).toString('hex');
  return {
    cid: canonical,
    version: CID_VERSION,
    codec,
    hashCode: SHA2_256_CODE,
    rawBytes: cidBytes,
    digestBytes: digest,
    digestHex,
    fingerprintBytes: digest,
    fingerprintHex: digestHex,
  };
}

/**
 * Parse and validate a canonical base32-lowercase CIDv1 (dag-cbor, sha2-256) string,
 * returning its embedded 32-byte SHA-256 fingerprint.
 */
export function parseCid(cidString) {
  const parsed = parseAnyCid(cidString);
  if (parsed.codec !== DAG_CBOR_CODE) {
    throw new Error(`Expected dag-cbor codec (0x71), got 0x${parsed.codec.toString(16)}`);
  }
  return parsed;
}

/**
 * Parse and validate a canonical base32-lowercase AT blob CIDv1 (raw 0x55, sha2-256).
 */
export function parseBlobCid(cidString) {
  const parsed = parseAnyCid(cidString);
  if (parsed.codec !== RAW_CODE) {
    throw new Error(`Expected raw codec (0x55), got 0x${parsed.codec.toString(16)}`);
  }
  return parsed;
}
