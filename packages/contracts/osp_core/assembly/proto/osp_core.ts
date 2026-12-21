import { Writer, Reader } from "as-proto";

export namespace osp_core {
  export class app_key_entry {
    static encode(message: app_key_entry, writer: Writer): void {
      const unique_name_app_key = message.app_key;
      if (unique_name_app_key !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_app_key);
      }

      if (message.expires_at != 0) {
        writer.uint32(16);
        writer.uint64(message.expires_at);
      }
    }

    static decode(reader: Reader, length: i32): app_key_entry {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new app_key_entry();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.app_key = reader.bytes();
            break;

          case 2:
            message.expires_at = reader.uint64();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    app_key: Uint8Array | null;
    expires_at: u64;

    constructor(app_key: Uint8Array | null = null, expires_at: u64 = 0) {
      this.app_key = app_key;
      this.expires_at = expires_at;
    }
  }

  export class account_record {
    static encode(message: account_record, writer: Writer): void {
      const unique_name_account = message.account;
      if (unique_name_account !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_account);
      }

      const unique_name_at_did = message.at_did;
      if (unique_name_at_did !== null) {
        writer.uint32(18);
        writer.string(unique_name_at_did);
      }

      if (message.registered_at != 0) {
        writer.uint32(24);
        writer.uint64(message.registered_at);
      }

      const unique_name_app_keys = message.app_keys;
      for (let i = 0; i < unique_name_app_keys.length; ++i) {
        writer.uint32(34);
        writer.fork();
        app_key_entry.encode(unique_name_app_keys[i], writer);
        writer.ldelim();
      }
    }

    static decode(reader: Reader, length: i32): account_record {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new account_record();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.account = reader.bytes();
            break;

          case 2:
            message.at_did = reader.string();
            break;

          case 3:
            message.registered_at = reader.uint64();
            break;

          case 4:
            message.app_keys.push(
              app_key_entry.decode(reader, reader.uint32())
            );
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    account: Uint8Array | null;
    at_did: string | null;
    registered_at: u64;
    app_keys: Array<app_key_entry>;

    constructor(
      account: Uint8Array | null = null,
      at_did: string | null = null,
      registered_at: u64 = 0,
      app_keys: Array<app_key_entry> = []
    ) {
      this.account = account;
      this.at_did = at_did;
      this.registered_at = registered_at;
      this.app_keys = app_keys;
    }
  }

  export class version_entry {
    static encode(message: version_entry, writer: Writer): void {
      const unique_name_author = message.author;
      if (unique_name_author !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_author);
      }

      const unique_name_signer = message.signer;
      if (unique_name_signer !== null) {
        writer.uint32(18);
        writer.bytes(unique_name_signer);
      }

      const unique_name_at_uri = message.at_uri;
      if (unique_name_at_uri !== null) {
        writer.uint32(26);
        writer.string(unique_name_at_uri);
      }

      const unique_name_fingerprint = message.fingerprint;
      if (unique_name_fingerprint !== null) {
        writer.uint32(34);
        writer.bytes(unique_name_fingerprint);
      }

      const unique_name_previous_fingerprint = message.previous_fingerprint;
      if (unique_name_previous_fingerprint !== null) {
        writer.uint32(42);
        writer.bytes(unique_name_previous_fingerprint);
      }

      const unique_name_post_id = message.post_id;
      if (unique_name_post_id !== null) {
        writer.uint32(50);
        writer.bytes(unique_name_post_id);
      }

      if (message.version != 0) {
        writer.uint32(56);
        writer.uint64(message.version);
      }

      const unique_name_parent_post_id = message.parent_post_id;
      if (unique_name_parent_post_id !== null) {
        writer.uint32(66);
        writer.bytes(unique_name_parent_post_id);
      }

      const unique_name_parent_fingerprint = message.parent_fingerprint;
      if (unique_name_parent_fingerprint !== null) {
        writer.uint32(74);
        writer.bytes(unique_name_parent_fingerprint);
      }

      const unique_name_at_did = message.at_did;
      if (unique_name_at_did !== null) {
        writer.uint32(82);
        writer.string(unique_name_at_did);
      }

      if (message.block_height != 0) {
        writer.uint32(88);
        writer.uint64(message.block_height);
      }

      if (message.block_time != 0) {
        writer.uint32(96);
        writer.uint64(message.block_time);
      }

      if (message.author_sequence != 0) {
        writer.uint32(104);
        writer.uint64(message.author_sequence);
      }

      const unique_name_parent_author = message.parent_author;
      if (unique_name_parent_author !== null) {
        writer.uint32(114);
        writer.bytes(unique_name_parent_author);
      }
    }

