"use client";

import dynamic from "next/dynamic";

// three.js is client-only and heavy — load it lazily, never on the server
const CoinsScene = dynamic(() => import("./coins-scene"), {
  ssr: false,
  loading: () => null,
});

export function HeroCoins({ className }: { className?: string }) {
  return (
    <div className={className} aria-hidden>
      <CoinsScene />
    </div>
  );
}
