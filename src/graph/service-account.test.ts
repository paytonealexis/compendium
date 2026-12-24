import { generateKeyPairSync, createSign, createVerify } from "node:crypto";
import { describe, expect, it } from "vitest";
import { parseServiceAccount } from "./service-account";
import { GraphBuildError } from "./types";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();

describe("parseServiceAccount", () => {
  it("reads a normal JSON key and turns escaped newlines into a PEM", () => {
    const raw = JSON.stringify({ client_email: "sheets@example.iam.gserviceaccount.com", private_key: pem });
    const account = parseServiceAccount(raw);
    expect(account.client_email).toBe("sheets@example.iam.gserviceaccount.com");
    expect(account.private_key.startsWith("-----BEGIN PRIVATE KEY-----")).toBe(true);
    const signer = createSign("RSA-SHA256");
    signer.update("compendium");
    const signature = signer.sign(account.private_key);
    const verifier = createVerify("RSA-SHA256");
    verifier.update("compendium");
    expect(verifier.verify(account.private_key, signature)).toBe(true);
  });

  it("accepts a key whose PEM contains real newlines", () => {
    const broken = JSON.stringify({ client_email: "sheets@example.iam.gserviceaccount.com", private_key: pem }).replace(
      /\\n/g,
      "\n",
    );
    expect(() => JSON.parse(broken)).toThrow();
    const account = parseServiceAccount(broken);
    const signer = createSign("RSA-SHA256");
    signer.update("compendium");
    expect(signer.sign(account.private_key).byteLength).toBeGreaterThan(0);
  });

  it("rejects a missing value and a JSON object without the key fields", () => {
    expect(() => parseServiceAccount(undefined)).toThrow(GraphBuildError);
    expect(() => parseServiceAccount('{"type":"service_account"}')).toThrow(/client_email or private_key/);
  });
});