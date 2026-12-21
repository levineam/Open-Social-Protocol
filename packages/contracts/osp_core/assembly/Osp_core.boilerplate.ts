import { System, Protobuf, authority } from "@koinos/sdk-as";
import { osp_core } from "./proto/osp_core";

export class Osp_core {
  register(args: osp_core.register_arguments): osp_core.register_result {
    // const account = args.account;
    // const at_did = args.at_did;

    // YOUR CODE HERE

    const res = new osp_core.register_result();

    return res;
  }

  add_app_key(
    args: osp_core.add_app_key_arguments
  ): osp_core.add_app_key_result {
    // const account = args.account;
    // const app_key = args.app_key;
    // const expires_at = args.expires_at;

    // YOUR CODE HERE

    const res = new osp_core.add_app_key_result();

    return res;
  }

  revoke_app_key(
    args: osp_core.revoke_app_key_arguments
  ): osp_core.revoke_app_key_result {
    // const account = args.account;
    // const app_key = args.app_key;

    // YOUR CODE HERE

    const res = new osp_core.revoke_app_key_result();

    return res;
  }

  anchor_version(
    args: osp_core.anchor_version_arguments
  ): osp_core.anchor_version_result {
    // const author = args.author;
    // const signer = args.signer;
    // const at_uri = args.at_uri;
    // const fingerprint = args.fingerprint;
    // const previous_fingerprint = args.previous_fingerprint;
    // const parent_post_id = args.parent_post_id;
    // const parent_fingerprint = args.parent_fingerprint;
    // const parent_author = args.parent_author;

    // YOUR CODE HERE

    const res = new osp_core.anchor_version_result();
    // res.value = ;

    return res;
  }

  get_account(
    args: osp_core.get_account_arguments
  ): osp_core.get_account_result {
    // const account = args.account;

    // YOUR CODE HERE

    const res = new osp_core.get_account_result();
    // res.value = ;

    return res;
  }

  get_version(
    args: osp_core.get_version_arguments
  ): osp_core.get_version_result {
    // const fingerprint = args.fingerprint;
    // const author = args.author;

    // YOUR CODE HERE

    const res = new osp_core.get_version_result();
    // res.value = ;

    return res;
  }

  get_post(args: osp_core.get_post_arguments): osp_core.get_post_result {
    // const post_id = args.post_id;
    // const author = args.author;

    // YOUR CODE HERE

    const res = new osp_core.get_post_result();
    // res.value = ;

    return res;
  }
}
