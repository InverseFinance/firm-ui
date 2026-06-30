"use client";

import { useEffect, useRef } from "react";
import type { RateSample } from "@/hooks/use-rate-history";

const REVEAL_SECS = 9; // time to draw the full history left → right
const PAUSE_SECS = 1.8; // hold on the finished chart before replaying

const COL_FIXED = "#10b981";
const COL_VARIABLE = "#f59e0b"; // the variable line is always orange
const COL_GRID = "rgba(120, 160, 140, 0.12)";

// padding (CSS px) — right gap leaves room for the leading-edge labels
const PAD_L = 18;
const PAD_R = 92;
const PAD_T = 30;
const PAD_B = 22;

const LINE_W = 2.25; // thin lines

// spike markers: a permanent icon above any peak where the variable rate runs at
// least SPIKE_PCT above the (locked) fixed rate — 😨 ≥20%, 😱 ≥50%, 💀 ≥100%.
// If nothing clears SPIKE_PCT, fall back to the top 3 peaks above FALLBACK_PCT (😟).
const SPIKE_PCT = 20;
const FALLBACK_PCT = 10;
const spikeEmoji = (abovePct: number) =>
  abovePct >= 100 ? "💀" : abovePct >= 50 ? "😱" : "😨";

const fmtDate = (t: number) =>
  new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export default function RateRaceScene({ data }: { data: RateSample[] }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const fixedLabelRef = useRef<HTMLDivElement>(null);
  const varLabelRef = useRef<HTMLDivElement>(null);
  const dateLabelRef = useRef<HTMLDivElement>(null);
  const dataRef = useRef(data);
  dataRef.current = data;

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap || data.length < 2) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const N = data.length;
    // the fixed rate is the one locked in at the reference (start) date and held
    // flat for the whole window — that is the whole point of a fixed rate
    const fixedRate = data[0].fixed;
    const varSeries = data.map((d) => d.variable);

    // y-range zoomed to the actual data (variable series + the flat fixed line)
    let lo = fixedRate;
    let hi = fixedRate;
    for (let i = 0; i < N; i++) {
      lo = Math.min(lo, varSeries[i]);
      hi = Math.max(hi, varSeries[i]);
    }
    const pad = hi > lo ? (hi - lo) * 0.18 : 1;
    const loVal = lo - pad;
    const hiVal = hi + pad;

    // permanent spike markers: one per contiguous run where the variable rate is
    // ≥ threshold above the fixed rate, anchored at the run's peak
    type Marker = { i: number; value: number; emoji: string };
    const peakRegions = (thresholdPct: number): { i: number; value: number }[] => {
      const out: { i: number; value: number }[] = [];
      let peakI = -1;
      let peakV = -Infinity;
      const close = () => {
        if (peakI >= 0) {
          out.push({ i: peakI, value: peakV });
          peakI = -1;
          peakV = -Infinity;
        }
      };
      for (let i = 0; i < N; i++) {
        const above = (varSeries[i] / fixedRate - 1) * 100;
        if (above >= thresholdPct) {
          if (varSeries[i] > peakV) {
            peakV = varSeries[i];
            peakI = i;
          }
        } else {
          close();
        }
      }
      close();
      return out;
    };

    // keep at most the 5 biggest peaks so the chart never gets crowded
    let markers: Marker[] = peakRegions(SPIKE_PCT)
      .sort((a, b) => b.value - a.value)
      .slice(0, 5)
      .map((r) => ({ ...r, emoji: spikeEmoji((r.value / fixedRate - 1) * 100) }));
    if (markers.length === 0) {
      // nothing cleared SPIKE_PCT — surface the top 3 milder peaks (≥ FALLBACK_PCT) with 😟
      markers = peakRegions(FALLBACK_PCT)
        .sort((a, b) => b.value - a.value)
        .slice(0, 3)
        .map((r) => ({ ...r, emoji: "😟" }));
    }

    const canvas = document.createElement("canvas");
    canvas.style.cssText = "position:absolute;inset:0;display:block;width:100%;height:100%";
    wrap.appendChild(canvas);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = 1;
    let height = 1;
    let dpr = 1;
    const resize = () => {
      width = wrap.clientWidth || 1;
      height = wrap.clientHeight || 1;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const xAt = (i: number) => PAD_L + (i / (N - 1)) * (width - PAD_L - PAD_R);
    const yAt = (val: number) => {
      const t = (val - loVal) / (hiVal - loVal);
      return PAD_T + (1 - t) * (height - PAD_T - PAD_B);
    };

    const drawGrid = () => {
      ctx.lineWidth = 1;
      ctx.strokeStyle = COL_GRID;
      const rows = 4;
      ctx.beginPath();
      for (let r = 0; r <= rows; r++) {
        const y = PAD_T + (r / rows) * (height - PAD_T - PAD_B);
        ctx.moveTo(PAD_L, y);
        ctx.lineTo(width - PAD_R, y);
      }
      ctx.stroke();
    };

    const strokeLine = (color: string, build: () => void) => {
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.strokeStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = 10;
      ctx.lineWidth = LINE_W;
      ctx.beginPath();
      build();
      ctx.stroke();
      ctx.shadowBlur = 0;
    };

    const dot = (x: number, y: number, color: string) => {
      ctx.fillStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(x, y, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    };

    const positionLabel = (el: HTMLDivElement | null, x: number, y: number, flip: boolean) => {
      if (!el) return;
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      // flip the pill to the left of the point when it would overflow the right edge
      el.style.transform = flip
        ? "translate(-100%, -50%) translateX(-10px)"
        : "translate(0, -50%) translateX(10px)";
    };

    const easeInOut = (p: number) => p * p * (3 - 2 * p);

    // render the series revealed up to fractional index `head` (>=1)
    const drawUpTo = (headF: number) => {
      const headIdx = Math.max(1, Math.min(N - 1, headF));
      const upto = Math.floor(headIdx);
      const fy = yAt(fixedRate);

      ctx.clearRect(0, 0, width, height);
      drawGrid();

      // fixed: flat line, revealed up to the head x
      const headX = xAt(headIdx);
      strokeLine(COL_FIXED, () => {
        ctx.moveTo(xAt(0), fy);
        ctx.lineTo(headX, fy);
      });

      // variable: polyline through the revealed samples
      strokeLine(COL_VARIABLE, () => {
        ctx.moveTo(xAt(0), yAt(varSeries[0]));
        for (let i = 1; i <= upto; i++) ctx.lineTo(xAt(i), yAt(varSeries[i]));
      });

      // permanent spike markers, drawn once the reveal head has passed them
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      ctx.font = "600 12px ui-sans-serif, system-ui, -apple-system, sans-serif";
      for (const m of markers) {
        if (m.i > upto) continue;
        const mx = xAt(m.i);
        const my = yAt(m.value);
        ctx.fillStyle = COL_VARIABLE;
        ctx.shadowColor = "rgba(0,0,0,0.6)";
        ctx.shadowBlur = 4;
        ctx.fillText(`${m.emoji} ${m.value.toFixed(2)}%`, mx, my - 12);
        ctx.shadowBlur = 0;
      }

      const v = varSeries[upto];
      const vy = yAt(v);
      dot(headX, fy, COL_FIXED);
      dot(headX, vy, COL_VARIABLE);

      const flip = headX > width - PAD_R - 4;

      positionLabel(fixedLabelRef.current, headX, fy, flip);
      positionLabel(varLabelRef.current, headX, vy, flip);
      if (fixedLabelRef.current) fixedLabelRef.current.textContent = `FiRM: ${fixedRate.toFixed(2)}%`;
      if (varLabelRef.current) varLabelRef.current.textContent = `Aave: ${v.toFixed(2)}%`;
      if (dateLabelRef.current) {
        dateLabelRef.current.style.left = `${headX}px`;
        dateLabelRef.current.style.top = `${PAD_T - 16}px`;
        dateLabelRef.current.textContent = fmtDate(dataRef.current[upto]?.t ?? 0);
      }
    };

    let raf = 0;
    let running = true;
    let start = 0;
    let lastHead = N - 1; // last drawn reveal head, so resize can repaint it
    const tick = (now: number) => {
      if (!running) return;
      raf = requestAnimationFrame(tick);
      // self-heal if the canvas was first measured before layout settled (0 width)
      if (wrap.clientWidth && wrap.clientWidth !== width) resize();
      if (width < 2) return;
      if (!start) start = now;
      const t = (now - start) / 1000;
      const cycle = REVEAL_SECS + PAUSE_SECS;
      const phase = t % cycle;
      const p = phase <= REVEAL_SECS ? easeInOut(phase / REVEAL_SECS) : 1;
      lastHead = 1 + p * (N - 1);
      drawUpTo(lastHead);
    };

    // paint a static full chart immediately so there's always content, even if
    // rAF is throttled (background tab) or the data arrives before first frame;
    // a visible tab's reveal animation takes over on the next frame
    if (width >= 2) drawUpTo(lastHead);
    if (!reduce) raf = requestAnimationFrame(tick);

    const ro = new ResizeObserver(() => {
      resize();
      if (width >= 2) drawUpTo(lastHead); // repaint after a size change
    });
    ro.observe(wrap);

    const onVisibility = () => {
      if (document.hidden) {
        running = false;
        cancelAnimationFrame(raf);
      } else if (!running && !reduce) {
        running = true;
        start = 0;
        raf = requestAnimationFrame(tick);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      running = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      if (canvas.parentNode === wrap) wrap.removeChild(canvas);
    };
  }, [data]);

  return (
    <div ref={wrapRef} className="relative h-full w-full">
      <div
        ref={dateLabelRef}
        className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full border border-border/50 bg-background/70 px-2 py-0.5 text-xs font-medium tabular-nums text-muted-foreground shadow-sm backdrop-blur"
      />
      <div
        ref={fixedLabelRef}
        className="pointer-events-none absolute z-10 whitespace-nowrap rounded-full border border-[#10b981]/40 bg-background/80 px-2.5 py-1 text-sm font-medium tabular-nums shadow-sm backdrop-blur"
      >
        FiRM
      </div>
      <div
        ref={varLabelRef}
        className="pointer-events-none absolute z-10 whitespace-nowrap rounded-full border border-[#f59e0b]/40 bg-background/80 px-2.5 py-1 text-sm font-medium tabular-nums shadow-sm backdrop-blur"
      >
        Aave
      </div>
    </div>
  );
}
