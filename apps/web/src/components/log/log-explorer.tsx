"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getLatestSth, listSthHistory, listLogEntries, type SignedTreeHead } from "@/api/log";
import { KeyFingerprint } from "@/components/keys/key-fingerprint";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { logText as t } from "@/lib/i18n/log";
import { ko } from "@/lib/i18n/ko";
import { LogComparison } from "./log-comparison";

export function LogExplorer() {
  const latest = useQuery({
    queryKey: ["log", "latest"],
    queryFn: ({ signal }) => getLatestSth(signal),
    retry: false,
    networkMode: "always",
  });
  if (latest.isError)
    return (
      <Card role="alert" className="space-y-3">
        <p>{t.unavailable}</p>
        <Button variant="outline" onClick={() => void latest.refetch()}>
          {ko.common.retry}
        </Button>
      </Card>
    );
  if (latest.isPending) return <p role="status">{ko.common.loading}</p>;
  if (!latest.data) return <Card>{t.empty}</Card>;
  return (
    <>
      {latest.isFetching && <p role="status">{ko.common.loading}</p>}
      <div hidden={latest.isFetching} inert={latest.isFetching} className="space-y-6">
        <Snapshot latest={latest.data} />
      </div>
    </>
  );
}

function Snapshot({ latest }: { latest: SignedTreeHead }) {
  const params = useSearchParams();
  const [olderEnd, setOlderEnd] = useState<number | null>(null);
  const end = Math.min(latest.treeSize, olderEnd ?? latest.treeSize);
  const start = Math.max(1, end - 99);
  const page = useQuery({
    queryKey: ["log", "history-with-entries", start, end, latest.signature],
    queryFn: async ({ signal }) => {
      const [heads, entries] = await Promise.all([
        listSthHistory(end < 2_147_483_647 ? end + 1 : undefined, signal),
        listLogEntries(start - 1, end - 1, signal),
      ]);
      const count = end - start + 1;
      if (heads.length !== count || entries.length !== count) throw new Error(t.historyError);
      return heads.map((head, index) => {
        const entry = entries[count - index - 1];
        if (
          head.treeSize !== end - index ||
          !entry ||
          entry.leafIndex !== head.treeSize - 1 ||
          (head.treeSize === latest.treeSize && head.signature !== latest.signature)
        )
          throw new Error(t.historyError);
        return { head, entry };
      });
    },
    networkMode: "always",
    retry: false,
  });
  return (
    <>
      <Card className="space-y-3">
        <h2 className="text-xl font-semibold">{t.latest}</h2>
        <p className="font-mono text-3xl text-primary">STH #{latest.treeSize}</p>
        <time className="block break-all font-mono text-sm" dateTime={latest.timestamp}>
          {latest.timestamp}
        </time>
        <HeadFields head={latest} />
      </Card>
      <LogComparison
        key={params.toString()}
        firstParams={params.getAll("first")}
        secondParams={params.getAll("second")}
        latest={latest}
        historyState={
          page.isError ? "error" : page.isFetching || page.isPending ? "pending" : "ready"
        }
        knownHeads={page.isSuccess ? page.data.map((row) => row.head) : []}
      />
      <Card className="min-w-0 space-y-4">
        <h2 className="text-xl font-semibold">{t.history}</h2>
        <p className="text-sm text-muted-foreground">{t.historyScope}</p>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            disabled={end >= latest.treeSize}
            onClick={() => setOlderEnd(end + 100 >= latest.treeSize ? null : end + 100)}
          >
            {t.newer}
          </Button>
          <Button variant="outline" disabled={start <= 1} onClick={() => setOlderEnd(start - 1)}>
            {t.older}
          </Button>
          <span className="font-mono text-sm text-muted-foreground">
            STH #{start}–{end}
          </span>
        </div>
        {page.isError ? (
          <div role="alert" className="space-y-2">
            <p>{t.historyError}</p>
            <Button variant="outline" onClick={() => void page.refetch()}>
              {ko.common.retry}
            </Button>
          </div>
        ) : page.isFetching || page.isPending ? (
          <p role="status">{ko.common.loading}</p>
        ) : (
          <ul className="divide-y divide-border">
            {page.data.map(({ head, entry }) => (
              <li key={head.treeSize}>
                <details className="py-3 text-sm">
                  <summary className="cursor-pointer">
                    <span className="ml-1 font-mono">STH #{head.treeSize}</span>
                    <span className="ml-3">{t.type[entry.type]}</span>
                    <time
                      className="mt-1 block break-all font-mono text-xs text-muted-foreground sm:ml-3 sm:inline"
                      dateTime={head.timestamp}
                    >
                      {head.timestamp}
                    </time>
                  </summary>
                  <div className="mt-3 space-y-3 border-l-2 border-border pl-3">
                    <HeadFields head={head} />
                    <p className="font-mono">Leaf index · {entry.leafIndex}</p>
                    <p>
                      Leaf hash · <KeyFingerprint value={entry.leafHash} copyLabel={t.copyHex} />
                    </p>
                    <p>{t.raw}</p>
                    <pre className="whitespace-pre-wrap break-all rounded bg-muted p-3 text-xs">
                      {entry.entryJson}
                    </pre>
                    <Link
                      href={`/log?first=${head.treeSize}&second=${latest.treeSize}#consistency`}
                      className="inline-block underline underline-offset-4"
                    >
                      {t.compareWithLatest}
                    </Link>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}

function HeadFields({ head }: { head: SignedTreeHead }) {
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 font-mono text-xs">
      <dt>Root hash</dt>
      <dd>
        <KeyFingerprint value={head.rootHash} copyLabel={t.copyHex} />
      </dd>
      <dt>Signature</dt>
      <dd>
        <KeyFingerprint value={head.signature} copyLabel={t.copyHex} />
      </dd>
    </dl>
  );
}
