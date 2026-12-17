"use client";

import {
  Area,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { TimeSeriesPoint } from "@/lib/types";
import { formatNumber } from "@/lib/format";
import { PLANT_TIME_ZONE, plantClock, plantDate, plantDayBoundary } from "@/lib/time";

const tooltipStyle = {
  backgroundColor: "#ffffff",
  border: "1px solid #e7e5e4",
  borderRadius: "8px",
  fontSize: "12px",
  color: "#0a0a0a",
  boxShadow: "0 4px 12px rgba(0,0,0,0.08)",
};

function formatAxisTime(value: number): string {
  return new Date(value).toLocaleTimeString("id-ID", {
    timeZone: PLANT_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).replace(":", ".");
}

function XAxisTick({
  x = 0,
  y = 0,
  payload,
  mode,
  spansMultipleDays,
}: {
  x?: number;
  y?: number;
  payload?: { value?: number };
  mode: "time" | "date" | "full-day";
  spansMultipleDays: boolean;
}) {
  const timestamp = Number(payload?.value);
  if (!Number.isFinite(timestamp)) return null;

  const date = new Date(timestamp);
  const dateLabel = date.toLocaleDateString("id-ID", {
    timeZone: PLANT_TIME_ZONE,
    day: "2-digit",
    month: "2-digit",
  });

  if (mode === "date") {
    return (
      <g transform={`translate(${x},${y})`}>
        <text textAnchor="middle" fill="#78716c" fontSize={11} dy={14}>
          {dateLabel}
        </text>
      </g>
    );
  }

  if (mode === "full-day") {
    const timeLabel =
      plantClock(date).hour === 23 && plantClock(date).minute === 59
        ? "23:59"
        : formatAxisTime(timestamp);
    return (
      <g transform={`translate(${x},${y})`}>
        <text textAnchor="middle" fill="#78716c" fontSize={11} dy={14}>
          {timeLabel}
        </text>
      </g>
    );
  }

  return (
    <g transform={`translate(${x},${y})`}>
      <text textAnchor="middle" fill="#78716c" fontSize={10}>
        {spansMultipleDays ? (
          <>
            <tspan x={0} dy={11}>{dateLabel}</tspan>
            <tspan x={0} dy={13}>{formatAxisTime(timestamp)}</tspan>
          </>
        ) : (
          <tspan x={0} dy={14}>{formatAxisTime(timestamp)}</tspan>
        )}
      </text>
    </g>
  );
}

/** Kunci data yang bisa ditampilkan pada chart */
export type ChartKey =
  | "power"
  | "apparentPower"
  | "reactivePower"
  | "voltage"
  | "current"
  | "powerFactor"
  | "frequency"
  | "energy"
  | "energyReactive"
  | "energyApparent"
  | "thdCurrent";

export interface ChartSeries {
  key: ChartKey;
  label: string;
  unit: string;
  color: string;
  yAxisId?: "left" | "right";
  /** area = diisi, line = garis saja */
  variant?: "area" | "line";
  dashed?: boolean;
}

/** Seri standar: daya aktif */
export const POWER_SERIES: ChartSeries[] = [
  { key: "power", label: "Daya Aktif", unit: "kW", color: "#8d1c1c", variant: "area" },
];

/** Seri lengkap: kW + kVA + kVAR */
export const POWER_QUALITY_SERIES: ChartSeries[] = [
  { key: "power", label: "Daya Aktif", unit: "kW", color: "#8d1c1c", variant: "area" },
  { key: "apparentPower", label: "Daya Semu", unit: "kVA", color: "#b04a4a", variant: "line" },
  { key: "reactivePower", label: "Daya Reaktif", unit: "kVAR", color: "#d98080", variant: "line" },
];

export const HISTORY_SERIES: ChartSeries[] = [
  { key: "voltage", label: "Tegangan", unit: "V", color: "#2563eb", variant: "area" },
  { key: "current", label: "Arus", unit: "A", color: "#f97316", variant: "area" },
  { key: "power", label: "Daya Aktif", unit: "kW", color: "#8d1c1c", variant: "area" },
  { key: "reactivePower", label: "Daya Reaktif", unit: "kVAR", color: "#d98080", variant: "area" },
  { key: "apparentPower", label: "Daya Semu", unit: "kVA", color: "#b04a4a", variant: "area" },
  { key: "powerFactor", label: "Power Factor", unit: "", color: "#7c3aed", variant: "area" },
  { key: "frequency", label: "Frekuensi", unit: "Hz", color: "#0891b2", variant: "area" },
  { key: "energy", label: "Energi Aktif", unit: "kWh", color: "#16a34a", variant: "area" },
  { key: "energyReactive", label: "Energi Reaktif", unit: "kVARh", color: "#65a30d", variant: "area" },
  { key: "energyApparent", label: "Energi Semu", unit: "kVAh", color: "#ca8a04", variant: "area" },
  { key: "thdCurrent", label: "THD Arus", unit: "%", color: "#be123c", variant: "area" },
];

export const THD_HISTORY_SERIES: ChartSeries = {
  key: "thdCurrent",
  label: "THD-I maksimum",
  unit: "%",
  color: "#8d1c1c",
  variant: "area",
};

export function PowerChart({
  data,
  series,
  xAxisMode = "time",
  yAxisDomain,
  yAxisTicks,
}: {
  data: TimeSeriesPoint[];
  series: ChartSeries[];
  xAxisMode?: "time" | "date" | "full-day";
  yAxisDomain?: [number, number];
  yAxisTicks?: number[];
}) {
  const chartData = data
    .map((point) => ({
      ...point,
      timestampValue: new Date(point.timestamp).getTime(),
    }))
    .filter((point) => Number.isFinite(point.timestampValue))
    .sort((a, b) => a.timestampValue - b.timestampValue)
    .filter(
      (point, index, points) =>
        index === 0 || point.timestampValue !== points[index - 1].timestampValue,
    );
  // Sumbu 24 jam dimulai 00:00 WIB pada tanggal titik pertama.
  const firstDay = plantDate(new Date(chartData[0]?.timestampValue ?? Date.now()));
  const dayStart = Date.parse(plantDayBoundary(firstDay));
  const dayEnd = new Date(Date.parse(plantDayBoundary(firstDay, true)));
  const dayTicks = [0, 6, 12, 18].map(
    (hour) => dayStart + hour * 60 * 60 * 1000,
  );
  dayTicks.push(dayEnd.getTime());
  const firstTimestamp = chartData[0]?.timestampValue;
  const lastTimestamp = chartData[chartData.length - 1]?.timestampValue;
  const spansMultipleDays =
    firstTimestamp !== undefined &&
    lastTimestamp !== undefined &&
    new Date(firstTimestamp).toDateString() !== new Date(lastTimestamp).toDateString();
  const timeDomain =
    firstTimestamp === undefined || lastTimestamp === undefined
      ? [0, 1]
      : firstTimestamp === lastTimestamp
        ? [firstTimestamp - 30 * 60 * 1000, lastTimestamp + 30 * 60 * 1000]
        : [firstTimestamp, lastTimestamp];
  const hasRightYAxis = series.some((item) => item.yAxisId === "right");

  return (
    <div className="min-h-[280px] w-full min-w-0 h-[280px] sm:min-h-[320px] sm:h-[320px]">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={chartData} margin={{ top: 10, right: 8, left: 8, bottom: 8 }}>
          <defs>
            <linearGradient id="seriesFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={series[0]?.color ?? "#8d1c1c"} stopOpacity={0.28} />
              <stop offset="100%" stopColor={series[0]?.color ?? "#8d1c1c"} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="#e7e5e4" strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="timestampValue"
            type="number"
            scale="time"
            domain={
              xAxisMode === "full-day"
                ? [dayStart, dayEnd.getTime()]
                : timeDomain
            }
            ticks={xAxisMode === "full-day" ? dayTicks : undefined}
            height={spansMultipleDays ? 44 : 32}
            tickCount={6}
            tick={
              <XAxisTick
                mode={xAxisMode}
                spansMultipleDays={spansMultipleDays}
              />
            }
            stroke="#78716c"
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            yAxisId="left"
            domain={yAxisDomain}
            allowDataOverflow={yAxisDomain !== undefined}
            ticks={yAxisTicks}
            interval={yAxisTicks ? 0 : undefined}
            width={60}
            stroke="#78716c"
            fontSize={11}
            tickLine={false}
            axisLine={false}
            tickFormatter={(v: number) => `${v}`}
          />
          {hasRightYAxis ? (
            <YAxis
              yAxisId="right"
              orientation="right"
              width={60}
              stroke="#78716c"
              fontSize={11}
              tickLine={false}
              axisLine={false}
              tickFormatter={(v: number) => `${v}`}
            />
          ) : null}
          <Tooltip
            contentStyle={tooltipStyle}
            labelStyle={{ color: "#57534e" }}
            labelFormatter={(value) => {
              const timestamp = Number(value);
              if (!Number.isFinite(timestamp)) return String(value);

              const date = new Date(timestamp);
              if (xAxisMode === "date") {
                return date.toLocaleDateString("id-ID", {
                  timeZone: PLANT_TIME_ZONE,
                  day: "2-digit",
                  month: "long",
                  year: "numeric",
                });
              }

              const time = formatAxisTime(timestamp);
              if (xAxisMode === "full-day" || !spansMultipleDays) return time;

              const dateLabel = date.toLocaleDateString("id-ID", {
                timeZone: PLANT_TIME_ZONE,
                day: "2-digit",
                month: "2-digit",
                year: "numeric",
              });
              return `${dateLabel} ${time}`;
            }}
            formatter={(value: number, name: string) => {
              const s = series.find((x) => x.key === name);
              return [
                `${formatNumber(value)} ${s?.unit ?? ""}`,
                s?.label ?? name,
              ];
            }}
          />
          {series.length > 1 ? <Legend /> : null}
          {series.map((s) =>
            s.variant === "area" ? (
              <Area
                key={s.key}
                type="monotone"
                dataKey={s.key}
                yAxisId={s.yAxisId ?? "left"}
                stroke={s.color}
                strokeWidth={2}
                fill="url(#seriesFill)"
                name={s.key}
                dot={false}
              />
            ) : (
              <Line
                key={s.key}
                type="monotone"
                dataKey={s.key}
                yAxisId={s.yAxisId ?? "left"}
                stroke={s.color}
                strokeWidth={1.8}
                strokeDasharray={s.dashed ? "4 3" : undefined}
                dot={false}
                name={s.key}
              />
            ),
          )}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
