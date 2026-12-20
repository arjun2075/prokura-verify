import { createPrivateKey, generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { GuardKeys, KeyPair } from "./types.js";

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function b58(bytes: Uint8Array): string {
  const hex = Buffer.from(bytes).toString("hex");
  let n = BigInt("0x" + (hex || "0"));
  let s = "";
  while (n > 0n) {
    s = B58[Number(n % 58n)] + s;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    s = "1" + s;
  }
  return s || "1";
}

/** did:key for a 32-byte Ed25519 public key (multicodec 0xed01, base58btc). */
export function ed25519DidKey(publicKey: Uint8Array): string {
  return "did:key:z" + b58(Buffer.concat([Buffer.from([0xed, 0x01]), Buffer.from(publicKey)]));
}

function publicRaw(key: KeyObject): Uint8Array {
  const jwk = key.export({ format: "jwk" });
  if (!jwk.x) throw new Error("Ed25519 public key has no x");
  return Buffer.from(jwk.x, "base64url");
}

function newPair(): { pair: KeyPair; privateKey: KeyObject } {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const pkcs8 = privateKey.export({ format: "der", type: "pkcs8" });
  return {
    privateKey,
    pair: {
      did: ed25519DidKey(publicRaw(publicKey)),
      privateKeyPkcs8: Buffer.from(pkcs8).toString("base64"),
    },
  };
}

export function generateKeys(): GuardKeys {
  return { server: newPair().pair, agent: newPair().pair };
}

export function loadPrivateKey(pair: KeyPair): KeyObject {
  return createPrivateKey({ key: Buffer.from(pair.privateKeyPkcs8, "base64"), format: "der", type: "pkcs8" });
}

/** Load keys from disk, or generate and persist them. Zero signup: keys stay local. */
export function loadOrCreateKeys(path: string): GuardKeys {
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as GuardKeys;
    if (parsed?.server?.did && parsed?.server?.privateKeyPkcs8 && parsed?.agent?.did && parsed?.agent?.privateKeyPkcs8) {
      return parsed;
    }
    throw new Error(`key file ${path} is missing server or agent keys`);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  const keys = generateKeys();
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(keys, null, 2) + "\n", { mode: 0o600 });
  return keys;
}

const b64urlPadded = (b: Uint8Array) => {
  const s = Buffer.from(b).toString("base64url");
  return s + "=".repeat((4 - (s.length % 4)) % 4);
};

/** Ed25519 signature as base64url with '=' padding (Nachweis §1). */
export function signBytes(message: Uint8Array, key: KeyObject): string {
  return b64urlPadded(sign(null, message, key));
}

export function signHash(hashHex: string, key: KeyObject): string {
  return signBytes(Buffer.from(hashHex, "hex"), key);
}
