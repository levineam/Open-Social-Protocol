import { Arrays, Protobuf, Storage, System, chain } from "@koinos/sdk-as";
import { osp_core } from "./proto/osp_core";

const ACCOUNTS_SPACE_ID: u32 = 1;
const VERSIONS_SPACE_ID: u32 = 2;
const POSTS_SPACE_ID: u32 = 3;
const SEQUENCES_SPACE_ID: u32 = 4;

const SYSTEM_BUFFER_SIZE: u32 = 4096;
const ADDRESS_BYTES: i32 = 25;
const MAX_DID_BYTES: i32 = 256;
const MAX_URI_BYTES: i32 = 512;
const FINGERPRINT_BYTES: i32 = 32;
const MAX_APP_KEYS: i32 = 16;
const MAX_APP_KEY_TTL_MS: u64 = 365 * 24 * 60 * 60 * 1000;

function makeAuthorKey(author: Uint8Array, id: Uint8Array): Uint8Array {
  const key = new Uint8Array(1 + author.length + id.length);
  key[0] = <u8>author.length;
  key.set(author, 1);
  key.set(id, 1 + author.length);
  return key;
}

function bytesOrEmpty(val: Uint8Array | null): Uint8Array {
  return val !== null ? val : new Uint8Array(0);
}

function stringOrEmpty(val: string | null): string {
  return val !== null ? val : "";
}

function getBlockHeight(headInfo: chain.head_info): u64 {
  return headInfo.head_topology !== null ? headInfo.head_topology!.height : 0;
}

function validateDid(atDid: string): void {
  const byteLen = String.UTF8.byteLength(atDid);
  if (byteLen == 0 || byteLen > MAX_DID_BYTES) {
    System.revert("osp: bad length");
    return;
  }
  if (!atDid.startsWith("did:") || byteLen <= 4) {
    System.revert("osp: bad did");
    return;
  }
}

function validateUri(atUri: string): void {
  const byteLen = String.UTF8.byteLength(atUri);
  if (byteLen == 0 || byteLen > MAX_URI_BYTES) {
    System.revert("osp: bad length");
    return;
  }
  if (!atUri.startsWith("at://") || byteLen <= 5) {
    System.revert("osp: bad uri");
    return;
  }
}

function requireAuthority(account: Uint8Array): void {
  if (!System.checkAccountAuthority(account)) {
    System.revert("osp: unauthorized");
  }
}

export class OspCore {
  private accounts: Storage.Map<Uint8Array, osp_core.account_record>;
  private versions: Storage.Map<Uint8Array, osp_core.version_entry>;
  private posts: Storage.Map<Uint8Array, osp_core.post_record>;
  private sequences: Storage.Map<Uint8Array, osp_core.sequence_record>;

  constructor() {
    if (System.getSystemBufferSize() < SYSTEM_BUFFER_SIZE) {
      System.setSystemBufferSize(SYSTEM_BUFFER_SIZE);
    }

    const contractId = System.getContractId();
    this.accounts = new Storage.Map<Uint8Array, osp_core.account_record>(
      contractId,
      ACCOUNTS_SPACE_ID,
      osp_core.account_record.decode,
      osp_core.account_record.encode,
      null,
    );
    this.versions = new Storage.Map<Uint8Array, osp_core.version_entry>(
      contractId,
      VERSIONS_SPACE_ID,
      osp_core.version_entry.decode,
      osp_core.version_entry.encode,
      null,
    );
    this.posts = new Storage.Map<Uint8Array, osp_core.post_record>(
      contractId,
      POSTS_SPACE_ID,
      osp_core.post_record.decode,
      osp_core.post_record.encode,
      null,
    );
    this.sequences = new Storage.Map<Uint8Array, osp_core.sequence_record>(
      contractId,
      SEQUENCES_SPACE_ID,
      osp_core.sequence_record.decode,
      osp_core.sequence_record.encode,
      () => new osp_core.sequence_record(0),
    );
  }

