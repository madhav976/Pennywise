"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { intFmt } from "../chart-formatters";

export interface TooltipRow {
  color: string;
  label: string;
  value: string | number;
}

export interface TooltipContentProps {
  title?: string;
  rows: TooltipRow[];
  /** Optional additional content (e.g., markers) */
  children?: ReactNode;
}

export interface TooltipHeaderProps {
  children: ReactNode;
  className?: string;
}

/**
 * Popover-style header row: medium-weight label separated from the body by a
 * full-width border. Use it at the top of custom `ChartTooltip` `content`.
 */
export function TooltipHeader({ children, className }: TooltipHeaderProps) {
  return (
    <div
      className={cn(
        "border-b border-white/15 px-3 py-1.5 text-left font-semibold text-[#DFFF52] text-[11px] leading-tight tracking-tight",
        className
      )}
    >
      {children}
    </div>
  );
}

TooltipHeader.displayName = "TooltipHeader";

export function TooltipContent({ title, rows, children }: TooltipContentProps) {
  const hasBody = rows.length > 0 || Boolean(children);
  return (
    <div>
      {title && <TooltipHeader>{title}</TooltipHeader>}
      {hasBody && (
        <div className="px-3 py-2">
          {rows.length > 0 && (
            <div className="space-y-1.5">
              {rows.map((row) => {
                const isDarkPrimaryDot =
                  row.color === "var(--chart-line-primary)" ||
                  row.color === "#191B19";
                const resolvedDotColor = isDarkPrimaryDot
                  ? "#DFFF52"
                  : row.color;
                return (
                  <div
                    className="flex items-center justify-between gap-3"
                    key={`${row.label}-${row.color}`}
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span
                        className="size-2 shrink-0 rounded-full ring-1 ring-white/30"
                        style={{ backgroundColor: resolvedDotColor }}
                      />
                      <span className="truncate text-[#E7EBE5] text-[11px] font-medium">
                        {row.label}
                      </span>
                    </div>
                    <span className="text-right font-bold text-white text-[11px] tabular-nums shrink-0">
                      {typeof row.value === "number"
                        ? intFmt(row.value)
                        : row.value}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {children && (
            <div
              className={
                rows.length > 0
                  ? "mt-1.5 transition-opacity duration-200 ease-out"
                  : "transition-opacity duration-200 ease-out"
              }
            >
              {children}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

TooltipContent.displayName = "TooltipContent";

export default TooltipContent;
