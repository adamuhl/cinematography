import assert from "node:assert/strict";
import { hashPassword, matchesPassword, reelCopyStore } from "../sanity/lib/reel-copy.ts";

const documents = new Map();
const accounts = new Map();
function studio(account, dataset = "production") {
  if (!accounts.has(account)) accounts.set(account, new Map());
  const preferences = accounts.get(account);
  return {
    config: () => ({ projectId: "test", dataset }),
    async request({ method, uri, body }) {
      if (method === "PUT") {
        assert.equal(uri, "/users/me/keyvalue");
        for (const { key, value } of body) preferences.set(key, value);
        return body;
      }
      assert.ok(uri.startsWith("/users/me/keyvalue/"));
      const key = uri.split("/").pop();
      return preferences.has(key) ? [{ key, value: preferences.get(key) }] : [];
    },
    async getDocument(id) { return documents.get(id); },
    async createOrReplace(doc) {
      assert.match(doc._id, /^reelCopy\.[a-f0-9]+$/);
      documents.set(doc._id, doc);
    },
    async delete(id) { documents.delete(id); },
  };
}

const account = "owner";
const reel = "reel-1";
const password = "mock test password 🏔";
const hash = await hashPassword(password);
const reopen = () => reelCopyStore(studio(account), account, reel);
assert.equal(await reopen().load(hash), undefined);
assert.ok(await matchesPassword(password, hash));
assert.ok(!await matchesPassword("different", hash));
assert.ok(!await matchesPassword(password, "malformed"));
await reopen().save(hash, password);
assert.equal(await reopen().load(hash), password);
assert.ok(!JSON.stringify([...documents.values()]).includes(password));
assert.ok(!JSON.stringify([...accounts.get(account).values()]).includes(password));
assert.equal(await reelCopyStore(studio("other"), "other", reel).load(hash), undefined);
await assert.rejects(reelCopyStore(studio("other"), account, reel).load(hash));
assert.equal(await reelCopyStore(studio(account), account, "duplicate").load(hash), undefined);
assert.equal(await reelCopyStore(studio(account, "test"), account, reel).load(hash), undefined);
const [doc] = documents.values();
documents.set(doc._id, { ...doc, sealed: "00" + doc.sealed });
await assert.rejects(reopen().load(hash));
const replacement = "new mock password";
const nextHash = await hashPassword(replacement);
await reopen().save(nextHash, replacement);
assert.equal(await reopen().load(hash), undefined);
assert.equal(await reopen().load(nextHash), replacement);
await reopen().remove();
assert.equal(await reopen().load(nextHash), undefined);
assert.equal(documents.size, 0);
assert.ok([...accounts.get(account).values()].every((value) => value === null));
console.log("Encrypted reel copies, account isolation, tampering, replacement and removal verified.");