  register(args: osp_core.register_arguments): osp_core.register_result {
    const account = bytesOrEmpty(args.account);
    const atDid = stringOrEmpty(args.at_did);

    if (account.length != ADDRESS_BYTES) {
      System.revert("osp: bad length");
      return new osp_core.register_result();
    }
    validateDid(atDid);
    requireAuthority(account);

    if (this.accounts.has(account)) {
      System.revert("osp: already registered");
      return new osp_core.register_result();
    }

    const registeredAt = System.getHeadInfo().head_block_time;
    const record = new osp_core.account_record(account, atDid, registeredAt, []);
    this.accounts.put(account, record);

    const event = new osp_core.account_registered_event(account, atDid, registeredAt);
    System.event(
      "opensocial.account_registered",
      Protobuf.encode(event, osp_core.account_registered_event.encode),
      [account],
    );

    return new osp_core.register_result();
  }

  add_app_key(args: osp_core.add_app_key_arguments): osp_core.add_app_key_result {
    const account = bytesOrEmpty(args.account);
    const appKey = bytesOrEmpty(args.app_key);
    const expiresAt = args.expires_at;

    if (account.length != ADDRESS_BYTES || appKey.length != ADDRESS_BYTES) {
      System.revert("osp: bad length");
      return new osp_core.add_app_key_result();
    }
    if (Arrays.equal(account, appKey)) {
      System.revert("osp: app key equals account");
      return new osp_core.add_app_key_result();
    }
    requireAuthority(account);

    const record = this.accounts.get(account);
    if (record === null) {
      System.revert("osp: not registered");
      return new osp_core.add_app_key_result();
    }

    const now = System.getHeadInfo().head_block_time;
    if (expiresAt <= now || expiresAt - now > MAX_APP_KEY_TTL_MS) {
      System.revert("osp: bad expiry");
      return new osp_core.add_app_key_result();
    }

    let replaced = false;
    for (let i = 0; i < record.app_keys.length; i++) {
      if (Arrays.equal(bytesOrEmpty(record.app_keys[i].app_key), appKey)) {
        record.app_keys[i].expires_at = expiresAt;
        replaced = true;
        break;
      }
    }

    if (!replaced) {
      if (record.app_keys.length >= MAX_APP_KEYS) {
        System.revert("osp: too many app keys");
        return new osp_core.add_app_key_result();
      }
      record.app_keys.push(new osp_core.app_key_entry(appKey, expiresAt));
    }

    this.accounts.put(account, record);

    const event = new osp_core.app_key_added_event(account, appKey, expiresAt);
    System.event(
      "opensocial.app_key_added",
      Protobuf.encode(event, osp_core.app_key_added_event.encode),
      [account, appKey],
    );

    return new osp_core.add_app_key_result();
  }

  revoke_app_key(args: osp_core.revoke_app_key_arguments): osp_core.revoke_app_key_result {
    const account = bytesOrEmpty(args.account);
    const appKey = bytesOrEmpty(args.app_key);

    if (account.length != ADDRESS_BYTES || appKey.length != ADDRESS_BYTES) {
      System.revert("osp: bad length");
      return new osp_core.revoke_app_key_result();
    }
    requireAuthority(account);

    const record = this.accounts.get(account);
    if (record === null) {
      System.revert("osp: not registered");
      return new osp_core.revoke_app_key_result();
    }

    let foundIdx: i32 = -1;
    for (let i = 0; i < record.app_keys.length; i++) {
      if (Arrays.equal(bytesOrEmpty(record.app_keys[i].app_key), appKey)) {
        foundIdx = i;
        break;
      }
    }

    if (foundIdx < 0) {
      System.revert("osp: app key not found");
      return new osp_core.revoke_app_key_result();
    }

    record.app_keys.splice(foundIdx, 1);
    this.accounts.put(account, record);

    const event = new osp_core.app_key_revoked_event(account, appKey);
    System.event(
      "opensocial.app_key_revoked",
      Protobuf.encode(event, osp_core.app_key_revoked_event.encode),
      [account, appKey],
    );

    return new osp_core.revoke_app_key_result();
  }

