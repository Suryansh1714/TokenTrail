import { createHash, randomBytes } from "crypto";

export interface GeneratedApiKey {
  plaintext: string;
  hash: string;
  prefix: string;
}

export function hashApiKey(rawKey: string): string {
  return createHash("sha256").update(rawKey.trim()).digest("hex");
}

export function generateWorkspaceApiKey(): GeneratedApiKey {
  const token = randomBytes(20).toString("hex");
  const plaintext = `tt_live_${token}`;
  const hash = hashApiKey(plaintext);
  const prefix = `${plaintext.slice(0, 14)}...${plaintext.slice(-4)}`;
  return { plaintext, hash, prefix };
}
