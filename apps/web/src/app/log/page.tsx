import { Suspense } from "react";
import { LogExplorer } from "@/components/log/log-explorer";
import { logText as t } from "@/lib/i18n/log";
import { ko } from "@/lib/i18n/ko";

export const metadata = { title: t.title };

export default function LogPage() {
  return (
    <main id="main-content" className="mx-auto max-w-4xl space-y-6 px-5 py-10 sm:px-8 sm:py-14">
      <h1 className="text-4xl font-semibold tracking-tight text-primary sm:text-5xl">
        {t.headline}
      </h1>
      <Suspense fallback={<p role="status">{ko.common.loading}</p>}>
        <LogExplorer />
      </Suspense>
    </main>
  );
}