  anchor_version(args: osp_core.anchor_version_arguments): osp_core.anchor_version_result {
    const author = bytesOrEmpty(args.author);
    const signer = bytesOrEmpty(args.signer);
    const atUri = stringOrEmpty(args.at_uri);
    const fingerprint = bytesOrEmpty(args.fingerprint);
    const previousFingerprint = bytesOrEmpty(args.previous_fingerprint);
    const parentAuthor = bytesOrEmpty(args.parent_author);
    const parentPostId = bytesOrEmpty(args.parent_post_id);
    const parentFingerprint = bytesOrEmpty(args.parent_fingerprint);

    if (author.length != ADDRESS_BYTES || signer.length != ADDRESS_BYTES) {
      System.revert("osp: bad length");
      return new osp_core.anchor_version_result();
    }
    validateUri(atUri);
    if (fingerprint.length != FINGERPRINT_BYTES) {
      System.revert("osp: bad length");
      return new osp_core.anchor_version_result();
    }
    if (previousFingerprint.length != 0 && previousFingerprint.length != FINGERPRINT_BYTES) {
      System.revert("osp: bad length");
      return new osp_core.anchor_version_result();
    }

    const hasParentAuthor = parentAuthor.length > 0;
    const hasParentPostId = parentPostId.length > 0;
    const hasParentFingerprint = parentFingerprint.length > 0;
    const anyParent = hasParentAuthor || hasParentPostId || hasParentFingerprint;
    const allParent = hasParentAuthor && hasParentPostId && hasParentFingerprint;
    if (anyParent && !allParent) {
      System.revert("osp: parent mismatch");
      return new osp_core.anchor_version_result();
    }
    if (
      allParent &&
      (parentAuthor.length != ADDRESS_BYTES ||
        parentPostId.length != FINGERPRINT_BYTES ||
        parentFingerprint.length != FINGERPRINT_BYTES)
    ) {
      System.revert("osp: bad length");
      return new osp_core.anchor_version_result();
    }

    const authorAccount = this.accounts.get(author);
    if (authorAccount === null) {
      System.revert("osp: not registered");
      return new osp_core.anchor_version_result();
    }

    const headInfo = System.getHeadInfo();
    const blockTime = headInfo.head_block_time;
    const blockHeight = getBlockHeight(headInfo);

    const isAuthorSigner = Arrays.equal(signer, author);
    if (isAuthorSigner) {
      requireAuthority(author);
    } else {
      let keyEntry: osp_core.app_key_entry | null = null;
      for (let i = 0; i < authorAccount.app_keys.length; i++) {
        if (Arrays.equal(bytesOrEmpty(authorAccount.app_keys[i].app_key), signer)) {
          keyEntry = authorAccount.app_keys[i];
          break;
        }
      }
      if (keyEntry === null) {
        System.revert("osp: unauthorized");
        return new osp_core.anchor_version_result();
      }
      if (keyEntry.expires_at <= blockTime) {
        System.revert("osp: app key expired");
        return new osp_core.anchor_version_result();
      }
      requireAuthority(signer);
    }

    const authorDid = stringOrEmpty(authorAccount.at_did);
    if (!atUri.startsWith("at://" + authorDid + "/")) {
      System.revert("osp: uri not author repo");
      return new osp_core.anchor_version_result();
    }

    const versionKey = makeAuthorKey(author, fingerprint);
    const existing = this.versions.get(versionKey);
    if (existing !== null) {
      const same =
        Arrays.equal(bytesOrEmpty(existing.author), author) &&
        Arrays.equal(bytesOrEmpty(existing.signer), signer) &&
        stringOrEmpty(existing.at_uri) == atUri &&
        Arrays.equal(bytesOrEmpty(existing.previous_fingerprint), previousFingerprint) &&
        Arrays.equal(bytesOrEmpty(existing.parent_author), parentAuthor) &&
        Arrays.equal(bytesOrEmpty(existing.parent_post_id), parentPostId) &&
        Arrays.equal(bytesOrEmpty(existing.parent_fingerprint), parentFingerprint);

      if (!same) {
        System.revert("osp: fingerprint exists");
        return new osp_core.anchor_version_result();
      }
      return new osp_core.anchor_version_result(existing);
    }

    let postId: Uint8Array = fingerprint;
    let versionNumber: u64 = 1;

    if (previousFingerprint.length > 0) {
      const prev = this.versions.get(makeAuthorKey(author, previousFingerprint));
      if (prev === null) {
        System.revert("osp: previous not found");
        return new osp_core.anchor_version_result();
      }
      if (!Arrays.equal(bytesOrEmpty(prev.author), author)) {
        System.revert("osp: author mismatch");
        return new osp_core.anchor_version_result();
      }

      const prevPostId = bytesOrEmpty(prev.post_id);
      const post = this.posts.get(makeAuthorKey(author, prevPostId));
      if (post === null || !Arrays.equal(bytesOrEmpty(post.head_fingerprint), previousFingerprint)) {
        System.revert("osp: previous not head");
        return new osp_core.anchor_version_result();
      }

      postId = prevPostId;
      versionNumber = post.version_count + 1;
    }

    if (allParent) {
      const parentVer = this.versions.get(makeAuthorKey(parentAuthor, parentFingerprint));
      if (parentVer === null) {
        System.revert("osp: parent not found");
        return new osp_core.anchor_version_result();
      }
      if (!Arrays.equal(bytesOrEmpty(parentVer.post_id), parentPostId)) {
        System.revert("osp: parent mismatch");
        return new osp_core.anchor_version_result();
      }
    }

    const seqRecord = this.sequences.get(author)!;
    const nextSeq: u64 = seqRecord.value + 1;
    seqRecord.value = nextSeq;
    this.sequences.put(author, seqRecord);

    const entry = new osp_core.version_entry(
      author,
      signer,
      atUri,
      fingerprint,
      previousFingerprint,
      postId,
      versionNumber,
      parentPostId,
      parentFingerprint,
      authorDid,
      blockHeight,
      blockTime,
      nextSeq,
      parentAuthor,
    );

    this.versions.put(versionKey, entry);
    this.posts.put(
      makeAuthorKey(author, postId),
      new osp_core.post_record(postId, fingerprint, versionNumber),
    );

    const impacted: Uint8Array[] = isAuthorSigner ? [author] : [author, signer];
    const event = new osp_core.version_anchored_event(entry);
    System.event(
      "opensocial.version_anchored",
      Protobuf.encode(event, osp_core.version_anchored_event.encode),
      impacted,
    );

    return new osp_core.anchor_version_result(entry);
  }

  get_account(args: osp_core.get_account_arguments): osp_core.get_account_result {
    const account = bytesOrEmpty(args.account);
    if (account.length != ADDRESS_BYTES) {
      return new osp_core.get_account_result(null);
    }
    return new osp_core.get_account_result(this.accounts.get(account));
  }

  get_version(args: osp_core.get_version_arguments): osp_core.get_version_result {
    const author = bytesOrEmpty(args.author);
    const fingerprint = bytesOrEmpty(args.fingerprint);
    if (author.length != ADDRESS_BYTES || fingerprint.length != FINGERPRINT_BYTES) {
      return new osp_core.get_version_result(null);
    }
    return new osp_core.get_version_result(this.versions.get(makeAuthorKey(author, fingerprint)));
  }

  get_post(args: osp_core.get_post_arguments): osp_core.get_post_result {
    const author = bytesOrEmpty(args.author);
    const postId = bytesOrEmpty(args.post_id);
    if (author.length != ADDRESS_BYTES || postId.length != FINGERPRINT_BYTES) {
      return new osp_core.get_post_result(null);
    }
    return new osp_core.get_post_result(this.posts.get(makeAuthorKey(author, postId)));
  }
}