    static decode(reader: Reader, length: i32): version_entry {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new version_entry();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.author = reader.bytes();
            break;

          case 2:
            message.signer = reader.bytes();
            break;

          case 3:
            message.at_uri = reader.string();
            break;

          case 4:
            message.fingerprint = reader.bytes();
            break;

          case 5:
            message.previous_fingerprint = reader.bytes();
            break;

          case 6:
            message.post_id = reader.bytes();
            break;

          case 7:
            message.version = reader.uint64();
            break;

          case 8:
            message.parent_post_id = reader.bytes();
            break;

          case 9:
            message.parent_fingerprint = reader.bytes();
            break;

          case 10:
            message.at_did = reader.string();
            break;

          case 11:
            message.block_height = reader.uint64();
            break;

          case 12:
            message.block_time = reader.uint64();
            break;

          case 13:
            message.author_sequence = reader.uint64();
            break;

          case 14:
            message.parent_author = reader.bytes();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    author: Uint8Array | null;
    signer: Uint8Array | null;
    at_uri: string | null;
    fingerprint: Uint8Array | null;
    previous_fingerprint: Uint8Array | null;
    post_id: Uint8Array | null;
    version: u64;
    parent_post_id: Uint8Array | null;
    parent_fingerprint: Uint8Array | null;
    at_did: string | null;
    block_height: u64;
    block_time: u64;
    author_sequence: u64;
    parent_author: Uint8Array | null;

    constructor(
      author: Uint8Array | null = null,
      signer: Uint8Array | null = null,
      at_uri: string | null = null,
      fingerprint: Uint8Array | null = null,
      previous_fingerprint: Uint8Array | null = null,
      post_id: Uint8Array | null = null,
      version: u64 = 0,
      parent_post_id: Uint8Array | null = null,
      parent_fingerprint: Uint8Array | null = null,
      at_did: string | null = null,
      block_height: u64 = 0,
      block_time: u64 = 0,
      author_sequence: u64 = 0,
      parent_author: Uint8Array | null = null
    ) {
      this.author = author;
      this.signer = signer;
      this.at_uri = at_uri;
      this.fingerprint = fingerprint;
      this.previous_fingerprint = previous_fingerprint;
      this.post_id = post_id;
      this.version = version;
      this.parent_post_id = parent_post_id;
      this.parent_fingerprint = parent_fingerprint;
      this.at_did = at_did;
      this.block_height = block_height;
      this.block_time = block_time;
      this.author_sequence = author_sequence;
      this.parent_author = parent_author;
    }
  }

  export class post_record {
    static encode(message: post_record, writer: Writer): void {
      const unique_name_post_id = message.post_id;
      if (unique_name_post_id !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_post_id);
      }

      const unique_name_head_fingerprint = message.head_fingerprint;
      if (unique_name_head_fingerprint !== null) {
        writer.uint32(18);
        writer.bytes(unique_name_head_fingerprint);
      }

      if (message.version_count != 0) {
        writer.uint32(24);
        writer.uint64(message.version_count);
      }
    }

    static decode(reader: Reader, length: i32): post_record {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new post_record();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.post_id = reader.bytes();
            break;

          case 2:
            message.head_fingerprint = reader.bytes();
            break;

          case 3:
            message.version_count = reader.uint64();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    post_id: Uint8Array | null;
    head_fingerprint: Uint8Array | null;
    version_count: u64;

    constructor(
      post_id: Uint8Array | null = null,
      head_fingerprint: Uint8Array | null = null,
      version_count: u64 = 0
    ) {
      this.post_id = post_id;
      this.head_fingerprint = head_fingerprint;
      this.version_count = version_count;
    }
  }

  @unmanaged
  export class sequence_record {
    static encode(message: sequence_record, writer: Writer): void {
      if (message.value != 0) {
        writer.uint32(8);
        writer.uint64(message.value);
      }
    }

    static decode(reader: Reader, length: i32): sequence_record {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new sequence_record();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.value = reader.uint64();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    value: u64;

    constructor(value: u64 = 0) {
      this.value = value;
    }
  }

  export class account_registered_event {
    static encode(message: account_registered_event, writer: Writer): void {
      const unique_name_account = message.account;
      if (unique_name_account !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_account);
      }

      const unique_name_at_did = message.at_did;
      if (unique_name_at_did !== null) {
        writer.uint32(18);
        writer.string(unique_name_at_did);
      }

      if (message.registered_at != 0) {
        writer.uint32(24);
        writer.uint64(message.registered_at);
      }
    }

