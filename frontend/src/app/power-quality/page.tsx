"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Activity, TriangleAlert, Waves } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { RealtimeConnectionBanner } from "@/components/dashboard/realtime-connection-banner";
import { PhaseDeviceDetails } from "@/components/dashboard/phase-device-details";
import { ThdDeviceDetails } from "@/components/dashboard/thd-device-details";
import { PowerChart, THD_HISTORY_SERIES } from "@/components/dashboard/power-chart";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { DataState } from "@/components/ui/data-state";
import { DateRangePicker, type RangePreset } from "@/components/ui/date-range-picker";
import { DemoDataNotice } from "@/components/ui/demo-data-notice";
import { getReadings } from "@/lib/api";
import { getPanelsForDevices } from "@/lib/device-data";
import { formatNumber } from "@/lib/format";
import { useEMSData } from "@/lib/use-ems-data";
import { plantDate, plantDayBoundary } from "@/lib/time";
import {
  FREQUENCY_THRESHOLDS,
  THD_THRESHOLDS,
  frequencySeverity,
  thdSeverity,
} from "@/lib/meter-models";
import type { Device, TimeSeriesPoint } from "@/lib/types";

type ThdHistorySample = {
  location: string;
  timestamp: string;
  value: number;
};

function rangeDayCount(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  return Math.floor((end - start) / 86_400_000) + 1;
}

