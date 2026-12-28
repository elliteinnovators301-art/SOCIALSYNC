import { Info } from "lucide-react";

export function SandboxNoticeBanner({
  emphasis = "default",
  compact = false,
}: {
  emphasis?: "default" | "receipt";
  compact?: boolean;
}) {
  if (emphasis === "receipt") {
    return (
      <div
        role="note"
        className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950"
      >
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
        <p className="font-semibold tracking-wide">
          SANDBOX — NOT A VALID TAX RECEIPT.{" "}
          <span className="font-normal text-amber-900">
            This record represents a simulated sandbox donation only. No real money
            was transferred and it cannot be used for tax deductions.
          </span>
        </p>
      </div>
    );
  }

  return (
    <div
      role="note"
      className={`flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 text-amber-950 ${
        compact ? "px-3.5 py-2.5 text-xs" : "px-4 py-3.5 text-sm"
      }`}
    >
      <Info
        className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
        aria-hidden="true"
      />
      <p className="leading-relaxed">
        <strong className="font-bold">
          SANDBOX MODE — NO REAL MONEY IS TRANSFERRED.
        </strong>{" "}
        <span className={compact ? "text-amber-900" : "text-xs text-amber-900 sm:text-sm"}>
          All contributions recorded on SOCIALSYNC are simulated for testing and
          demonstration transparency only.
        </span>
      </p>
    </div>
  );
}