    static decode(reader: Reader, length: i32): account_registered_event {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new account_registered_event();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.account = reader.bytes();
            break;

          case 2:
            message.at_did = reader.string();
            break;

          case 3:
            message.registered_at = reader.uint64();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    account: Uint8Array | null;
    at_did: string | null;
    registered_at: u64;

    constructor(
      account: Uint8Array | null = null,
      at_did: string | null = null,
      registered_at: u64 = 0
    ) {
      this.account = account;
      this.at_did = at_did;
      this.registered_at = registered_at;
    }
  }

  export class app_key_added_event {
    static encode(message: app_key_added_event, writer: Writer): void {
      const unique_name_account = message.account;
      if (unique_name_account !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_account);
      }

      const unique_name_app_key = message.app_key;
      if (unique_name_app_key !== null) {
        writer.uint32(18);
        writer.bytes(unique_name_app_key);
      }

      if (message.expires_at != 0) {
        writer.uint32(24);
        writer.uint64(message.expires_at);
      }
    }

    static decode(reader: Reader, length: i32): app_key_added_event {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new app_key_added_event();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.account = reader.bytes();
            break;

          case 2:
            message.app_key = reader.bytes();
            break;

          case 3:
            message.expires_at = reader.uint64();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    account: Uint8Array | null;
    app_key: Uint8Array | null;
    expires_at: u64;

    constructor(
      account: Uint8Array | null = null,
      app_key: Uint8Array | null = null,
      expires_at: u64 = 0
    ) {
      this.account = account;
      this.app_key = app_key;
      this.expires_at = expires_at;
    }
  }

  export class app_key_revoked_event {
    static encode(message: app_key_revoked_event, writer: Writer): void {
      const unique_name_account = message.account;
      if (unique_name_account !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_account);
      }

      const unique_name_app_key = message.app_key;
      if (unique_name_app_key !== null) {
        writer.uint32(18);
        writer.bytes(unique_name_app_key);
      }
    }

    static decode(reader: Reader, length: i32): app_key_revoked_event {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new app_key_revoked_event();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.account = reader.bytes();
            break;

          case 2:
            message.app_key = reader.bytes();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    account: Uint8Array | null;
    app_key: Uint8Array | null;

    constructor(
      account: Uint8Array | null = null,
      app_key: Uint8Array | null = null
    ) {
      this.account = account;
      this.app_key = app_key;
    }
  }

  export class version_anchored_event {
    static encode(message: version_anchored_event, writer: Writer): void {
      const unique_name_entry = message.entry;
      if (unique_name_entry !== null) {
        writer.uint32(10);
        writer.fork();
        version_entry.encode(unique_name_entry, writer);
        writer.ldelim();
      }
    }

    static decode(reader: Reader, length: i32): version_anchored_event {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new version_anchored_event();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.entry = version_entry.decode(reader, reader.uint32());
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    entry: version_entry | null;

    constructor(entry: version_entry | null = null) {
      this.entry = entry;
    }
  }

  export class register_arguments {
    static encode(message: register_arguments, writer: Writer): void {
      const unique_name_account = message.account;
      if (unique_name_account !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_account);
      }

      const unique_name_at_did = message.at_did;
      if (unique_name_at_did !== null) {
        writer.uint32(18);
        writer.string(unique_name_at_did);
      }
    }

    static decode(reader: Reader, length: i32): register_arguments {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new register_arguments();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.account = reader.bytes();
            break;

          case 2:
            message.at_did = reader.string();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    account: Uint8Array | null;
    at_did: string | null;

    constructor(
      account: Uint8Array | null = null,
      at_did: string | null = null
    ) {
      this.account = account;
      this.at_did = at_did;
    }
  }

  @unmanaged
  export class register_result {
    static encode(message: register_result, writer: Writer): void {}

    static decode(reader: Reader, length: i32): register_result {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new register_result();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    constructor() {}
  }

  export class add_app_key_arguments {
    static encode(message: add_app_key_arguments, writer: Writer): void {
      const unique_name_account = message.account;
      if (unique_name_account !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_account);
      }

      const unique_name_app_key = message.app_key;
      if (unique_name_app_key !== null) {
        writer.uint32(18);
        writer.bytes(unique_name_app_key);
      }

      if (message.expires_at != 0) {
        writer.uint32(24);
        writer.uint64(message.expires_at);
      }
    }

    static decode(reader: Reader, length: i32): add_app_key_arguments {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new add_app_key_arguments();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.account = reader.bytes();
            break;

          case 2:
            message.app_key = reader.bytes();
            break;

          case 3:
            message.expires_at = reader.uint64();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    account: Uint8Array | null;
    app_key: Uint8Array | null;
    expires_at: u64;

    constructor(
      account: Uint8Array | null = null,
      app_key: Uint8Array | null = null,
      expires_at: u64 = 0
    ) {
      this.account = account;
      this.app_key = app_key;
      this.expires_at = expires_at;
    }
  }

