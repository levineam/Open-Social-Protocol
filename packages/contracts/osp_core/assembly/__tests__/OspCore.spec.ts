// Unit tests for the OSP v2 core contract (as-pect 8 + Koinos mock VM).
//
// Conventions: as-pect 8 cannot reflect generated protobuf classes, so every
// assertion is on primitives; byte fields are compared with Arrays.equal.
import { Arrays, Base58, MockVM, Protobuf, authority, chain, common } from "@koinos/sdk-as";
import { OspCore } from "../OspCore";
import { osp_core } from "../proto/osp_core";

const CONTRACT_ID = Base58.decode("1DQzuCcTKacbs9GGScFTU1Hc8BsyARTPqe");
const FOREIGN_CONTRACT = Base58.decode("155456789ABCDEFGHJKLMNPQRSTUVWXYZ5");
const ALICE = Base58.decode("19GYjDBff2525q22833v32165213245678");
const ALICE_ALT = Base58.decode("133456789ABCDEFGHJKLMNPQRSTUVWXYZ3");
const BOB = Base58.decode("1723456789ABCDEFGHJKLMNPQRSTUVWXYZ");
const APP_KEY_1 = Base58.decode("123456789ABCDEFGHJKLMNPQRSTUVWXYZ1");
const APP_KEY_2 = Base58.decode("123456789ABCDEFGHJKLMNPQRSTUVWXYZ2");

const ALICE_DID = "did:plc:alice1234567890";
const BOB_DID = "did:plc:bob0987654321";

const BASE_TIME: u64 = 1_700_000_000_000;
const DAY_MS: u64 = 24 * 60 * 60 * 1000;
const MAX_TTL_MS: u64 = 365 * DAY_MS;

let _contract: OspCore | null = null;
function c(): OspCore {
  return _contract!;
}
let pendingAccount: Uint8Array = new Uint8Array(0);
let pendingSigner: Uint8Array = new Uint8Array(0);
let pendingKey: Uint8Array = new Uint8Array(0);
let pendingDid: string = "";
let pendingUri: string = "";
let pendingExpiry: u64 = 0;
let pendingFp: Uint8Array = new Uint8Array(0);
let pendingPrevFp: Uint8Array = new Uint8Array(0);
let pendingParentAuthor: Uint8Array = new Uint8Array(0);
let pendingParentPostId: Uint8Array = new Uint8Array(0);
let pendingParentFp: Uint8Array = new Uint8Array(0);

function makeBytes(length: i32, seed: u8): Uint8Array {
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    out[i] = <u8>((seed + i) & 0xff);
  }
  return out;
}

function makeFp(seed: u8): Uint8Array {
  return makeBytes(32, seed);
}

function findAppKey(
  keys: osp_core.app_key_entry[],
  target: Uint8Array,
): osp_core.app_key_entry | null {
  for (let i = 0; i < keys.length; i++) {
    if (keys[i].app_key != null && Arrays.equal(keys[i].app_key!, target)) {
      return keys[i];
    }
  }
  return null;
}

function repeatChar(ch: string, count: i32): string {
  let out = "";
  for (let i = 0; i < count; i++) {
    out += ch;
  }
  return out;
}

function lastError(): string {
  const msg = MockVM.getErrorMessage();
  return msg == null ? "" : msg!.toString();
}

function expectBytes(actual: Uint8Array | null, expected: Uint8Array): void {
  expect(actual != null && Arrays.equal(actual!, expected)).toBe(true);
}

function expectString(actual: string | null, expected: string): void {
  expect(actual != null).toBe(true);
  expect(actual!).toBe(expected);
}

function setHead(height: u64, time: u64): void {
  const headInfo = new chain.head_info();
  headInfo.head_block_time = time;
  headInfo.head_topology = new common.block_topology(new Uint8Array(0), height, new Uint8Array(0));
  MockVM.setHeadInfo(headInfo);
}

function allowAccounts(accounts: Uint8Array[]): void {
  const auths: MockVM.MockAuthority[] = [];
  for (let i = 0; i < accounts.length; i++) {
    auths.push(
      new MockVM.MockAuthority(authority.authorization_type.contract_call, accounts[i], true),
    );
  }
  MockVM.setAuthorities(auths);
}

function setupVm(height: u64 = 100, time: u64 = BASE_TIME): void {
  MockVM.reset();
  MockVM.setContractId(CONTRACT_ID);
  MockVM.setEntryPoint(0);
  MockVM.setContractArguments(new Uint8Array(0));
  MockVM.setContractMetadata(new chain.contract_metadata_object());
  MockVM.setCaller(new chain.caller_data(new Uint8Array(0), chain.privilege.user_mode));
  setHead(height, time);
  MockVM.setAuthorities([]);
  MockVM.commitTransaction();
  _contract = new OspCore();
}

function registerAlice(time: u64 = BASE_TIME): void {
  setHead(100, time);
  allowAccounts([ALICE]);
  c().register(new osp_core.register_arguments(ALICE, ALICE_DID));
  MockVM.commitTransaction();
}

function registerBob(time: u64 = BASE_TIME): void {
  setHead(100, time);
  allowAccounts([BOB]);
  c().register(new osp_core.register_arguments(BOB, BOB_DID));
  MockVM.commitTransaction();
}

