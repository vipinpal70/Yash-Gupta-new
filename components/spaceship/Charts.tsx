"use client";

import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

/* Spaceship dashboard charts (recharts), styled like the DWP admin: dashed grid, muted axes, dark tooltip. */

export type Series = { key: string; name: string; color: string };
export type Point = { label: string } & Record<string, number | string>;

const AXIS = "#71717a";
const GRID = "#27272a";
const tooltip = {
  contentStyle: { backgroundColor: "#121212", borderColor: "#27272a", borderRadius: 8, fontSize: 12, color: "#fafafa" },
  labelStyle: { color: "#a1a1aa" },
  itemStyle: { padding: 0 },
};
const legend = { iconType: "circle" as const, iconSize: 7, wrapperStyle: { fontSize: 11, color: AXIS } };

function empty(data: Point[], series: Series[]) {
  return !data.some((d) => series.some((s) => Number(d[s.key]) > 0));
}

function Empty({ text }: { text: string }) {
  return <div className="flex h-full items-center justify-center text-[13px] text-muted">{text}</div>;
}

/** Smooth area chart with a gradient fill, one area per series. */
export function TrendArea({ data, series, emptyText = "Nothing in this period yet.", money = false }: { data: Point[]; series: Series[]; emptyText?: string; money?: boolean }) {
  if (empty(data, series)) return <Empty text={emptyText} />;
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data} margin={{ top: 8, right: 8, left: money ? -6 : -18, bottom: 0 }}>
        <defs>
          {series.map((s) => (
            <linearGradient key={s.key} id={`area-${s.key}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={s.color} stopOpacity={0.42} />
              <stop offset="95%" stopColor={s.color} stopOpacity={0} />
            </linearGradient>
          ))}
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
        <XAxis dataKey="label" stroke={AXIS} fontSize={11} tickLine={false} axisLine={false} interval="preserveStartEnd" />
        <YAxis stroke={AXIS} fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} tickFormatter={money ? (v: number) => `$${v}` : undefined} />
        <Tooltip {...tooltip} />
        {series.length > 1 && <Legend {...legend} />}
        {series.map((s) => (
          <Area key={s.key} type="monotone" dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={2} fill={`url(#area-${s.key})`} />
        ))}
      </AreaChart>
    </ResponsiveContainer>
  );
}

/** Grouped (or stacked) bars per day. */
export function TrendBars({ data, series, emptyText = "Nothing in this period yet.", stacked = false }: { data: Point[]; series: Series[]; emptyText?: string; stacked?: boolean }) {
  if (empty(data, series)) return <Empty text={emptyText} />;
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 8, right: 8, left: -18, bottom: 0 }} barGap={2}>
        <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
        <XAxis dataKey="label" stroke={AXIS} fontSize={11} tickLine={false} axisLine={false} interval="preserveStartEnd" />
        <YAxis stroke={AXIS} fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
        <Tooltip cursor={{ fill: GRID, opacity: 0.5 }} {...tooltip} />
        <Legend {...legend} />
        {series.map((s, i) => (
          <Bar
            key={s.key}
            dataKey={s.key}
            name={s.name}
            fill={s.color}
            stackId={stacked ? "a" : undefined}
            radius={stacked ? (i === series.length - 1 ? [3, 3, 0, 0] : [0, 0, 0, 0]) : [3, 3, 0, 0]}
            maxBarSize={stacked ? 22 : 14}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}