  @unmanaged
  export class add_app_key_result {
    static encode(message: add_app_key_result, writer: Writer): void {}

    static decode(reader: Reader, length: i32): add_app_key_result {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new add_app_key_result();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    constructor() {}
  }

  export class revoke_app_key_arguments {
    static encode(message: revoke_app_key_arguments, writer: Writer): void {
      const unique_name_account = message.account;
      if (unique_name_account !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_account);
      }

      const unique_name_app_key = message.app_key;
      if (unique_name_app_key !== null) {
        writer.uint32(18);
        writer.bytes(unique_name_app_key);
      }
    }

    static decode(reader: Reader, length: i32): revoke_app_key_arguments {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new revoke_app_key_arguments();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.account = reader.bytes();
            break;

          case 2:
            message.app_key = reader.bytes();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    account: Uint8Array | null;
    app_key: Uint8Array | null;

    constructor(
      account: Uint8Array | null = null,
      app_key: Uint8Array | null = null
    ) {
      this.account = account;
      this.app_key = app_key;
    }
  }

  @unmanaged
  export class revoke_app_key_result {
    static encode(message: revoke_app_key_result, writer: Writer): void {}

    static decode(reader: Reader, length: i32): revoke_app_key_result {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new revoke_app_key_result();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    constructor() {}
  }

  export class anchor_version_arguments {
    static encode(message: anchor_version_arguments, writer: Writer): void {
      const unique_name_author = message.author;
      if (unique_name_author !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_author);
      }

      const unique_name_signer = message.signer;
      if (unique_name_signer !== null) {
        writer.uint32(18);
        writer.bytes(unique_name_signer);
      }

      const unique_name_at_uri = message.at_uri;
      if (unique_name_at_uri !== null) {
        writer.uint32(26);
        writer.string(unique_name_at_uri);
      }

      const unique_name_fingerprint = message.fingerprint;
      if (unique_name_fingerprint !== null) {
        writer.uint32(34);
        writer.bytes(unique_name_fingerprint);
      }

      const unique_name_previous_fingerprint = message.previous_fingerprint;
      if (unique_name_previous_fingerprint !== null) {
        writer.uint32(42);
        writer.bytes(unique_name_previous_fingerprint);
      }

      const unique_name_parent_post_id = message.parent_post_id;
      if (unique_name_parent_post_id !== null) {
        writer.uint32(50);
        writer.bytes(unique_name_parent_post_id);
      }

      const unique_name_parent_fingerprint = message.parent_fingerprint;
      if (unique_name_parent_fingerprint !== null) {
        writer.uint32(58);
        writer.bytes(unique_name_parent_fingerprint);
      }

      const unique_name_parent_author = message.parent_author;
      if (unique_name_parent_author !== null) {
        writer.uint32(66);
        writer.bytes(unique_name_parent_author);
      }
    }

    static decode(reader: Reader, length: i32): anchor_version_arguments {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new anchor_version_arguments();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.author = reader.bytes();
            break;

          case 2:
            message.signer = reader.bytes();
            break;

          case 3:
            message.at_uri = reader.string();
            break;

          case 4:
            message.fingerprint = reader.bytes();
            break;

          case 5:
            message.previous_fingerprint = reader.bytes();
            break;

          case 6:
            message.parent_post_id = reader.bytes();
            break;

          case 7:
            message.parent_fingerprint = reader.bytes();
            break;

          case 8:
            message.parent_author = reader.bytes();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    author: Uint8Array | null;
    signer: Uint8Array | null;
    at_uri: string | null;
    fingerprint: Uint8Array | null;
    previous_fingerprint: Uint8Array | null;
    parent_post_id: Uint8Array | null;
    parent_fingerprint: Uint8Array | null;
    parent_author: Uint8Array | null;

    constructor(
      author: Uint8Array | null = null,
      signer: Uint8Array | null = null,
      at_uri: string | null = null,
      fingerprint: Uint8Array | null = null,
      previous_fingerprint: Uint8Array | null = null,
      parent_post_id: Uint8Array | null = null,
      parent_fingerprint: Uint8Array | null = null,
      parent_author: Uint8Array | null = null
    ) {
      this.author = author;
      this.signer = signer;
      this.at_uri = at_uri;
      this.fingerprint = fingerprint;
      this.previous_fingerprint = previous_fingerprint;
      this.parent_post_id = parent_post_id;
      this.parent_fingerprint = parent_fingerprint;
      this.parent_author = parent_author;
    }
  }

