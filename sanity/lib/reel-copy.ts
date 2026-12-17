import type { SanityClient } from "sanity";

// The public reel keeps its original PBKDF2 verifier. Store only ciphertext
// under a non-public dotted ID, with a separate key in the signed-in user's
// project preferences. No passwords or keys in localStorage or public queries.
const utf8 = new TextEncoder();
function hex(bytes: Uint8Array) {
  return Array.from(bytes, (n) => n.toString(16).padStart(2, "0")).join("");
}
function unhex(value: string) {
  if (!/^(?:[0-9a-f]{2})+$/.test(value)) throw new Error("Invalid encrypted copy");
  return Uint8Array.from(value.match(/../g)!, (pair) => parseInt(pair, 16));
}

export async function hashPassword(password: string, salt = crypto.getRandomValues(new Uint8Array(16))) {
  const iterations = 210_000;
  const key = await crypto.subtle.importKey("raw", utf8.encode(password), "PBKDF2", false, ["deriveBits"]);
  const digest = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
  return `pbkdf2:${iterations}:${hex(salt)}:${hex(new Uint8Array(digest))}`;
}

export async function matchesPassword(password: string, hash: string) {
  const match = /^pbkdf2:210000:([0-9a-f]{32}):[0-9a-f]{64}$/.exec(hash);
  return !!match && await hashPassword(password, unhex(match[1])) === hash;
}

type PrivateCopy = { binding: string; iv: string; sealed: string };
type Pair = { key: string; value: string | null };

async function fingerprint(values: string[]) {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", utf8.encode(JSON.stringify(values)))));
}

export function reelCopyStore(client: SanityClient, user: string, reel: string) {
  const { projectId, dataset } = client.config();
  async function location() {
    if (!user || !reel || !projectId || !dataset) throw new Error("Missing Studio identity");
    const scope = await fingerprint([projectId, dataset, user, reel]);
    return { id: `reelCopy.${scope}`, key: `reelCopy-${scope.slice(0, 40)}` };
  }

  // Use the authenticated API directly. Studio's preference hook also caches
  // its values in localStorage, which is inappropriate for encryption keys.
  async function readKey(key: string) {
    const pairs = await client.request<Pair[] | null>({ uri: `/users/me/keyvalue/${key}` });
    return pairs?.find((pair) => pair?.key === key)?.value;
  }

  async function encryptionKey(key: string, create: boolean) {
    let raw = await readKey(key);
    if (!raw && create) {
      raw = hex(crypto.getRandomValues(new Uint8Array(32)));
      await client.request({ method: "PUT", uri: "/users/me/keyvalue", body: [{ key, value: raw }] });
      if (await readKey(key) !== raw) throw new Error("Could not confirm private key");
    }
    if (!raw || raw.length !== 64) throw new Error("Missing private key");
    return crypto.subtle.importKey("raw", unhex(raw), "AES-GCM", false, ["encrypt", "decrypt"]);
  }

  return {
    async save(hash: string, password: string) {
      const { id, key } = await location();
      const binding = await fingerprint([id, hash]);
      const secret = await encryptionKey(key, true);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const sealed = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv, additionalData: utf8.encode(binding) }, secret, utf8.encode(password),
      );
      await client.createOrReplace({
        _id: id, _type: "reelCopy", binding, iv: hex(iv), sealed: hex(new Uint8Array(sealed)),
      });
    },
    async load(hash: string) {
      const { id, key } = await location();
      const copy = await client.getDocument<PrivateCopy>(id);
      const binding = await fingerprint([id, hash]);
      if (!copy || copy.binding !== binding) return;
      const secret = await encryptionKey(key, false);
      const plain = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: unhex(copy.iv), additionalData: utf8.encode(binding) }, secret, unhex(copy.sealed),
      );
      const password = new TextDecoder().decode(plain);
      if (!await matchesPassword(password, hash)) throw new Error("Incorrect saved copy");
      return password;
    },
    async remove() {
      const { id, key } = await location();
      if (!await client.getDocument<PrivateCopy>(id)) return;
      await client.delete(id);
      await client.request({ method: "PUT", uri: "/users/me/keyvalue", body: [{ key, value: null }] });
    },
  };
}
