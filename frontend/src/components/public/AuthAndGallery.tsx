"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";

export function AuthSplitFrame({
  imageSrc,
  imageAlt,
  headline,
  supportingText,
  children,
}: {
  imageSrc: string;
  imageAlt: string;
  headline: string;
  supportingText: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-surface-soft lg:grid lg:grid-cols-12">
      {/* Desktop full-height photographic panel (50–55%) */}
      <aside className="relative hidden lg:flex lg:col-span-6 xl:col-span-7 overflow-hidden bg-forest-900">
        <img
          src={imageSrc}
          alt={imageAlt}
          className="absolute inset-0 h-full w-full object-cover"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-ink-950/85 via-ink-950/35 to-ink-950/20"
        />
        <div className="relative z-10 flex w-full flex-col justify-between p-12 text-white">
          <Link
            href="/"
            className="inline-flex w-fit items-center gap-2.5 rounded-xl bg-white/15 px-3.5 py-2 backdrop-blur-sm transition hover:bg-white/25"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-forest-600 text-white">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="text-base font-bold tracking-tight">SOCIALSYNC</span>
          </Link>

          <div className="max-w-lg space-y-4">
            <h2 className="text-4xl font-bold leading-tight tracking-tight">
              {headline}
            </h2>
            <p className="text-base leading-relaxed text-slate-200">
              {supportingText}
            </p>
            <p className="text-[11px] uppercase tracking-wider text-slate-300/80">
              Illustrative showcase photograph · Connecting Needs. Creating Impact.
            </p>
          </div>
        </div>
      </aside>

      {/* Form side with compact visual banner on mobile */}
      <main className="flex min-h-screen flex-col lg:col-span-6 xl:col-span-5 bg-white">
        {/* Compact attractive image banner on mobile/tablet */}
        <div className="relative h-48 w-full overflow-hidden bg-forest-900 lg:hidden">
          <img
            src={imageSrc}
            alt={imageAlt}
            className="h-full w-full object-cover"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-ink-950/80 via-ink-950/30 to-transparent"
          />
          <div className="absolute inset-0 flex flex-col justify-between p-5 text-white">
            <Link href="/" className="inline-flex w-fit items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-forest-600 text-white">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="text-base font-bold tracking-tight">SOCIALSYNC</span>
            </Link>
            <p className="max-w-sm text-lg font-bold leading-snug">{headline}</p>
          </div>
        </div>

        <div className="flex flex-1 flex-col items-center justify-center px-5 py-10 sm:px-10">
          <div className="w-full max-w-md space-y-6">{children}</div>
        </div>
      </main>
    </div>
  );
}

export function ImageGallery({
  images,
  fallbackUrl,
  title,
}: {
  images: Array<{ url: string; altText?: string }>;
  fallbackUrl: string;
  title: string;
}) {
  const safeImages =
    images.length > 0 ? images : [{ url: fallbackUrl, altText: title }];
  const [selectedIndex, setSelectedIndex] = useState(0);
  const current = safeImages[selectedIndex] ?? safeImages[0];

  return (
    <div className="space-y-3">
      <div className="relative aspect-[16/10] w-full overflow-hidden rounded-2xl border border-surface-line bg-surface-soft">
        <img
          src={current.url}
          alt={current.altText || title}
          className="h-full w-full object-cover"
        />
      </div>
      {safeImages.length > 1 && (
        <div className="flex gap-2.5 overflow-x-auto pb-1">
          {safeImages.map((img, idx) => (
            <button
              key={`${img.url}-${idx}`}
              type="button"
              onClick={() => setSelectedIndex(idx)}
              aria-label={`View image ${idx + 1} of ${safeImages.length}`}
              className={`h-16 w-24 shrink-0 overflow-hidden rounded-xl border-2 transition ${
                idx === selectedIndex
                  ? "border-forest-600"
                  : "border-surface-line opacity-75 hover:opacity-100"
              }`}
            >
              <img
                src={img.url}
                alt={img.altText || `${title} thumbnail ${idx + 1}`}
                className="h-full w-full object-cover"
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
