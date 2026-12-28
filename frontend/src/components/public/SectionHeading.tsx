import React from "react";

export function SectionHeading({
  eyebrow,
  title,
  description,
  align = "left",
  action,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  align?: "left" | "center";
  action?: React.ReactNode;
}) {
  const centered = align === "center";
  return (
    <div
      className={`flex flex-col gap-4 ${
        centered
          ? "items-center text-center max-w-2xl mx-auto"
          : "sm:flex-row sm:items-end sm:justify-between"
      }`}
    >
      <div className="space-y-2.5">
        {eyebrow && (
          <p className="text-xs font-semibold uppercase tracking-widest text-tealbrand-700">
            {eyebrow}
          </p>
        )}
        <h2 className="text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl lg:text-4xl">
          {title}
        </h2>
        {description && (
          <p className="max-w-2xl text-sm leading-relaxed text-ink-500 sm:text-base">
            {description}
          </p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