  export class anchor_version_result {
    static encode(message: anchor_version_result, writer: Writer): void {
      const unique_name_value = message.value;
      if (unique_name_value !== null) {
        writer.uint32(10);
        writer.fork();
        version_entry.encode(unique_name_value, writer);
        writer.ldelim();
      }
    }

    static decode(reader: Reader, length: i32): anchor_version_result {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new anchor_version_result();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.value = version_entry.decode(reader, reader.uint32());
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    value: version_entry | null;

    constructor(value: version_entry | null = null) {
      this.value = value;
    }
  }

  export class get_account_arguments {
    static encode(message: get_account_arguments, writer: Writer): void {
      const unique_name_account = message.account;
      if (unique_name_account !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_account);
      }
    }

    static decode(reader: Reader, length: i32): get_account_arguments {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new get_account_arguments();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.account = reader.bytes();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    account: Uint8Array | null;

    constructor(account: Uint8Array | null = null) {
      this.account = account;
    }
  }

  export class get_account_result {
    static encode(message: get_account_result, writer: Writer): void {
      const unique_name_value = message.value;
      if (unique_name_value !== null) {
        writer.uint32(10);
        writer.fork();
        account_record.encode(unique_name_value, writer);
        writer.ldelim();
      }
    }

    static decode(reader: Reader, length: i32): get_account_result {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new get_account_result();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.value = account_record.decode(reader, reader.uint32());
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    value: account_record | null;

    constructor(value: account_record | null = null) {
      this.value = value;
    }
  }

  export class get_version_arguments {
    static encode(message: get_version_arguments, writer: Writer): void {
      const unique_name_fingerprint = message.fingerprint;
      if (unique_name_fingerprint !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_fingerprint);
      }

      const unique_name_author = message.author;
      if (unique_name_author !== null) {
        writer.uint32(18);
        writer.bytes(unique_name_author);
      }
    }

    static decode(reader: Reader, length: i32): get_version_arguments {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new get_version_arguments();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.fingerprint = reader.bytes();
            break;

          case 2:
            message.author = reader.bytes();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    fingerprint: Uint8Array | null;
    author: Uint8Array | null;

    constructor(
      fingerprint: Uint8Array | null = null,
      author: Uint8Array | null = null
    ) {
      this.fingerprint = fingerprint;
      this.author = author;
    }
  }

  export class get_version_result {
    static encode(message: get_version_result, writer: Writer): void {
      const unique_name_value = message.value;
      if (unique_name_value !== null) {
        writer.uint32(10);
        writer.fork();
        version_entry.encode(unique_name_value, writer);
        writer.ldelim();
      }
    }

    static decode(reader: Reader, length: i32): get_version_result {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new get_version_result();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.value = version_entry.decode(reader, reader.uint32());
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    value: version_entry | null;

    constructor(value: version_entry | null = null) {
      this.value = value;
    }
  }

  export class get_post_arguments {
    static encode(message: get_post_arguments, writer: Writer): void {
      const unique_name_post_id = message.post_id;
      if (unique_name_post_id !== null) {
        writer.uint32(10);
        writer.bytes(unique_name_post_id);
      }

      const unique_name_author = message.author;
      if (unique_name_author !== null) {
        writer.uint32(18);
        writer.bytes(unique_name_author);
      }
    }

    static decode(reader: Reader, length: i32): get_post_arguments {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new get_post_arguments();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.post_id = reader.bytes();
            break;

          case 2:
            message.author = reader.bytes();
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    post_id: Uint8Array | null;
    author: Uint8Array | null;

    constructor(
      post_id: Uint8Array | null = null,
      author: Uint8Array | null = null
    ) {
      this.post_id = post_id;
      this.author = author;
    }
  }

  export class get_post_result {
    static encode(message: get_post_result, writer: Writer): void {
      const unique_name_value = message.value;
      if (unique_name_value !== null) {
        writer.uint32(10);
        writer.fork();
        post_record.encode(unique_name_value, writer);
        writer.ldelim();
      }
    }

    static decode(reader: Reader, length: i32): get_post_result {
      const end: usize = length < 0 ? reader.end : reader.ptr + length;
      const message = new get_post_result();

      while (reader.ptr < end) {
        const tag = reader.uint32();
        switch (tag >>> 3) {
          case 1:
            message.value = post_record.decode(reader, reader.uint32());
            break;

          default:
            reader.skipType(tag & 7);
            break;
        }
      }

      return message;
    }

    value: post_record | null;

    constructor(value: post_record | null = null) {
      this.value = value;
    }
  }
}