export default function PowerQualityPage() {
  const { devices, loading, error, isDemo, realtimeStatus } = useEMSData();
  const [historyRange, setHistoryRange] = useState({
    from: plantDate(new Date(Date.now() - 86_400_000)),
    to: plantDate(new Date()),
    preset: "24h" as RangePreset,
  });
  const [thdHistory, setThdHistory] = useState<ThdHistorySample[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const thdMeters = devices.filter((device) => device.capabilities.thdCurrent);
  const thdMeterSignature = JSON.stringify(
    thdMeters
      .map(({ id, location }) => ({ id, location }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  );
  const thdMetersRef = useRef(thdMeters);
  const withTHD = devices.filter(
    (device) => device.status !== "offline" && device.capabilities.thdCurrent,
  );
  const panels = getPanelsForDevices(devices);
  const panelsWithTHD = panels.filter((panel) =>
    panel.devices.some((device) => device.capabilities.thdCurrent),
  );
  const isDailyHistoryRange = rangeDayCount(historyRange.from, historyRange.to) > 2;

  useEffect(() => {
    thdMetersRef.current = thdMeters;
  }, [thdMeters]);

  useEffect(() => {
    let active = true;
    const meters = thdMetersRef.current;
    if (!historyRange.from || !historyRange.to || historyRange.from > historyRange.to) {
      setHistoryError("Rentang tanggal tidak valid.");
      setHistoryLoading(false);
      setThdHistory([]);
      return () => {
        active = false;
      };
    }

    if (meters.length === 0) {
      setHistoryError(null);
      setHistoryLoading(false);
      setThdHistory([]);
      return () => {
        active = false;
      };
    }

    setHistoryLoading(true);
    setHistoryError(null);
    const days = rangeDayCount(historyRange.from, historyRange.to);
    const loadHistory = async () => {
      try {
        const samplesByMeter = await Promise.all(
          meters.map(async (meter) => {
            const readings = await getReadings({
              from: plantDayBoundary(historyRange.from),
              to: plantDayBoundary(historyRange.to, true),
              bucket: days <= 2 ? "5m" : "1d",
              device: meter.id,
            });
            return readings.flatMap((point) =>
              point.thdCurrent === null
                ? []
                : [{
                    location: meter.location,
                    timestamp: point.timestamp,
                    value: point.thdCurrent,
                  }],
            );
          }),
        );
        if (active) setThdHistory(samplesByMeter.flat());
      } catch (cause: unknown) {
        if (active) {
          setThdHistory([]);
          setHistoryError(
            cause instanceof Error ? cause.message : "Gagal memuat histori THD.",
          );
        }
      } finally {
        if (active) setHistoryLoading(false);
      }
    };

    void loadHistory();
    return () => {
      active = false;
    };
  }, [historyRange.from, historyRange.to, thdMeterSignature]);

  const thdHistoryByPanel = useMemo(() => {
    const valuesByPanel = new Map<string, Map<string, number>>();
    for (const sample of thdHistory) {
      const byTimestamp = valuesByPanel.get(sample.location) ?? new Map<string, number>();
      const currentMaximum = byTimestamp.get(sample.timestamp);
      byTimestamp.set(
        sample.timestamp,
        currentMaximum === undefined
          ? sample.value
          : Math.max(currentMaximum, sample.value),
      );
      valuesByPanel.set(sample.location, byTimestamp);
    }

    return new Map(
      [...valuesByPanel.entries()].map(([location, byTimestamp]) => {
        const points: TimeSeriesPoint[] = [...byTimestamp.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([timestamp, thdCurrent]) => ({
            timestamp,
            label: timestamp,
            power: null,
            apparentPower: null,
            reactivePower: null,
            energy: null,
            energyReactive: null,
            energyApparent: null,
            voltage: null,
            current: null,
            powerFactor: null,
            frequency: null,
            thdCurrent,
          }));
        return [location, points] as const;
      }),
    );
  }, [thdHistory]);
  const thdHistoryYAxisDomain = useMemo<[number, number]>(() => {
    let maximum = 0;
    for (const points of thdHistoryByPanel.values()) {
      for (const point of points) {
        if (point.thdCurrent !== null && Number.isFinite(point.thdCurrent)) {
          maximum = Math.max(maximum, point.thdCurrent);
        }
      }
    }
    return [0, Math.max(1, Math.ceil(maximum * 1.1))];
  }, [thdHistoryByPanel]);
  const thdHistoryYAxisTicks = Array.from(
    { length: thdHistoryYAxisDomain[1] + 1 },
    (_, tick) => tick,
  );

  const worst = withTHD.reduce<Device | null>(
    (acc, d) =>
      acc === null || (d.thdCurrent ?? 0) > (acc.thdCurrent ?? 0) ? d : acc,
    null,
  );
  const exceed = withTHD.filter(
    (d) => (d.thdCurrent ?? 0) >= THD_THRESHOLDS.warning,
  );

  // Frekuensi: seluruh meter mendukungnya, tapi meter offline tidak punya data.
  const live = devices.filter(
    (d): d is typeof d & { frequency: number } =>
      d.status !== "offline" && d.frequency !== null && d.frequency > 0,
  );
  const freqs = live.map((d) => d.frequency);
  const freqMin = freqs.length ? Math.min(...freqs) : null;
  const freqMax = freqs.length ? Math.max(...freqs) : null;
  const freqOff = live.filter(
    (d) => frequencySeverity(d.frequency) !== "ok",
  ).length;

  return (
    <>
      <PageHeader
        title="Power Quality"
        description="Kualitas daya: THD, unbalance, dan detail per fasa"
        action={
          <span className="text-xs text-stone-500">
            THD termonitor pada {withTHD.length} dari {devices.length} power meter online
          </span>
        }
      />
      {isDemo ? <DemoDataNotice /> : null}
      <RealtimeConnectionBanner status={realtimeStatus} isDemo={isDemo} />
      <DataState loading={loading} error={error} />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <SummaryTile
          label="Meter Termonitor"
          value={String(withTHD.length)}
          unit="meter online"
          icon={Waves}
        />
        <SummaryTile
          label="THD Tertinggi"
          value={
            worst && worst.thdCurrent !== null
              ? formatNumber(worst.thdCurrent)
              : "-"
          }
          unit={worst ? "%" : ""}
          icon={Activity}
          tone={
            worst && thdSeverity(worst.thdCurrent) === "critical"
              ? "danger"
              : "default"
          }
        />
        <SummaryTile
          label="Melewati Ambang"
          value={String(exceed.length)}
          unit={`meter ≥ ${THD_THRESHOLDS.warning}%`}
          icon={TriangleAlert}
          tone={exceed.length > 0 ? "danger" : "default"}
        />
        <SummaryTile
          label="Rentang Frekuensi"
          value={
            freqMin !== null && freqMax !== null
              ? `${formatNumber(freqMin, 2)}–${formatNumber(freqMax, 2)}`
              : "-"
          }
          unit="Hz"
          icon={Activity}
          tone={freqOff > 0 ? "danger" : "default"}
        />
      </div>

      <Card className="mt-4">
        <CardHeader
          title={<span className="uppercase">Ringkasan THD Saat Ini per Panel</span>}
          subtitle="Nilai THD arus tertinggi pada pembacaan terbaru tiap panel"
        />
        <CardContent>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-1 sm:gap-4">
            {panels.map((p) => {
              const meters = p.devices.filter((d) => d.thdCurrent !== null);
              if (meters.length === 0) return null;
              const maxTHD = Math.max(...meters.map((d) => d.thdCurrent ?? 0));
              const voltageReadings = meters
                .map((device) => device.thdVoltage)
                .filter((value): value is number => value !== null);
              const maxTHDu = voltageReadings.length
                ? Math.max(...voltageReadings)
                : null;
              const sev = thdSeverity(maxTHD);

              return (
                <div key={p.location} className="rounded-lg border border-stone-200 p-3 sm:p-4">
                  <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
                    <p className="text-sm font-medium text-stone-900">
                      {p.location}
                      <span className="ml-2 text-xs font-normal text-stone-500">
                        {meters.length} meter termonitor
                      </span>
                    </p>
                    <p className="text-sm tabular-nums text-stone-700">
                      <span
                        className={
                          sev === "critical"
                            ? "font-semibold text-brand-700"
                            : sev === "warning"
                              ? "font-semibold text-amber-600"
                              : "text-stone-700"
                        }
                      >
                        {formatNumber(maxTHD)}% THD-I
                      </span>
                      <span className="ml-3 text-xs text-stone-500">
                        {maxTHDu !== null ? `${formatNumber(maxTHDu)}% THD-U` : "- THD-U"}
                      </span>
                    </p>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-stone-100">
                    <div
                      className={
                        sev === "critical"
                          ? "h-full bg-brand-600"
                          : sev === "warning"
                            ? "h-full bg-amber-500"
                            : "h-full bg-emerald-500"
                      }
                      style={{
                        width: `${Math.min(100, (maxTHD / THD_THRESHOLDS.critical) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <Card className="mt-4">
        <CardHeader
          title={<span className="uppercase">Historis THD per Panel</span>}
          subtitle="THD-I tertinggi dari meter berkapabilitas THD pada setiap panel"
          action={
            <DateRangePicker
              onChange={(nextRange) => setHistoryRange(nextRange)}
            />
          }
        />
        <CardContent>
          {historyLoading ? (
            <p className="text-sm text-stone-500">Memuat histori THD...</p>
          ) : historyError ? (
            <p role="alert" className="text-sm text-red-700">{historyError}</p>
          ) : panelsWithTHD.length === 0 ? (
            <p className="text-sm text-stone-500">
              Tidak ada power meter yang mendukung pembacaan THD.
            </p>
          ) : (
            <div className="grid gap-4 xl:grid-cols-2">
              {panelsWithTHD.map((panel) => {
                const panelData = thdHistoryByPanel.get(panel.location) ?? [];
                return (
                  <div
                    key={panel.location}
                    className="rounded-lg border border-stone-200 p-3 sm:p-4"
                  >
                    <h3 className="mb-2 text-sm font-medium text-stone-900">
                      <span className="uppercase">{panel.location}</span>
                    </h3>
                    {panelData.length > 0 ? (
                      <PowerChart
                        data={panelData}
                        series={[THD_HISTORY_SERIES]}
                        xAxisMode={isDailyHistoryRange ? "date" : "time"}
                        yAxisDomain={thdHistoryYAxisDomain}
                        yAxisTicks={thdHistoryYAxisTicks}
                      />
                    ) : (
                      <p className="py-8 text-center text-sm text-stone-500">
                        Tidak ada data THD pada rentang ini.
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="mt-4">
        <CardHeader
          title={<span className="uppercase">Deviasi Frekuensi</span>}
          subtitle={`Toleransi ±${FREQUENCY_THRESHOLDS.warning} Hz dari nominal ${FREQUENCY_THRESHOLDS.nominal} Hz (IEC 61000-4-30)`}
        />
        <CardContent>
          {live.filter((d) => frequencySeverity(d.frequency) !== "ok").length ===
          0 ? (
            <p className="text-sm text-stone-600">
              Semua power meter dalam toleransi frekuensi. Rentang saat ini{" "}
              {freqMin !== null && freqMax !== null
                ? `${formatNumber(freqMin, 2)} – ${formatNumber(freqMax, 2)} Hz`
                : "-"}
              .
            </p>
          ) : (
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-1">
              {live
                .filter((d) => frequencySeverity(d.frequency) !== "ok")
                .map((d) => (
                  <li
                    key={d.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm ring-1 ring-amber-200"
                  >
                    <span>
                      <span className="font-medium text-stone-900">
                        {d.name}
                      </span>
                      <span className="ml-2 text-xs text-stone-500">
                        {d.id} - {d.location}
                      </span>
                    </span>
                    <span className="text-xs font-medium tabular-nums text-amber-800">
                      {formatNumber(d.frequency, 2)} Hz (deviasi{" "}
                      {formatNumber(
                        d.frequency === null
                          ? null
                          : Math.abs(d.frequency - FREQUENCY_THRESHOLDS.nominal),
                        2,
                      )}{" "}
                      Hz)
                    </span>
                  </li>
                ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <ThdDeviceDetails
        devices={withTHD}
        locations={panels.map((panel) => panel.location)}
      />

      <PhaseDeviceDetails
        devices={devices.filter((device) => device.status !== "offline")}
        locations={panels.map((panel) => panel.location)}
      />

    </>
  );
}

function SummaryTile({
  label,
  value,
  unit,
  icon: Icon,
  tone = "default",
}: {
  label: string;
  value: string;
  unit?: string;
  icon: typeof Waves;
  tone?: "default" | "danger";
}) {
  const highlighted = tone === "danger";
  return (
    <Card className="min-w-0 border-stone-200 bg-white p-3 text-stone-900 sm:p-5">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-stone-500">
            {label}
          </p>
          <p
            className={`mt-2 text-xl font-semibold tabular-nums sm:text-2xl ${
              highlighted ? "text-brand-800" : "text-stone-900"
            }`}
          >
            {value}
            {unit ? (
              <span className="ml-1 text-sm font-normal text-stone-500">
                {unit}
              </span>
            ) : null}
          </p>
        </div>
        <div
          className={`rounded-lg p-2 ${highlighted ? "bg-brand-100" : "bg-brand-50"}`}
        >
          <Icon
            className={`h-4 w-4 ${highlighted ? "text-brand-900" : "text-brand-700"}`}
            aria-hidden
          />
        </div>
      </div>
    </Card>
  );
}
