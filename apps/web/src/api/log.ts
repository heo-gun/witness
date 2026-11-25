import { verifyConsistency } from "@tlog/merkle";
import { API_PREFIX, hexToBytes, isLowercaseHex } from "@tlog/shared";
import { verifySignedTreeHead, type SignedTreeHead } from "../lib/crypto/sth.ts";

export type { SignedTreeHead } from "../lib/crypto/sth.ts";
export interface LogEntry {
  leafIndex: number;
  leafHash: string;
  entryJson: string;
  type: "ISSUE" | "REVOKE" | "KEY_REGISTER" | "KEY_REVOKE";
  documentId: string | null;
}

function requireLog(condition: unknown): asserts condition {
  if (!condition) throw new Error("Invalid log evidence");
}

async function requestLog(path: string, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(15_000);
  const response = await fetch(`${API_PREFIX}/log/${path}`, {
    cache: "no-store",
    credentials: "omit",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) throw new Error(`Log request failed (${response.status})`);
  return response;
}

export async function getLatestSth(signal?: AbortSignal) {
  const response = await requestLog("sth", signal);
  return response.status === 204 ? null : verifySignedTreeHead(await response.json());
}

function historyPath(before?: number) {
  return before === undefined ? "sth/history" : `sth/history?before=${before}`;
}

export async function listSthHistory(before?: number, signal?: AbortSignal) {
  const response = await requestLog(historyPath(before), signal);
  const page: SignedTreeHead[] = await response.json();
  requireLog(Array.isArray(page) && page.length <= 100);
  const heads = await Promise.all(page.map(verifySignedTreeHead));
  let previous = before;
  for (const head of heads) {
    requireLog(previous === undefined || head.treeSize < previous);
    previous = head.treeSize;
  }
  return heads;
}

// A listed row is authenticated only after an inclusion proof or a full root check.
export async function listLogEntries(start: number, end: number, signal?: AbortSignal) {
  requireLog(
    Number.isSafeInteger(start) &&
      Number.isSafeInteger(end) &&
      start >= 0 &&
      end >= start &&
      end - start < 100,
  );
  const response = await requestLog(`entries?start=${start}&end=${end}`, signal);
  const rows: LogEntry[] = await response.json();
  requireLog(Array.isArray(rows) && rows.length === end - start + 1);
  for (const [offset, row] of rows.entries()) {
    requireLog(
      row.leafIndex === start + offset &&
        isLowercaseHex(row.leafHash, 32) &&
        typeof row.entryJson === "string" &&
        ["ISSUE", "REVOKE", "KEY_REGISTER", "KEY_REVOKE"].includes(row.type) &&
        (row.documentId === null || typeof row.documentId === "string"),
    );
  }
  return rows;
}

export async function getInclusionProof(leafIndex: number, treeSize: number, signal?: AbortSignal) {
  const response = await requestLog(
    `proof/inclusion?leafIndex=${leafIndex}&treeSize=${treeSize}`,
    signal,
  );
  return (await response.json()) as { leafIndex: number; treeSize: number; auditPath: string[] };
}

async function selectedHead(size: number, known: readonly SignedTreeHead[], signal?: AbortSignal) {
  const displayed = known.filter((head) => head.treeSize === size);
  const first = displayed[0];
  if (first) {
    requireLog(
      displayed.every(
        (head) =>
          head.rootHash === first.rootHash &&
          head.signature === first.signature &&
          head.timestamp === first.timestamp,
      ),
    );
    return verifySignedTreeHead(first);
  }
  const before = size === 2_147_483_647 ? undefined : size + 1;
  const response = await requestLog(historyPath(before), signal);
  const page: SignedTreeHead[] = await response.json();
  requireLog(Array.isArray(page) && page.length <= 100 && page[0]?.treeSize === size);
  return verifySignedTreeHead(page[0]);
}

export async function verifyLogConsistency(
  first: number,
  second: number,
  signal?: AbortSignal,
  knownHeads: readonly SignedTreeHead[] = [],
) {
  requireLog(
    Number.isInteger(first) &&
      Number.isInteger(second) &&
      first >= 1 &&
      first <= second &&
      second <= 2_147_483_647,
  );
  const oldHead = selectedHead(first, knownHeads, signal);
  const [oldTree, newTree, response] = await Promise.all([
    oldHead,
    first === second ? oldHead : selectedHead(second, knownHeads, signal),
    requestLog(`proof/consistency?first=${first}&second=${second}`, signal),
  ]);
  const path: { first: number; second: number; proof: string[] } = await response.json();
  requireLog(
    path.first === first &&
      path.second === second &&
      Array.isArray(path.proof) &&
      path.proof.length <= 54,
  );
  requireLog(
    verifyConsistency({
      firstSize: first,
      secondSize: second,
      firstRoot: hexToBytes(oldTree.rootHash, 32),
      secondRoot: hexToBytes(newTree.rootHash, 32),
      proof: path.proof.map((node) => hexToBytes(node, 32)),
    }),
  );
  return { first: oldTree, second: newTree, proof: path.proof };
}
