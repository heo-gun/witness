import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import test from "node:test";
import { createConsistencyProof, leafHash, rootFromLeafHashes } from "@tlog/merkle";
import { bytesToHex, canonicalBytes } from "@tlog/shared";
import {
  getLatestSth,
  listLogEntries,
  listSthHistory,
  verifyLogConsistency,
} from "../src/api/log.ts";

const signer = generateKeyPairSync("ed25519");
const other = generateKeyPairSync("ed25519");
const leaves = Array.from({ length: 6 }, (_, i) => leafHash(Uint8Array.of(i)));
function signHead(
  treeSize,
  rootHash = bytesToHex(rootFromLeafHashes(leaves.slice(0, treeSize))),
  keys = signer,
) {
  const payload = { treeSize, timestamp: "2026-11-25T00:00:00.000Z", rootHash };
  return {
    ...payload,
    signature: sign(null, canonicalBytes(payload), keys.privateKey).toString("hex"),
  };
}

function serve(t, change = (_route, body) => body) {
  const previous = process.env.NEXT_PUBLIC_LOG_PUBLIC_KEY;
  process.env.NEXT_PUBLIC_LOG_PUBLIC_KEY = Buffer.from(
    signer.publicKey.export({ format: "jwk" }).x,
    "base64url",
  ).toString("hex");
  t.after(() => {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_LOG_PUBLIC_KEY;
    else process.env.NEXT_PUBLIC_LOG_PUBLIC_KEY = previous;
  });
  const heads = leaves.map((_, i) => signHead(i + 1)).reverse();
  const requests = [];
  t.mock.method(globalThis, "fetch", async (path, options) => {
    assert.equal(options.credentials, "omit");
    assert.equal(options.cache, "no-store");
    const url = new URL(path, "http://test/");
    const route = url.pathname.slice("/api/v1/log/".length);
    requests.push(route + url.search);
    const number = (name) => Number(url.searchParams.get(name));
    let body;
    if (route === "sth") body = heads[0];
    else if (route === "sth/history")
      body = heads.filter((h) => !number("before") || h.treeSize < number("before"));
    else if (route === "entries")
      body = leaves
        .map((h, i) => ({
          leafIndex: i,
          leafHash: bytesToHex(h),
          entryJson: String(i),
          type: "KEY_REGISTER",
          documentId: null,
        }))
        .slice(number("start"), number("end") + 1);
    else {
      assert.equal(route, "proof/consistency");
      const first = number("first"),
        second = number("second");
      body = {
        first,
        second,
        proof: createConsistencyProof(leaves.slice(0, second), first).map(bytesToHex),
      };
    }
    const adjusted = change(route, body, url);
    return adjusted instanceof Response ? adjusted : Response.json(adjusted);
  });
  return requests;
}

test("public log authenticates both selected historical checkpoints and their consistency proof", async (t) => {
  const requests = serve(t);
  assert.equal((await getLatestSth()).treeSize, 6);
  assert.deepEqual(
    (await listSthHistory(4)).map((h) => h.treeSize),
    [3, 2, 1],
  );
  assert.deepEqual(
    (await listLogEntries(2, 4)).map((e) => e.leafIndex),
    [2, 3, 4],
  );
  const { first, second, proof } = await verifyLogConsistency(3, 5);
  assert.equal(first.treeSize, 3);
  assert.equal(second.treeSize, 5);
  assert.ok(proof.length);
  assert.ok(requests.includes("sth/history?before=6"));
  const same = await verifyLogConsistency(3, 3, undefined, [first, first]);
  assert.deepEqual(same, { first, second: first, proof: [] });
  assert.equal(requests.at(-1), "proof/consistency?first=3&second=3");
});

test("an empty log has no latest head", async (t) => {
  serve(t, (route, body) => (route === "sth" ? new Response(null, { status: 204 }) : body));
  assert.equal(await getLatestSth(), null);
});

for (const [name, routeToChange, adjust] of [
  ["a checkpoint for a different tree size", "sth/history", (rows) => rows.slice(1)],
  [
    "untrusted historical signer",
    "sth/history",
    (rows) => [signHead(rows[0].treeSize, undefined, other)],
  ],
  [
    "tampering with an old checkpoint",
    "sth/history",
    (rows) => [{ ...rows[0], timestamp: "2026-12-01T00:00:00.000Z" }],
  ],
  [
    "two authentic but inconsistent roots",
    "sth/history",
    (rows) => [rows[0].treeSize === 3 ? signHead(3, "ab".repeat(32)) : rows[0]],
  ],
  ["proof position substitution", "proof/consistency", (p) => ({ ...p, second: 6 })],
  [
    "wrong proof hash",
    "proof/consistency",
    (p) => ({ ...p, proof: ["aa".repeat(32), ...p.proof.slice(1)] }),
  ],
  ["truncated proof", "proof/consistency", (p) => ({ ...p, proof: p.proof.slice(1) })],
  [
    "oversized proof",
    "proof/consistency",
    (p) => ({ ...p, proof: Array(55).fill("ab".repeat(32)) }),
  ],
]) {
  test(`consistency rejects ${name}`, async (t) => {
    serve(t, (route, body) => (route === routeToChange ? adjust(body) : body));
    await assert.rejects(verifyLogConsistency(3, 5));
  });
}

test("proofs stay bound to the selected, displayed checkpoints", async (t) => {
  serve(t);
  const fork = signHead(3, "ab".repeat(32));
  await assert.rejects(verifyLogConsistency(3, 5, undefined, [fork]));
  await assert.rejects(verifyLogConsistency(3, 3, undefined, [fork, signHead(3)]));
  await assert.rejects(verifyLogConsistency(3, 5, undefined, [signHead(3, undefined, other)]));
});

test("equal checkpoints require an empty consistency path", async (t) => {
  serve(t, (route, body) =>
    route === "proof/consistency" ? { ...body, proof: ["ab".repeat(32)] } : body,
  );
  await assert.rejects(verifyLogConsistency(3, 3));
});

test("out-of-range selections never issue network requests", async (t) => {
  const requests = serve(t);
  for (const pair of [
    [0, 1],
    [5, 3],
    [1, 2 ** 31],
    [1.5, 2],
  ])
    await assert.rejects(verifyLogConsistency(...pair));
  assert.deepEqual(requests, []);
});

test("history authenticates every listed head", async (t) => {
  serve(t, (route, body) =>
    route === "sth/history" ? [signHead(3), signHead(2, undefined, other)] : body,
  );
  await assert.rejects(listSthHistory(4));
});

test("history cannot include a head equal to the exclusive cursor", async (t) => {
  serve(t, (route, body) => (route === "sth/history" ? [signHead(3)] : body));
  await assert.rejects(listSthHistory(3));
});

test("entry list does not silently skip a missing index", async (t) => {
  serve(t, (route, body) => (route === "entries" ? [body[0], body[0]] : body));
  await assert.rejects(listLogEntries(0, 1));
});
