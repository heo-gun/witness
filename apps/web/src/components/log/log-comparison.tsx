"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { verifyLogConsistency, type SignedTreeHead } from "@/api/log";
import { KeyFingerprint } from "@/components/keys/key-fingerprint";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { logText as t } from "@/lib/i18n/log";

interface Selection {
  firstParams: string[];
  secondParams: string[];
  latest: SignedTreeHead;
  knownHeads: SignedTreeHead[];
  historyState: "error" | "pending" | "ready";
}

export function LogComparison({
  firstParams,
  secondParams,
  latest,
  knownHeads,
  historyState,
}: Selection) {
  const submitted = firstParams.length > 0 || secondParams.length > 0;
  const [first, setFirst] = useState(firstParams[0] ?? (submitted ? "" : "1"));
  const [second, setSecond] = useState(
    secondParams[0] ?? (submitted ? "" : String(latest.treeSize)),
  );
  const a = Number(first),
    b = Number(second);
  const valid =
    /^[1-9]\d*$/.test(first) && /^[1-9]\d*$/.test(second) && a <= b && b <= latest.treeSize;
  const sameUrl =
    firstParams.length === 1 &&
    secondParams.length === 1 &&
    first === firstParams[0] &&
    second === secondParams[0];
  const selectedHeads = [latest, ...knownHeads].filter(
    (head) => head.treeSize === a || head.treeSize === b,
  );
  const proof = useQuery({
    queryKey: ["log", "consistency", a, b, selectedHeads],
    queryFn: ({ signal }) => verifyLogConsistency(a, b, signal, selectedHeads),
    enabled: sameUrl && valid && historyState === "ready",
    networkMode: "always",
    retry: false,
  });
  const repeated = firstParams.length > 1 || secondParams.length > 1;
  return (
    <Card id="consistency" className="space-y-4">
      <h2 className="text-xl font-semibold">{t.compare}</h2>
      <p className="text-sm text-muted-foreground">{t.compareHint}</p>
      <form
        className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]"
        onSubmit={(event) => {
          event.preventDefault();
          if (!valid || historyState !== "ready") return;
          if (sameUrl) void proof.refetch();
          else window.history.pushState(null, "", `/log?first=${a}&second=${b}#consistency`);
        }}
      >
        <label className="space-y-1 text-sm">
          <span>{t.first}</span>
          <Input
            type="number"
            name="first"
            min={1}
            max={latest.treeSize}
            required
            value={first}
            onChange={(event) => setFirst(event.target.value)}
          />
        </label>
        <label className="space-y-1 text-sm">
          <span>{t.second}</span>
          <Input
            type="number"
            name="second"
            min={1}
            max={latest.treeSize}
            required
            value={second}
            onChange={(event) => setSecond(event.target.value)}
          />
        </label>
        <Button
          type="submit"
          disabled={!valid || historyState !== "ready" || (sameUrl && proof.isFetching)}
        >
          {t.run}
        </Button>
      </form>
      {(!valid || repeated) && (
        <p role="alert" className="text-sm text-destructive">
          {t.rangeError}
        </p>
      )}
      {sameUrl && valid && (
        <div aria-live="polite" className="space-y-2">
          {historyState === "error" ? (
            <p role="alert" className="font-semibold text-destructive">
              {t.failed}
            </p>
          ) : historyState === "pending" || proof.isPending || proof.isFetching ? (
            <p role="status">{t.verifying}</p>
          ) : proof.isError ? (
            <p className="font-semibold text-destructive" role="alert">
              {t.failed}
            </p>
          ) : (
            <>
              <p className="font-semibold text-valid">
                {t.valid} · STH #{proof.data.first.treeSize} → #{proof.data.second.treeSize}
              </p>
              <details className="text-sm">
                <summary className="cursor-pointer">
                  Consistency proof · {proof.data.proof.length}
                </summary>
                <dl className="mt-2 font-mono text-xs">
                  {[proof.data.first, proof.data.second].map((head, i) => (
                    <div key={i} className="flex flex-wrap items-baseline gap-2">
                      <dt>STH #{head.treeSize}</dt>
                      <dd>
                        <KeyFingerprint value={head.rootHash} copyLabel={t.copyHex} />
                      </dd>
                    </div>
                  ))}
                </dl>
                <pre className="mt-2 whitespace-pre-wrap break-all rounded bg-muted p-3 text-xs">
                  {JSON.stringify(proof.data.proof, null, 2)}
                </pre>
              </details>
            </>
          )}
        </div>
      )}
    </Card>
  );
}
