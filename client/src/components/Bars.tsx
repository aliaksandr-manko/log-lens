import { useState } from 'react';
import { bucketCaption, fmtClock, fmtTime } from '../format';
import type { Bucket } from '../types';

function niceMax(value: number): number {
  if (value <= 4) return 4;
  const exp = 10 ** Math.floor(Math.log10(value));
  const fraction = value / exp;
  const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
  return nice * exp;
}

function tick(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export function Bars({ buckets, sizeMs }: { buckets: Bucket[]; sizeMs: number }) {
  const [active, setActive] = useState<number | null>(null);
  if (buckets.length === 0) {
    return <p className="muted">No timestamps in this filter, so there is no chart.</p>;
  }

  const width = 720;
  const height = 176;
  const padLeft = 36;
  const padRight = 8;
  const padTop = 12;
  const padBottom = 26;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;
  const max = niceMax(Math.max(...buckets.map((bucket) => bucket.error + bucket.warn + bucket.info), 1));
  const slot = innerW / buckets.length;
  const gap = slot > 8 ? 1.5 : 0.6;
  const barW = Math.max(slot - gap, 0.8);
  const yOf = (value: number) => padTop + innerH - (value / max) * innerH;
  const step = Math.max(1, Math.ceil(buckets.length / 6));
  const sameDay = new Set(buckets.map((bucket) => bucket.start.slice(0, 10))).size === 1;
  const hover = active === null ? null : buckets[active];

  return (
    <div className="chart">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Log volume ${bucketCaption(sizeMs)}`}
        style={{ fontFamily: 'IBM Plex Sans, Liberation Sans, sans-serif' }}
      >
        {[0, 0.5, 1].map((mark) => {
          const value = max * (1 - mark);
          const y = padTop + innerH * mark;
          return (
            <g key={mark}>
              <line x1={padLeft} x2={width - padRight} y1={y} y2={y} stroke="#eadfce" />
              <text x={padLeft - 6} y={y + 3} textAnchor="end" fontSize="11" fill="#6d645b">{tick(value)}</text>
            </g>
          );
        })}
        {buckets.map((bucket, index) => {
          const total = bucket.error + bucket.warn + bucket.info;
          const x = padLeft + index * slot + gap / 2;
          const errorH = (bucket.error / max) * innerH;
          const warnH = (bucket.warn / max) * innerH;
          const infoH = (bucket.info / max) * innerH;
          return (
            <g key={bucket.start} onMouseEnter={() => setActive(index)} onMouseLeave={() => setActive(null)}>
              <rect x={x} y={padTop} width={barW} height={innerH} fill="transparent" />
              {bucket.info > 0 && <rect x={x} y={yOf(total)} width={barW} height={infoH} fill="#d9d0c3" />}
              {bucket.warn > 0 && <rect x={x} y={yOf(bucket.error + bucket.warn)} width={barW} height={warnH} fill="#d08a2a" />}
              {bucket.error > 0 && <rect x={x} y={yOf(bucket.error)} width={barW} height={errorH} fill="#9a3b32" />}
              {index % step === 0 && (
                <text x={x + barW / 2} y={height - 8} textAnchor="middle" fontSize="11" fill="#6d645b">
                  {sameDay ? fmtClock(bucket.start) : fmtTime(bucket.start)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {hover && active !== null && (
        <div className="tip" style={{ left: `${((padLeft + (active + 0.5) * slot) / width) * 100}%` }}>
          <strong>{fmtTime(hover.start)} UTC</strong>
          <span>{hover.error} errors</span>
          <span>{hover.warn} warnings</span>
          <span>{hover.info} other</span>
        </div>
      )}
      <div className="legend">
        <span><i className="swatch error" /> Errors</span>
        <span><i className="swatch warn" /> Warnings</span>
        <span><i className="swatch info" /> Other</span>
        <span>{bucketCaption(sizeMs)}, UTC</span>
      </div>
    </div>
  );
}
