"use client";

import { useState } from "react";
import { AlertTriangle, Download, RotateCw, Table2, BarChart3 } from "lucide-react";
import { Button, Card, Skeleton } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { csvFilename, downloadCsv, toCsv, type CsvValue } from "@/lib/insights/csv";
import { CHART_HEIGHT } from "./chart-theme";

/** One column of a chart's data: raw value for the CSV, formatted text for the table view. */
export type DataColumn<T> = {
  header: string;
  value: (row: T) => CsvValue;
  display?: (row: T) => string;
  numeric?: boolean;
};

export type ChartCardProps<T> = {
  title: string;
  /** One line under the title: what is counted, and how. */
  description?: string;
  /** The chart's headline figure (sum, last value, average…) and what it is. */
  total?: { value: string; label: string };
  /** The rows behind the chart: table view and CSV export. */
  rows: readonly T[];
  columns: readonly DataColumn<T>[];
  /** CSV file name parts. */
  exportName: string;
  exportRange: { from: string; to: string; granularity?: string };
  loading?: boolean;
  /** Data is being refetched for new controls: the previous chart stays, dimmed. */
  refreshing?: boolean;
  error?: Error | null;
  onRetry?: () => void;
  /** Message shown instead of the chart when there is nothing to plot. */
  empty?: string | null;
  /** The chart, rendered at {@link CHART_HEIGHT}. */
  children: React.ReactNode;
  className?: string;
};

/**
 * The frame of every Insights chart: title, headline total, CSV export, a table view (the
 * accessible alternative to the chart, with the same values), and loading / empty / error states.
 */
export function ChartCard<T>({
  title,
  description,
  total,
  rows,
  columns,
  exportName,
  exportRange,
  loading,
  refreshing,
  error,
  onRetry,
  empty,
  children,
  className,
}: ChartCardProps<T>) {
  const [view, setView] = useState<"chart" | "table">("chart");
  const hasData = !loading && !error && rows.length > 0;

  return (
    <Card className={cn("flex flex-col gap-3 p-4", className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-zinc-900">{title}</h3>
          {description && <p className="mt-0.5 text-xs text-zinc-500">{description}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => setView(view === "chart" ? "table" : "chart")}
            disabled={!hasData}
            className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-40 cursor-pointer disabled:cursor-default"
            title={view === "chart" ? "Show as table" : "Show as chart"}
            aria-label={view === "chart" ? `Show ${title} as table` : `Show ${title} as chart`}
          >
            {view === "chart" ? <Table2 className="h-4 w-4" /> : <BarChart3 className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => downloadCsv(csvFilename(exportName, exportRange), toCsv(columns, rows))}
            disabled={!hasData}
            className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-40 cursor-pointer disabled:cursor-default"
            title="Download CSV"
            aria-label={`Download ${title} as CSV`}
          >
            <Download className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="min-h-[3.25rem]">
        {loading ? (
          <Skeleton className="h-8 w-24" />
        ) : total && !error ? (
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-zinc-900">{total.value}</span>
            <span className="text-xs text-zinc-500">{total.label}</span>
          </div>
        ) : null}
      </div>

      <div
        className={cn("relative transition-opacity", refreshing && "opacity-50")}
        style={{ minHeight: CHART_HEIGHT }}
        aria-busy={loading || refreshing || undefined}
      >
        {loading ? (
          <Skeleton className="w-full" style={{ height: CHART_HEIGHT }} />
        ) : error ? (
          <div className="flex flex-col items-center justify-center gap-2 text-center" style={{ height: CHART_HEIGHT }}>
            <AlertTriangle className="h-5 w-5 text-zinc-400" aria-hidden />
            <p className="max-w-sm text-sm text-zinc-600">Could not load this chart: {error.message}</p>
            {onRetry && (
              <Button variant="secondary" className="px-2.5 py-1 text-xs" onClick={onRetry}>
                <RotateCw className="h-3.5 w-3.5" /> Retry
              </Button>
            )}
          </div>
        ) : view === "table" ? (
          <DataTable rows={rows} columns={columns} />
        ) : empty ? (
          <div className="flex items-center justify-center text-sm text-zinc-500" style={{ height: CHART_HEIGHT }}>
            {empty}
          </div>
        ) : (
          children
        )}
      </div>
    </Card>
  );
}

function DataTable<T>({ rows, columns }: { rows: readonly T[]; columns: readonly DataColumn<T>[] }) {
  return (
    <div className="overflow-auto rounded-md border border-zinc-100" style={{ maxHeight: CHART_HEIGHT }}>
      <table className="w-full text-xs">
        <thead className="sticky top-0 bg-zinc-50 text-zinc-500">
          <tr>
            {columns.map((c) => (
              <th key={c.header} scope="col" className={cn("px-2 py-1.5 font-medium", c.numeric ? "text-right" : "text-left")}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100 text-zinc-800">
          {rows.map((row, i) => (
            <tr key={i}>
              {columns.map((c) => {
                const text = c.display ? c.display(row) : String(c.value(row) ?? "");
                return (
                  <td key={c.header} className={cn("px-2 py-1", c.numeric && "text-right tabular-nums")}>
                    {text}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