describe("OspCore", () => {
  beforeEach(() => {
    setupVm();
  });

  describe("register", () => {
    it("registers an account, stores record, and emits opensocial.account_registered", () => {
      allowAccounts([ALICE]);
      c().register(new osp_core.register_arguments(ALICE, ALICE_DID));

      const res = c().get_account(new osp_core.get_account_arguments(ALICE));
      expect(res.value == null).toBe(false);
      expectBytes(res.value!.account, ALICE);
      expectString(res.value!.at_did, ALICE_DID);
      expect(res.value!.registered_at).toBe(BASE_TIME);
      expect(res.value!.app_keys.length).toBe(0);

      const events = MockVM.getEvents();
      expect(events.length).toBe(1);
      expect(events[0].name).toBe("opensocial.account_registered");
      expect(events[0].impacted.length).toBe(1);
      expectBytes(events[0].impacted[0], ALICE);

      const decoded = Protobuf.decode<osp_core.account_registered_event>(
        events[0].data,
        osp_core.account_registered_event.decode,
      );
      expectBytes(decoded.account, ALICE);
      expectString(decoded.at_did, ALICE_DID);
      expect(decoded.registered_at).toBe(BASE_TIME);
    });

    it("fails when registering the same account twice", () => {
      registerAlice();
      allowAccounts([ALICE]);

      expect(() => {
        c().register(new osp_core.register_arguments(ALICE, "did:plc:other"));
      }).toThrow();
      expect(lastError()).toBe("osp: already registered");
    });

    it("fails when registering without account authority", () => {
      allowAccounts([BOB]);

      expect(() => {
        c().register(new osp_core.register_arguments(ALICE, ALICE_DID));
      }).toThrow();
      expect(lastError()).toBe("osp: unauthorized");
    });

    it("rejects empty, oversized, or malformed at_did values", () => {
      allowAccounts([ALICE]);

      pendingDid = "";
      expect(() => {
        c().register(new osp_core.register_arguments(ALICE, pendingDid));
      }).toThrow();
      expect(lastError()).toBe("osp: bad length");

      pendingDid = "did:plc:" + repeatChar("a", 249); // 257 bytes
      expect(() => {
        c().register(new osp_core.register_arguments(ALICE, pendingDid));
      }).toThrow();
      expect(lastError()).toBe("osp: bad length");

      pendingDid = "https://example.com";
      expect(() => {
        c().register(new osp_core.register_arguments(ALICE, pendingDid));
      }).toThrow();
      expect(lastError()).toBe("osp: bad did");

      pendingDid = "did:";
      expect(() => {
        c().register(new osp_core.register_arguments(ALICE, pendingDid));
      }).toThrow();
      expect(lastError()).toBe("osp: bad did");

      // Multi-byte UTF-8 exceeding 256 bytes even though UTF-16 code unit length < 256
      pendingDid = "did:plc:" + repeatChar("é", 125); // 8 + 250 = 258 UTF-8 bytes
      expect(() => {
        c().register(new osp_core.register_arguments(ALICE, pendingDid));
      }).toThrow();
      expect(lastError()).toBe("osp: bad length");

      // Exact 256-byte DID succeeds
      pendingDid = "did:plc:" + repeatChar("a", 248);
      c().register(new osp_core.register_arguments(ALICE, pendingDid));
      const stored = c().get_account(new osp_core.get_account_arguments(ALICE));
      expectString(stored.value!.at_did, pendingDid);
    });
  });

  describe("app keys", () => {
    it("adds, replaces, and revokes an app key with events and impacted addresses", () => {
      registerAlice();
      allowAccounts([ALICE]);

      const exp1 = BASE_TIME + 7 * DAY_MS;
      c().add_app_key(new osp_core.add_app_key_arguments(ALICE, APP_KEY_1, exp1));

      let acct = c().get_account(new osp_core.get_account_arguments(ALICE)).value!;
      expect(acct.app_keys.length).toBe(1);
      expectBytes(acct.app_keys[0].app_key, APP_KEY_1);
      expect(acct.app_keys[0].expires_at).toBe(exp1);

      // Replace existing key updates expiry without adding duplicate
      const exp2 = BASE_TIME + 30 * DAY_MS;
      c().add_app_key(new osp_core.add_app_key_arguments(ALICE, APP_KEY_1, exp2));

      acct = c().get_account(new osp_core.get_account_arguments(ALICE)).value!;
      expect(acct.app_keys.length).toBe(1);
      expect(acct.app_keys[0].expires_at).toBe(exp2);

      // Revoke removes key
      c().revoke_app_key(new osp_core.revoke_app_key_arguments(ALICE, APP_KEY_1));
      acct = c().get_account(new osp_core.get_account_arguments(ALICE)).value!;
      expect(acct.app_keys.length).toBe(0);

      const events = MockVM.getEvents();
      expect(events.length).toBe(4); // register, add, replace, revoke
      expect(events[1].name).toBe("opensocial.app_key_added");
      expect(events[1].impacted.length).toBe(2);
      expectBytes(events[1].impacted[0], ALICE);
      expectBytes(events[1].impacted[1], APP_KEY_1);

      const addedEv = Protobuf.decode<osp_core.app_key_added_event>(
        events[2].data,
        osp_core.app_key_added_event.decode,
      );
      expect(addedEv.expires_at).toBe(exp2);

      expect(events[3].name).toBe("opensocial.app_key_revoked");
      expect(events[3].impacted.length).toBe(2);
      expectBytes(events[3].impacted[0], ALICE);
      expectBytes(events[3].impacted[1], APP_KEY_1);

      const revokedEv = Protobuf.decode<osp_core.app_key_revoked_event>(
        events[3].data,
        osp_core.app_key_revoked_event.decode,
      );
      expectBytes(revokedEv.account, ALICE);
      expectBytes(revokedEv.app_key, APP_KEY_1);
    });

    it("fails to revoke an app key that is not present", () => {
      registerAlice();
      allowAccounts([ALICE]);

      expect(() => {
        c().revoke_app_key(new osp_core.revoke_app_key_arguments(ALICE, APP_KEY_1));
      }).toThrow();
      expect(lastError()).toBe("osp: app key not found");
    });

    it("fails when app_key equals account", () => {
      registerAlice();
      allowAccounts([ALICE]);

      expect(() => {
        c().add_app_key(
          new osp_core.add_app_key_arguments(ALICE, ALICE, BASE_TIME + DAY_MS),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: app key equals account");
    });

    it("rejects expires_at in the past, equal to now, or >365 days ahead, and accepts exactly 365 days", () => {
      registerAlice();
      allowAccounts([ALICE]);

      pendingExpiry = BASE_TIME - 1;
      expect(() => {
        c().add_app_key(new osp_core.add_app_key_arguments(ALICE, APP_KEY_1, pendingExpiry));
      }).toThrow();
      expect(lastError()).toBe("osp: bad expiry");

      pendingExpiry = BASE_TIME;
      expect(() => {
        c().add_app_key(new osp_core.add_app_key_arguments(ALICE, APP_KEY_1, pendingExpiry));
      }).toThrow();
      expect(lastError()).toBe("osp: bad expiry");

      pendingExpiry = BASE_TIME + MAX_TTL_MS + 1;
      expect(() => {
        c().add_app_key(new osp_core.add_app_key_arguments(ALICE, APP_KEY_1, pendingExpiry));
      }).toThrow();
      expect(lastError()).toBe("osp: bad expiry");

      // Exactly 365 days ahead succeeds
      pendingExpiry = BASE_TIME + MAX_TTL_MS;
      c().add_app_key(new osp_core.add_app_key_arguments(ALICE, APP_KEY_1, pendingExpiry));
      const acct = c().get_account(new osp_core.get_account_arguments(ALICE)).value!;
      expect(acct.app_keys.length).toBe(1);
      expect(acct.app_keys[0].expires_at).toBe(pendingExpiry);
    });

    it("allows up to 16 app keys, rejects 17th even if some expired, and allows replacing or adding after revoke", () => {
      registerAlice();
      allowAccounts([ALICE]);

      for (let i: u8 = 1; i <= 16; i++) {
        const key = makeBytes(25, i);
        c().add_app_key(new osp_core.add_app_key_arguments(ALICE, key, BASE_TIME + DAY_MS));
      }
      MockVM.commitTransaction();

      // Advance time past expiry: expired keys still count toward the 16 limit
      setHead(200, BASE_TIME + 2 * DAY_MS);
      pendingKey = makeBytes(25, 17);
      expect(() => {
        c().add_app_key(
          new osp_core.add_app_key_arguments(ALICE, pendingKey, BASE_TIME + 10 * DAY_MS),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: too many app keys");

      // Replacing an existing key still succeeds at 16 keys
      const key1 = makeBytes(25, 1);
      const extendedExpiry = BASE_TIME + 10 * DAY_MS;
      c().add_app_key(
        new osp_core.add_app_key_arguments(ALICE, key1, extendedExpiry),
      );
      MockVM.commitTransaction();

      let acct = c().get_account(new osp_core.get_account_arguments(ALICE)).value!;
      expect(acct.app_keys.length).toBe(16);
      const replacedEntry = findAppKey(acct.app_keys, key1);
      expect(replacedEntry == null).toBe(false);
      expect(replacedEntry!.expires_at).toBe(extendedExpiry);

      // Replaced key still authorizes an anchor after its original expiry (BASE_TIME + DAY_MS)
      allowAccounts([key1]);
      const anchorAfterOriginalExpiry = c().anchor_version(
        new osp_core.anchor_version_arguments(
          ALICE,
          key1,
          "at://" + ALICE_DID + "/app.bsky.feed.post/replaced-cap",
          makeFp(91),
        ),
      ).value!;
      MockVM.commitTransaction();
      expectBytes(anchorAfterOriginalExpiry.author, ALICE);
      expectBytes(anchorAfterOriginalExpiry.signer, key1);

      // Revoking one frees a slot for the 17th key
      allowAccounts([ALICE]);
      c().revoke_app_key(new osp_core.revoke_app_key_arguments(ALICE, key1));
      c().add_app_key(
        new osp_core.add_app_key_arguments(ALICE, pendingKey, extendedExpiry),
      );
      acct = c().get_account(new osp_core.get_account_arguments(ALICE)).value!;
      expect(acct.app_keys.length).toBe(16);
      expect(findAppKey(acct.app_keys, key1) == null).toBe(true);
      const insertedEntry = findAppKey(acct.app_keys, pendingKey);
      expect(insertedEntry == null).toBe(false);
      expect(insertedEntry!.expires_at).toBe(extendedExpiry);
    });

    it("rejects undersized and oversized app keys", () => {
      registerAlice();
      allowAccounts([ALICE]);

      pendingKey = new Uint8Array(0);
      expect(() => {
        c().add_app_key(
          new osp_core.add_app_key_arguments(ALICE, pendingKey, BASE_TIME + DAY_MS),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: bad length");

      pendingKey = makeBytes(24, 1);
      expect(() => {
        c().add_app_key(
          new osp_core.add_app_key_arguments(ALICE, pendingKey, BASE_TIME + DAY_MS),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: bad length");

      pendingKey = makeBytes(26, 1);
      expect(() => {
        c().add_app_key(
          new osp_core.add_app_key_arguments(ALICE, pendingKey, BASE_TIME + DAY_MS),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: bad length");

      pendingKey = makeBytes(500, 1);
      expect(() => {
        c().add_app_key(
          new osp_core.add_app_key_arguments(ALICE, pendingKey, BASE_TIME + DAY_MS),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: bad length");

      pendingKey = makeBytes(24, 2);
      expect(() => {
        c().revoke_app_key(new osp_core.revoke_app_key_arguments(ALICE, pendingKey));
      }).toThrow();
      expect(lastError()).toBe("osp: bad length");

      pendingKey = makeBytes(26, 2);
      expect(() => {
        c().revoke_app_key(new osp_core.revoke_app_key_arguments(ALICE, pendingKey));
      }).toThrow();
      expect(lastError()).toBe("osp: bad length");
    });

    it("at 16-key maximum, get_account returns full record, anchoring works, and revoke works", () => {
      const maxDid = "did:plc:" + repeatChar("m", 248); // 256 bytes
      allowAccounts([ALICE]);
      c().register(new osp_core.register_arguments(ALICE, maxDid));

      const expiry = BASE_TIME + 7 * DAY_MS;
      for (let i: u8 = 1; i <= 16; i++) {
        c().add_app_key(
          new osp_core.add_app_key_arguments(ALICE, makeBytes(25, i), expiry + <u64>i),
        );
      }
      MockVM.commitTransaction();

      // get_account returns full record with all 16 keys intact
      const fullAcct = c().get_account(new osp_core.get_account_arguments(ALICE)).value!;
      expectBytes(fullAcct.account, ALICE);
      expectString(fullAcct.at_did, maxDid);
      expect(fullAcct.app_keys.length).toBe(16);
      for (let i: u8 = 1; i <= 16; i++) {
        const entry = findAppKey(fullAcct.app_keys, makeBytes(25, i));
        expect(entry == null).toBe(false);
        expect(entry!.expires_at).toBe(expiry + <u64>i);
      }

      // Anchoring by one of the 16 keys succeeds
      const key16 = makeBytes(25, 16);
      allowAccounts([key16]);
      const fp = makeFp(92);
      const anchored = c().anchor_version(
        new osp_core.anchor_version_arguments(
          ALICE,
          key16,
          "at://" + maxDid + "/app.bsky.feed.post/max-keys-1",
          fp,
        ),
      ).value!;
      MockVM.commitTransaction();
      expectBytes(anchored.author, ALICE);
      expectBytes(anchored.signer, key16);
      expectBytes(anchored.fingerprint, fp);

      // Revoking one of the 16 keys succeeds
      allowAccounts([ALICE]);
      c().revoke_app_key(new osp_core.revoke_app_key_arguments(ALICE, key16));
      const afterRevoke = c().get_account(new osp_core.get_account_arguments(ALICE)).value!;
      expect(afterRevoke.app_keys.length).toBe(15);
      expect(findAppKey(afterRevoke.app_keys, key16) == null).toBe(true);
    });

    it("rejects unauthorized or unregistered add_app_key and revoke_app_key calls", () => {
      // Unregistered account
      allowAccounts([ALICE]);
      expect(() => {
        c().add_app_key(
          new osp_core.add_app_key_arguments(ALICE, APP_KEY_1, BASE_TIME + DAY_MS),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: not registered");

      expect(() => {
        c().revoke_app_key(new osp_core.revoke_app_key_arguments(ALICE, APP_KEY_1));
      }).toThrow();
      expect(lastError()).toBe("osp: not registered");

      // Registered account, missing authority
      registerAlice();
      allowAccounts([BOB]);
      expect(() => {
        c().add_app_key(
          new osp_core.add_app_key_arguments(ALICE, APP_KEY_1, BASE_TIME + DAY_MS),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: unauthorized");

      expect(() => {
        c().revoke_app_key(new osp_core.revoke_app_key_arguments(ALICE, APP_KEY_1));
      }).toThrow();
      expect(lastError()).toBe("osp: unauthorized");
    });
  });

  describe("anchor_version", () => {
    it("anchors a new post by the author and records at_did, block metadata, post state, and sequence", () => {
      registerAlice();
      setHead(500, BASE_TIME + 1000);
      allowAccounts([ALICE]);

      const fp1 = makeFp(1);
      const uri1 = "at://did:plc:alice1234567890/app.bsky.feed.post/1";
      const res = c().anchor_version(
        new osp_core.anchor_version_arguments(ALICE, ALICE, uri1, fp1, null, null, null, null),
      );

      expect(res.value == null).toBe(false);
      const entry = res.value!;
      expectBytes(entry.author, ALICE);
      expectBytes(entry.signer, ALICE);
      expectString(entry.at_uri, uri1);
      expectBytes(entry.fingerprint, fp1);
      expect(entry.previous_fingerprint!.length).toBe(0);
      expectBytes(entry.post_id, fp1);
      expect(entry.version).toBe(1);
      expect(entry.parent_author!.length).toBe(0);
      expect(entry.parent_post_id!.length).toBe(0);
      expect(entry.parent_fingerprint!.length).toBe(0);
      expectString(entry.at_did, ALICE_DID);
      expect(entry.block_height).toBe(500);
      expect(entry.block_time).toBe(BASE_TIME + 1000);
      expect(entry.author_sequence).toBe(1);

      const fetchedVersion = c().get_version(new osp_core.get_version_arguments(fp1, ALICE)).value!;
      expectString(fetchedVersion.at_uri, uri1);
      expectString(fetchedVersion.at_did, ALICE_DID);
      expect(fetchedVersion.author_sequence).toBe(1);

      const fetchedPost = c().get_post(new osp_core.get_post_arguments(fp1, ALICE)).value!;
      expectBytes(fetchedPost.post_id, fp1);
      expectBytes(fetchedPost.head_fingerprint, fp1);
      expect(fetchedPost.version_count).toBe(1);

      const events = MockVM.getEvents();
      expect(events.length).toBe(2); // register + anchor
      expect(events[1].name).toBe("opensocial.version_anchored");
      expect(events[1].impacted.length).toBe(1);
      expectBytes(events[1].impacted[0], ALICE);

      const ev = Protobuf.decode<osp_core.version_anchored_event>(
        events[1].data,
        osp_core.version_anchored_event.decode,
      );
      expectBytes(ev.entry!.fingerprint, fp1);
      expect(ev.entry!.author_sequence).toBe(1);
    });

    it("anchors via a valid app key and lists both author and app key as impacted", () => {
      registerAlice();
      allowAccounts([ALICE]);
      c().add_app_key(
        new osp_core.add_app_key_arguments(ALICE, APP_KEY_1, BASE_TIME + DAY_MS),
      );
      MockVM.commitTransaction();

      // Calling with only author authority fails when signer is APP_KEY_1
      pendingFp = makeFp(10);
      expect(() => {
        c().anchor_version(
          new osp_core.anchor_version_arguments(
            ALICE,
            APP_KEY_1,
            "at://did:plc:alice1234567890/app.bsky.feed.post/10",
            pendingFp,
            null,
            null,
            null,
          ),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: unauthorized");

      // Calling with APP_KEY_1 authority succeeds
      allowAccounts([APP_KEY_1]);
      setHead(501, BASE_TIME + 5000);
      const res = c().anchor_version(
        new osp_core.anchor_version_arguments(
          ALICE,
          APP_KEY_1,
          "at://did:plc:alice1234567890/app.bsky.feed.post/10",
          pendingFp,
          null,
          null,
          null,
        ),
      );

      expectBytes(res.value!.author, ALICE);
      expectBytes(res.value!.signer, APP_KEY_1);
      expectString(res.value!.at_did, ALICE_DID);
      expect(res.value!.author_sequence).toBe(1);

      const events = MockVM.getEvents();
      const lastEvent = events[events.length - 1];
      expect(lastEvent.name).toBe("opensocial.version_anchored");
      expect(lastEvent.impacted.length).toBe(2);
      expectBytes(lastEvent.impacted[0], ALICE);
      expectBytes(lastEvent.impacted[1], APP_KEY_1);
    });

    it("fails when anchoring with an expired app key", () => {
      registerAlice();
      allowAccounts([ALICE]);
      const exp = BASE_TIME + DAY_MS;
      c().add_app_key(new osp_core.add_app_key_arguments(ALICE, APP_KEY_1, exp));
      MockVM.commitTransaction();

      setHead(600, exp); // exact expiry boundary is expired
      allowAccounts([APP_KEY_1]);
      pendingFp = makeFp(11);
      expect(() => {
        c().anchor_version(
          new osp_core.anchor_version_arguments(
            ALICE,
            APP_KEY_1,
            "at://did:plc:alice1234567890/app.bsky.feed.post/11",
            pendingFp,
            null,
            null,
            null,
          ),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: app key expired");
    });

    it("fails when anchoring with a revoked app key", () => {
      registerAlice();
      allowAccounts([ALICE]);
      c().add_app_key(
        new osp_core.add_app_key_arguments(ALICE, APP_KEY_1, BASE_TIME + DAY_MS),
      );
      c().revoke_app_key(new osp_core.revoke_app_key_arguments(ALICE, APP_KEY_1));
      MockVM.commitTransaction();

      allowAccounts([APP_KEY_1]);
      pendingFp = makeFp(12);
      expect(() => {
        c().anchor_version(
          new osp_core.anchor_version_arguments(
            ALICE,
            APP_KEY_1,
            "at://did:plc:alice1234567890/app.bsky.feed.post/12",
            pendingFp,
            null,
            null,
            null,
          ),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: unauthorized");
    });

    it("fails when anchoring for an unregistered author or without author authority", () => {
      allowAccounts([ALICE]);
      pendingFp = makeFp(13);
      expect(() => {
        c().anchor_version(
          new osp_core.anchor_version_arguments(
            ALICE,
            ALICE,
            "at://did:plc:alice1234567890/app.bsky.feed.post/13",
            pendingFp,
            null,
            null,
            null,
          ),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: not registered");

      registerAlice();
      allowAccounts([BOB]);
      expect(() => {
        c().anchor_version(
          new osp_core.anchor_version_arguments(
            ALICE,
            ALICE,
            "at://did:plc:alice1234567890/app.bsky.feed.post/13",
            pendingFp,
            null,
            null,
            null,
          ),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: unauthorized");
    });

    it("rejects bad at_uri lengths/prefixes and bad fingerprint lengths", () => {
      registerAlice();
      allowAccounts([ALICE]);
      pendingFp = makeFp(14);

      pendingUri = "";
      expect(() => {
        c().anchor_version(
          new osp_core.anchor_version_arguments(ALICE, ALICE, pendingUri, pendingFp),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: bad length");

      pendingUri = "at://" + repeatChar("x", 508); // 513 bytes
      expect(() => {
        c().anchor_version(
          new osp_core.anchor_version_arguments(ALICE, ALICE, pendingUri, pendingFp),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: bad length");

      pendingUri = "https://bsky.app/post/1";
      expect(() => {
        c().anchor_version(
          new osp_core.anchor_version_arguments(ALICE, ALICE, pendingUri, pendingFp),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: bad uri");

      pendingUri = "at://";
      expect(() => {
        c().anchor_version(
          new osp_core.anchor_version_arguments(ALICE, ALICE, pendingUri, pendingFp),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: bad uri");

      pendingUri = "at://did:plc:alice1234567890/app.bsky.feed.post/14";
      pendingFp = makeBytes(31, 1);
      expect(() => {
        c().anchor_version(
          new osp_core.anchor_version_arguments(ALICE, ALICE, pendingUri, pendingFp),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: bad length");

      // Multi-byte UTF-8 URI exceeding 512 bytes
      pendingFp = makeFp(14);
      pendingUri = "at://" + repeatChar("é", 254); // 5 + 508 = 513 UTF-8 bytes
      expect(() => {
        c().anchor_version(
          new osp_core.anchor_version_arguments(ALICE, ALICE, pendingUri, pendingFp),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: bad length");

      // Bad previous_fingerprint length
      pendingUri = "at://did:plc:alice1234567890/app.bsky.feed.post/14";
      pendingPrevFp = makeBytes(16, 2);
      expect(() => {
        c().anchor_version(
          new osp_core.anchor_version_arguments(
            ALICE,
            ALICE,
            pendingUri,
            pendingFp,
            pendingPrevFp,
          ),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: bad length");
    });

    it("rejects at_uri from another DID or without a trailing repo slash", () => {
      registerAlice();
      registerBob();
      allowAccounts([ALICE]);
      pendingFp = makeFp(15);

      // URI pointing at Bob's DID fails ownership check
      pendingUri = "at://" + BOB_DID + "/app.bsky.feed.post/1";
      expect(() => {
        c().anchor_version(
          new osp_core.anchor_version_arguments(ALICE, ALICE, pendingUri, pendingFp),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: uri not author repo");

      // Prefix-spoofed DID without slash boundary fails ownership check
      pendingUri = "at://" + ALICE_DID + "extra/app.bsky.feed.post/1";
      expect(() => {
        c().anchor_version(
          new osp_core.anchor_version_arguments(ALICE, ALICE, pendingUri, pendingFp),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: uri not author repo");

      // Exact DID without trailing slash fails ownership check
      pendingUri = "at://" + ALICE_DID;
      expect(() => {
        c().anchor_version(
          new osp_core.anchor_version_arguments(ALICE, ALICE, pendingUri, pendingFp),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: uri not author repo");
    });

    it("supports an edit chain v1 -> v2 -> v3, inherits post_id, rejects non-head and cross-author edits", () => {
      registerAlice();
      registerBob();
      allowAccounts([ALICE]);

      const fp1 = makeFp(21);
      const fp2 = makeFp(22);
      const fp3 = makeFp(23);

      setHead(101, BASE_TIME + 1000);
      const v1 = c().anchor_version(
        new osp_core.anchor_version_arguments(
          ALICE,
          ALICE,
          "at://did:plc:alice1234567890/app.bsky.feed.post/v1",
          fp1,
        ),
      ).value!;

      setHead(102, BASE_TIME + 2000);
      const v2 = c().anchor_version(
        new osp_core.anchor_version_arguments(
          ALICE,
          ALICE,
          "at://did:plc:alice1234567890/app.bsky.feed.post/v2",
          fp2,
          fp1,
        ),
      ).value!;

      setHead(103, BASE_TIME + 3000);
      const v3 = c().anchor_version(
        new osp_core.anchor_version_arguments(
          ALICE,
          ALICE,
          "at://did:plc:alice1234567890/app.bsky.feed.post/v3",
          fp3,
          fp2,
        ),
      ).value!;
      MockVM.commitTransaction();

      expectBytes(v1.post_id, fp1);
      expect(v1.version).toBe(1);
      expect(v1.author_sequence).toBe(1);

      expectBytes(v2.post_id, fp1);
      expect(v2.version).toBe(2);
      expectBytes(v2.previous_fingerprint, fp1);
      expect(v2.author_sequence).toBe(2);

      expectBytes(v3.post_id, fp1);
      expect(v3.version).toBe(3);
      expectBytes(v3.previous_fingerprint, fp2);
      expect(v3.author_sequence).toBe(3);

      const post = c().get_post(new osp_core.get_post_arguments(fp1, ALICE)).value!;
      expectBytes(post.head_fingerprint, fp3);
      expect(post.version_count).toBe(3);

      // Edit from non-head (v1) fails
      pendingFp = makeFp(24);
      pendingPrevFp = fp1;
      expect(() => {
        c().anchor_version(
          new osp_core.anchor_version_arguments(
            ALICE,
            ALICE,
            "at://did:plc:alice1234567890/app.bsky.feed.post/fork",
            pendingFp,
            pendingPrevFp,
          ),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: previous not head");

      // Edit by another author (Bob trying to edit Alice's head v3) fails under author-scoped keys
      allowAccounts([BOB]);
      pendingFp = makeFp(25);
      pendingPrevFp = fp3;
      expect(() => {
        c().anchor_version(
          new osp_core.anchor_version_arguments(
            BOB,
            BOB,
            "at://did:plc:bob0987654321/app.bsky.feed.post/hijack",
            pendingFp,
            pendingPrevFp,
          ),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: previous not found");

      // Edit with unknown previous fingerprint fails
      allowAccounts([ALICE]);
      pendingFp = makeFp(26);
      pendingPrevFp = makeFp(99);
      expect(() => {
        c().anchor_version(
          new osp_core.anchor_version_arguments(
            ALICE,
            ALICE,
            "at://did:plc:alice1234567890/app.bsky.feed.post/missingprev",
            pendingFp,
            pendingPrevFp,
          ),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: previous not found");
    });

    it("records replies to exact parent versions and rejects mismatched or partial parent refs", () => {
      registerAlice();
      registerBob();

      // Alice creates post A (v1 -> v2) and post B (v1)
      allowAccounts([ALICE]);
      const postAv1 = makeFp(31);
      const postAv2 = makeFp(32);
      const postBv1 = makeFp(33);

      c().anchor_version(
        new osp_core.anchor_version_arguments(
          ALICE,
          ALICE,
          "at://did:plc:alice1234567890/app.bsky.feed.post/a1",
          postAv1,
        ),
      );
      c().anchor_version(
        new osp_core.anchor_version_arguments(
          ALICE,
          ALICE,
          "at://did:plc:alice1234567890/app.bsky.feed.post/a2",
          postAv2,
          postAv1,
        ),
      );
      c().anchor_version(
        new osp_core.anchor_version_arguments(
          ALICE,
          ALICE,
          "at://did:plc:alice1234567890/app.bsky.feed.post/b1",
          postBv1,
        ),
      );
      MockVM.commitTransaction();

      // Bob replies specifically to post A's v2
      allowAccounts([BOB]);
      const replyFp = makeFp(34);
      const replyRes = c().anchor_version(
        new osp_core.anchor_version_arguments(
          BOB,
          BOB,
          "at://did:plc:bob0987654321/app.bsky.feed.post/r1",
          replyFp,
          null,
          postAv1, // post_id of post A
          postAv2, // exact version being answered
          ALICE, // parent_author
        ),
      ).value!;
      MockVM.commitTransaction();

      expectBytes(replyRes.post_id, replyFp);
      expectBytes(replyRes.parent_author, ALICE);
      expectBytes(replyRes.parent_post_id, postAv1);
      expectBytes(replyRes.parent_fingerprint, postAv2);
      expectString(replyRes.at_did, BOB_DID);
      expect(replyRes.author_sequence).toBe(1);

      // Parent fingerprint does not belong to parent_post_id -> fails
      pendingFp = makeFp(35);
      pendingParentAuthor = ALICE;
      pendingParentPostId = postAv1;
      pendingParentFp = postBv1;
      expect(() => {
        c().anchor_version(
          new osp_core.anchor_version_arguments(
            BOB,
            BOB,
            "at://did:plc:bob0987654321/app.bsky.feed.post/r2",
            pendingFp,
            null,
            pendingParentPostId,
            pendingParentFp,
            pendingParentAuthor,
          ),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: parent mismatch");

      // Partial parent refs: only parent_post_id set -> fails
      pendingFp = makeFp(36);
      pendingParentAuthor = new Uint8Array(0);
      pendingParentPostId = postAv1;
      pendingParentFp = new Uint8Array(0);
      expect(() => {
        c().anchor_version(
          new osp_core.anchor_version_arguments(
            BOB,
            BOB,
            "at://did:plc:bob0987654321/app.bsky.feed.post/r3",
            pendingFp,
            null,
            pendingParentPostId,
            pendingParentFp,
            pendingParentAuthor,
          ),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: parent mismatch");

      // Partial parent refs: parent_post_id and parent_fingerprint set without parent_author -> fails
      pendingFp = makeFp(36);
      pendingParentAuthor = new Uint8Array(0);
      pendingParentPostId = postAv1;
      pendingParentFp = postAv2;
      expect(() => {
        c().anchor_version(
          new osp_core.anchor_version_arguments(
            BOB,
            BOB,
            "at://did:plc:bob0987654321/app.bsky.feed.post/r3b",
            pendingFp,
            null,
            pendingParentPostId,
            pendingParentFp,
            pendingParentAuthor,
          ),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: parent mismatch");

      // Partial parent refs: only parent_author set -> fails
      pendingFp = makeFp(36);
      pendingParentAuthor = ALICE;
      pendingParentPostId = new Uint8Array(0);
      pendingParentFp = new Uint8Array(0);
      expect(() => {
        c().anchor_version(
          new osp_core.anchor_version_arguments(
            BOB,
            BOB,
            "at://did:plc:bob0987654321/app.bsky.feed.post/r3c",
            pendingFp,
            null,
            pendingParentPostId,
            pendingParentFp,
            pendingParentAuthor,
          ),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: parent mismatch");

      // Reply with mismatched parent_author (BOB instead of ALICE) -> fails
      pendingFp = makeFp(37);
      pendingParentAuthor = BOB;
      pendingParentPostId = postAv1;
      pendingParentFp = postAv2;
      expect(() => {
        c().anchor_version(
          new osp_core.anchor_version_arguments(
            BOB,
            BOB,
            "at://did:plc:bob0987654321/app.bsky.feed.post/r4a",
            pendingFp,
            null,
            pendingParentPostId,
            pendingParentFp,
            pendingParentAuthor,
          ),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: parent not found");

      // Unknown parent fingerprint under valid parent_author -> fails
      pendingFp = makeFp(37);
      pendingParentAuthor = ALICE;
      pendingParentPostId = postAv1;
      pendingParentFp = makeFp(98);
      expect(() => {
        c().anchor_version(
          new osp_core.anchor_version_arguments(
            BOB,
            BOB,
            "at://did:plc:bob0987654321/app.bsky.feed.post/r4",
            pendingFp,
            null,
            pendingParentPostId,
            pendingParentFp,
            pendingParentAuthor,
          ),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: parent not found");

      // Re-anchoring the same reply with identical parent_author is idempotent (no new event)
      const eventsBeforeReplay = MockVM.getEvents().length;
      const replyReplay = c().anchor_version(
        new osp_core.anchor_version_arguments(
          BOB,
          BOB,
          "at://did:plc:bob0987654321/app.bsky.feed.post/r1",
          replyFp,
          null,
          postAv1,
          postAv2,
          ALICE,
        ),
      ).value!;
      expectBytes(replyReplay.parent_author, ALICE);
      expect(MockVM.getEvents().length).toBe(eventsBeforeReplay);

      // Re-anchoring the same reply fingerprint with a different parent_author fails
      pendingFp = replyFp;
      pendingParentAuthor = BOB;
      pendingParentPostId = postAv1;
      pendingParentFp = postAv2;
      expect(() => {
        c().anchor_version(
          new osp_core.anchor_version_arguments(
            BOB,
            BOB,
            "at://did:plc:bob0987654321/app.bsky.feed.post/r1",
            pendingFp,
            null,
            pendingParentPostId,
            pendingParentFp,
            pendingParentAuthor,
          ),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: fingerprint exists");
    });

    it("is idempotent on identical arguments (no-op, no event) and fails when fingerprint reused with different arguments", () => {
      registerAlice();
      allowAccounts([ALICE]);

      const fp1 = makeFp(41);
      const fp2 = makeFp(42);
      const uri1 = "at://did:plc:alice1234567890/app.bsky.feed.post/idem1";
      const uri2 = "at://did:plc:alice1234567890/app.bsky.feed.post/idem2";

      setHead(700, BASE_TIME + 10_000);
      const first = c().anchor_version(
        new osp_core.anchor_version_arguments(ALICE, ALICE, uri1, fp1, null, null, null),
      ).value!;

      setHead(701, BASE_TIME + 20_000);
      const second = c().anchor_version(
        new osp_core.anchor_version_arguments(ALICE, ALICE, uri2, fp2, fp1, null, null),
      ).value!;
      MockVM.commitTransaction();

      const eventCountBefore = MockVM.getEvents().length;

      // Replay v2 at later block height/time with identical args -> returns original v2, no new event
      setHead(800, BASE_TIME + 99_000);
      const replayV2 = c().anchor_version(
        new osp_core.anchor_version_arguments(
          ALICE,
          ALICE,
          uri2,
          fp2,
          fp1,
          new Uint8Array(0),
          new Uint8Array(0),
        ),
      ).value!;

      expect(replayV2.version).toBe(second.version);
      expect(replayV2.block_height).toBe(701);
      expect(replayV2.block_time).toBe(BASE_TIME + 20_000);
      expect(replayV2.author_sequence).toBe(2);
      expect(MockVM.getEvents().length).toBe(eventCountBefore);

      const postAfterReplayV2 = c().get_post(new osp_core.get_post_arguments(fp1, ALICE)).value!;
      expectBytes(postAfterReplayV2.head_fingerprint, fp2);
      expect(postAfterReplayV2.version_count).toBe(2);

      // Replay v1 (no longer head) with identical args -> returns original v1, no new event
      const replayV1 = c().anchor_version(
        new osp_core.anchor_version_arguments(ALICE, ALICE, uri1, fp1, null, null, null),
      ).value!;
      expect(replayV1.version).toBe(first.version);
      expect(replayV1.block_height).toBe(700);
      expect(replayV1.author_sequence).toBe(1);
      expect(MockVM.getEvents().length).toBe(eventCountBefore);

      const postAfterReplayV1 = c().get_post(new osp_core.get_post_arguments(fp1, ALICE)).value!;
      expectBytes(postAfterReplayV1.head_fingerprint, fp2);
      expect(postAfterReplayV1.version_count).toBe(2);

      // Edit from the head (fp2) -> gets version 3 and author_sequence 3 (replays did not alter post or sequence)
      const fp3 = makeFp(43);
      const third = c().anchor_version(
        new osp_core.anchor_version_arguments(
          ALICE,
          ALICE,
          "at://did:plc:alice1234567890/app.bsky.feed.post/idem3",
          fp3,
          fp2,
        ),
      ).value!;
      MockVM.commitTransaction();
      expectBytes(third.post_id, fp1);
      expect(third.version).toBe(3);
      expect(third.author_sequence).toBe(3);

      const postAfterEdit = c().get_post(new osp_core.get_post_arguments(fp1, ALICE)).value!;
      expectBytes(postAfterEdit.head_fingerprint, fp3);
      expect(postAfterEdit.version_count).toBe(3);

      // Same fingerprint with different at_uri fails
      pendingFp = fp1;
      expect(() => {
        c().anchor_version(
          new osp_core.anchor_version_arguments(
            ALICE,
            ALICE,
            "at://did:plc:alice1234567890/app.bsky.feed.post/different",
            pendingFp,
          ),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: fingerprint exists");

      // Same fingerprint with different signer fails
      c().add_app_key(
        new osp_core.add_app_key_arguments(ALICE, APP_KEY_2, BASE_TIME + 200_000),
      );
      MockVM.commitTransaction();
      allowAccounts([APP_KEY_2]);
      pendingUri = uri1;
      expect(() => {
        c().anchor_version(
          new osp_core.anchor_version_arguments(ALICE, APP_KEY_2, pendingUri, pendingFp),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: fingerprint exists");

      // Same fingerprint by a different author with Alice's URI fails ownership check
      registerBob();
      allowAccounts([BOB]);
      expect(() => {
        c().anchor_version(
          new osp_core.anchor_version_arguments(BOB, BOB, pendingUri, pendingFp),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: uri not author repo");

      // Same fingerprint by a different author with Bob's own URI succeeds independently
      const bobUri = "at://did:plc:bob0987654321/app.bsky.feed.post/bob-copy";
      const bobEntry = c().anchor_version(
        new osp_core.anchor_version_arguments(BOB, BOB, bobUri, pendingFp),
      ).value!;
      expectBytes(bobEntry.author, BOB);
      expectString(bobEntry.at_uri, bobUri);
      expect(bobEntry.author_sequence).toBe(1);
    });

    it("allows a second account with the same DID to anchor the same fingerprint without blocking the first author", () => {
      // Attacker/secondary account ALICE_ALT registers with ALICE_DID and anchors fp1 first
      allowAccounts([ALICE_ALT]);
      setHead(200, BASE_TIME + 1000);
      c().register(new osp_core.register_arguments(ALICE_ALT, ALICE_DID));

      const sharedFp = makeFp(71);
      const sharedUri = "at://" + ALICE_DID + "/app.bsky.feed.post/shared1";
      const altEntry = c().anchor_version(
        new osp_core.anchor_version_arguments(ALICE_ALT, ALICE_ALT, sharedUri, sharedFp),
      ).value!;
      MockVM.commitTransaction();

      // First/real author ALICE registers with ALICE_DID and anchors the exact same fingerprint
      registerAlice(BASE_TIME + 2000);
      allowAccounts([ALICE]);
      setHead(205, BASE_TIME + 3000);
      const aliceEntry = c().anchor_version(
        new osp_core.anchor_version_arguments(ALICE, ALICE, sharedUri, sharedFp),
      ).value!;
      MockVM.commitTransaction();

      expectBytes(altEntry.author, ALICE_ALT);
      expect(altEntry.block_height).toBe(200);
      expect(altEntry.author_sequence).toBe(1);

      expectBytes(aliceEntry.author, ALICE);
      expect(aliceEntry.block_height).toBe(205);
      expect(aliceEntry.author_sequence).toBe(1);

      // Both version entries exist independently under their respective author keys
      const loadedAlt = c().get_version(new osp_core.get_version_arguments(sharedFp, ALICE_ALT)).value!;
      const loadedAlice = c().get_version(new osp_core.get_version_arguments(sharedFp, ALICE)).value!;
      expectBytes(loadedAlt.author, ALICE_ALT);
      expect(loadedAlt.block_height).toBe(200);
      expectBytes(loadedAlice.author, ALICE);
      expect(loadedAlice.block_height).toBe(205);

      // Alice editing her post updates only Alice's post state, leaving ALICE_ALT's untouched
      const editFp = makeFp(72);
      c().anchor_version(
        new osp_core.anchor_version_arguments(
          ALICE,
          ALICE,
          "at://" + ALICE_DID + "/app.bsky.feed.post/shared2",
          editFp,
          sharedFp,
        ),
      );
      MockVM.commitTransaction();

      const alicePost = c().get_post(new osp_core.get_post_arguments(sharedFp, ALICE)).value!;
      const altPost = c().get_post(new osp_core.get_post_arguments(sharedFp, ALICE_ALT)).value!;
      expectBytes(alicePost.head_fingerprint, editFp);
      expect(alicePost.version_count).toBe(2);
      expectBytes(altPost.head_fingerprint, sharedFp);
      expect(altPost.version_count).toBe(1);
    });

    it("tracks independent per-author sequences across multiple authors", () => {
      registerAlice();
      registerBob();

      allowAccounts([ALICE]);
      const a1 = c().anchor_version(
        new osp_core.anchor_version_arguments(
          ALICE,
          ALICE,
          "at://did:plc:alice1234567890/app.bsky.feed.post/s1",
          makeFp(61),
        ),
      ).value!;
      const a2 = c().anchor_version(
        new osp_core.anchor_version_arguments(
          ALICE,
          ALICE,
          "at://did:plc:alice1234567890/app.bsky.feed.post/s2",
          makeFp(62),
        ),
      ).value!;

      allowAccounts([BOB]);
      const b1 = c().anchor_version(
        new osp_core.anchor_version_arguments(
          BOB,
          BOB,
          "at://did:plc:bob0987654321/app.bsky.feed.post/s1",
          makeFp(63),
        ),
      ).value!;

      expect(a1.author_sequence).toBe(1);
      expect(a2.author_sequence).toBe(2);
      expect(b1.author_sequence).toBe(1);
      expectString(b1.at_did, BOB_DID);
    });

    it("handles max-length at_did (256 bytes) and at_uri (512 bytes) without buffer overflow", () => {
      const maxDid = "did:plc:" + repeatChar("d", 248); // 256 bytes
      const maxUri = "at://" + maxDid + "/" + repeatChar("u", 250); // 5 + 256 + 1 + 250 = 512 bytes

      allowAccounts([ALICE]);
      c().register(new osp_core.register_arguments(ALICE, maxDid));

      const fp = makeFp(55);
      const res = c().anchor_version(
        new osp_core.anchor_version_arguments(ALICE, ALICE, maxUri, fp),
      ).value!;

      expectString(res.at_did, maxDid);
      expectString(res.at_uri, maxUri);

      const loaded = c().get_version(new osp_core.get_version_arguments(fp, ALICE)).value!;
      expectString(loaded.at_did, maxDid);
      expectString(loaded.at_uri, maxUri);
    });
  });

  describe("read methods", () => {
    it("returns null value for missing accounts, versions, and posts", () => {
      expect(c().get_account(new osp_core.get_account_arguments(ALICE)).value == null).toBe(true);
      expect(
        c().get_version(new osp_core.get_version_arguments(makeFp(77), ALICE)).value == null,
      ).toBe(true);
      expect(c().get_post(new osp_core.get_post_arguments(makeFp(78), ALICE)).value == null).toBe(
        true,
      );
    });

    it("scopes get_version and get_post by author and returns null for other or empty authors", () => {
      registerAlice();
      registerBob();

      const fp1 = makeFp(81);
      const fp2 = makeFp(82);

      allowAccounts([ALICE]);
      c().anchor_version(
        new osp_core.anchor_version_arguments(
          ALICE,
          ALICE,
          "at://" + ALICE_DID + "/app.bsky.feed.post/p1",
          fp1,
        ),
      );
      c().anchor_version(
        new osp_core.anchor_version_arguments(
          ALICE,
          ALICE,
          "at://" + ALICE_DID + "/app.bsky.feed.post/p2",
          fp2,
          fp1,
        ),
      );

      allowAccounts([BOB]);
      c().anchor_version(
        new osp_core.anchor_version_arguments(
          BOB,
          BOB,
          "at://" + BOB_DID + "/app.bsky.feed.post/p1",
          fp1,
        ),
      );
      MockVM.commitTransaction();

      // get_version returns author-specific entries
      const aliceV1 = c().get_version(new osp_core.get_version_arguments(fp1, ALICE)).value!;
      const bobV1 = c().get_version(new osp_core.get_version_arguments(fp1, BOB)).value!;
      expectBytes(aliceV1.author, ALICE);
      expectString(aliceV1.at_uri, "at://" + ALICE_DID + "/app.bsky.feed.post/p1");
      expectBytes(bobV1.author, BOB);
      expectString(bobV1.at_uri, "at://" + BOB_DID + "/app.bsky.feed.post/p1");

      // fp2 exists only for ALICE, not BOB; empty author returns null
      expect(c().get_version(new osp_core.get_version_arguments(fp2, ALICE)).value == null).toBe(
        false,
      );
      expect(c().get_version(new osp_core.get_version_arguments(fp2, BOB)).value == null).toBe(
        true,
      );
      expect(
        c().get_version(new osp_core.get_version_arguments(fp1, new Uint8Array(0))).value == null,
      ).toBe(true);

      // get_post returns author-specific post records
      const alicePost = c().get_post(new osp_core.get_post_arguments(fp1, ALICE)).value!;
      const bobPost = c().get_post(new osp_core.get_post_arguments(fp1, BOB)).value!;
      expectBytes(alicePost.head_fingerprint, fp2);
      expect(alicePost.version_count).toBe(2);
      expectBytes(bobPost.head_fingerprint, fp1);
      expect(bobPost.version_count).toBe(1);

      expect(c().get_post(new osp_core.get_post_arguments(fp1, ALICE_ALT)).value == null).toBe(
        true,
      );
      expect(
        c().get_post(new osp_core.get_post_arguments(fp1, new Uint8Array(0))).value == null,
      ).toBe(true);
    });

    it("returns null for non-25-byte addresses in get_account, get_version, and get_post", () => {
      registerAlice();
      allowAccounts([ALICE]);
      const fp = makeFp(83);
      c().anchor_version(
        new osp_core.anchor_version_arguments(
          ALICE,
          ALICE,
          "at://" + ALICE_DID + "/app.bsky.feed.post/len-read",
          fp,
        ),
      );
      MockVM.commitTransaction();

      const shortAddr = makeBytes(24, 9);
      const longAddr = makeBytes(26, 9);

      expect(c().get_account(new osp_core.get_account_arguments(shortAddr)).value == null).toBe(
        true,
      );
      expect(c().get_account(new osp_core.get_account_arguments(longAddr)).value == null).toBe(
        true,
      );
      expect(c().get_version(new osp_core.get_version_arguments(fp, shortAddr)).value == null).toBe(
        true,
      );
      expect(c().get_version(new osp_core.get_version_arguments(fp, longAddr)).value == null).toBe(
        true,
      );
      expect(c().get_post(new osp_core.get_post_arguments(fp, shortAddr)).value == null).toBe(true);
      expect(c().get_post(new osp_core.get_post_arguments(fp, longAddr)).value == null).toBe(true);
    });
  });

  describe("address length validation", () => {
    it("rejects non-25-byte account, author, signer, and parent_author in write methods", () => {
      registerAlice();
      allowAccounts([ALICE]);

      // register: 24-byte and 26-byte account
      pendingAccount = makeBytes(24, 3);
      allowAccounts([pendingAccount]);
      expect(() => {
        c().register(new osp_core.register_arguments(pendingAccount, ALICE_DID));
      }).toThrow();
      expect(lastError()).toBe("osp: bad length");

      pendingAccount = makeBytes(26, 3);
      allowAccounts([pendingAccount]);
      expect(() => {
        c().register(new osp_core.register_arguments(pendingAccount, ALICE_DID));
      }).toThrow();
      expect(lastError()).toBe("osp: bad length");

      // add_app_key / revoke_app_key: non-25-byte account
      pendingAccount = makeBytes(24, 4);
      allowAccounts([pendingAccount]);
      expect(() => {
        c().add_app_key(
          new osp_core.add_app_key_arguments(pendingAccount, APP_KEY_1, BASE_TIME + DAY_MS),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: bad length");

      expect(() => {
        c().revoke_app_key(new osp_core.revoke_app_key_arguments(pendingAccount, APP_KEY_1));
      }).toThrow();
      expect(lastError()).toBe("osp: bad length");

      // anchor_version: non-25-byte author, signer, and parent_author
      allowAccounts([ALICE]);
      pendingFp = makeFp(94);
      pendingUri = "at://" + ALICE_DID + "/app.bsky.feed.post/addr-check";

      pendingAccount = makeBytes(24, 5);
      expect(() => {
        c().anchor_version(
          new osp_core.anchor_version_arguments(pendingAccount, ALICE, pendingUri, pendingFp),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: bad length");

      pendingSigner = makeBytes(26, 5);
      expect(() => {
        c().anchor_version(
          new osp_core.anchor_version_arguments(ALICE, pendingSigner, pendingUri, pendingFp),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: bad length");

      pendingParentPostId = makeFp(95);
      pendingParentFp = makeFp(95);
      pendingParentAuthor = makeBytes(24, 6);
      expect(() => {
        c().anchor_version(
          new osp_core.anchor_version_arguments(
            ALICE,
            ALICE,
            pendingUri,
            pendingFp,
            null,
            pendingParentPostId,
            pendingParentFp,
            pendingParentAuthor,
          ),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: bad length");

      pendingParentAuthor = makeBytes(26, 6);
      expect(() => {
        c().anchor_version(
          new osp_core.anchor_version_arguments(
            ALICE,
            ALICE,
            pendingUri,
            pendingFp,
            null,
            pendingParentPostId,
            pendingParentFp,
            pendingParentAuthor,
          ),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: bad length");
    });
  });

  describe("caller-aware authority", () => {
    it("rejects register when called by a foreign contract despite valid transaction authority", () => {
      allowAccounts([ALICE]);
      MockVM.setCaller(new chain.caller_data(FOREIGN_CONTRACT, chain.privilege.user_mode));

      expect(() => {
        c().register(new osp_core.register_arguments(ALICE, ALICE_DID));
      }).toThrow();
      expect(lastError()).toBe("osp: unauthorized");
    });

    it("rejects add_app_key when called by a foreign contract despite valid transaction authority", () => {
      registerAlice();
      allowAccounts([ALICE]);
      MockVM.setCaller(new chain.caller_data(FOREIGN_CONTRACT, chain.privilege.user_mode));

      expect(() => {
        c().add_app_key(
          new osp_core.add_app_key_arguments(ALICE, APP_KEY_1, BASE_TIME + DAY_MS),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: unauthorized");
    });

    it("rejects revoke_app_key when called by a foreign contract despite valid transaction authority", () => {
      registerAlice();
      allowAccounts([ALICE]);
      c().add_app_key(
        new osp_core.add_app_key_arguments(ALICE, APP_KEY_1, BASE_TIME + DAY_MS),
      );
      MockVM.commitTransaction();

      allowAccounts([ALICE]);
      MockVM.setCaller(new chain.caller_data(FOREIGN_CONTRACT, chain.privilege.user_mode));

      expect(() => {
        c().revoke_app_key(new osp_core.revoke_app_key_arguments(ALICE, APP_KEY_1));
      }).toThrow();
      expect(lastError()).toBe("osp: unauthorized");
    });

    it("rejects anchor_version by author when called by a foreign contract despite valid transaction authority", () => {
      registerAlice();
      allowAccounts([ALICE]);
      MockVM.setCaller(new chain.caller_data(FOREIGN_CONTRACT, chain.privilege.user_mode));
      pendingFp = makeFp(96);

      expect(() => {
        c().anchor_version(
          new osp_core.anchor_version_arguments(
            ALICE,
            ALICE,
            "at://" + ALICE_DID + "/app.bsky.feed.post/foreign-author",
            pendingFp,
          ),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: unauthorized");
    });

    it("rejects anchor_version by app key when called by a foreign contract despite valid transaction authority", () => {
      registerAlice();
      allowAccounts([ALICE]);
      c().add_app_key(
        new osp_core.add_app_key_arguments(ALICE, APP_KEY_1, BASE_TIME + DAY_MS),
      );
      MockVM.commitTransaction();

      allowAccounts([APP_KEY_1]);
      MockVM.setCaller(new chain.caller_data(FOREIGN_CONTRACT, chain.privilege.user_mode));
      pendingFp = makeFp(97);

      expect(() => {
        c().anchor_version(
          new osp_core.anchor_version_arguments(
            ALICE,
            APP_KEY_1,
            "at://" + ALICE_DID + "/app.bsky.feed.post/foreign-app-key",
            pendingFp,
          ),
        );
      }).toThrow();
      expect(lastError()).toBe("osp: unauthorized");
    });
  });
});
