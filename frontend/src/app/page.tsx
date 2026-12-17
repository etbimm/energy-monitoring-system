"use client";

import { useEffect, useState } from "react";
import { Bolt, PlugZap, Wifi } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { PowerChart } from "@/components/dashboard/power-chart";
import { LoadDistributionChart } from "@/components/dashboard/load-distribution-chart";
import { DeviceStatusSummary } from "@/components/dashboard/device-status-summary";
import { RealtimeConnectionBanner } from "@/components/dashboard/realtime-connection-banner";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { DataState } from "@/components/ui/data-state";
import { DemoDataNotice } from "@/components/ui/demo-data-notice";
import { getReadings } from "@/lib/api";
import { getLoadByPanel } from "@/lib/device-data";
import { DEMO_MODE } from "@/lib/demo-mode";
import { generateProfileForRange } from "@/lib/mock-data";
import { useEMSData } from "@/lib/use-ems-data";
import type { TimeSeriesPoint } from "@/lib/types";
import { formatNumber } from "@/lib/format";
import { plantDate, plantDayBoundary } from "@/lib/time";

const OVERVIEW_SERIES = [
  {
    key: "power" as const,
    label: "Daya Aktif",
    unit: "kW",
    color: "#8d1c1c",
    variant: "area" as const,
  },
  {
    key: "energy" as const,
    label: "Energy",
    unit: "kWh",
    color: "#0a0a0a",
    variant: "line" as const,
    dashed: true,
    yAxisId: "right" as const,
  },
];

// "Hari ini" = tanggal WIB, sama dengan backend.
function todayString() {
  return plantDate();
}

export default function OverviewPage() {
  const {
    devices,
    summary,
    loading,
    error,
    isDemo,
    realtimeStatus,
  } = useEMSData();
  const [profile, setProfile] = useState<TimeSeriesPoint[]>(() =>
    DEMO_MODE ? generateProfileForRange(todayString(), todayString()) : [],
  );
  const [readingsError, setReadingsError] = useState<string | null>(null);
  const [profileIsDemo, setProfileIsDemo] = useState(DEMO_MODE);

  useEffect(() => {
    let active = true;
    const load = () => {
      const end = new Date();
      return getReadings({
        from: plantDayBoundary(todayString()),
        to: end.toISOString(),
        bucket: "5m",
      })
        .then((points) => {
          if (active) {
            if (points.length === 0 && DEMO_MODE) {
              setProfile(generateProfileForRange(todayString(), todayString()));
              setProfileIsDemo(true);
              setReadingsError("Belum ada histori di backend.");
            } else {
              setProfile(points);
              setProfileIsDemo(false);
              setReadingsError(null);
            }
          }
        })
        .catch((cause: unknown) => {
          if (active) {
            setProfile(
              DEMO_MODE ? generateProfileForRange(todayString(), todayString()) : [],
            );
            setProfileIsDemo(DEMO_MODE);
            setReadingsError(
              cause instanceof Error ? cause.message : "Gagal memuat grafik.",
            );
          }
        });
    };
    void load();
    // Grafik bucket 5 menit: cukup disegarkan setiap 60 detik.
    const poll = window.setInterval(() => void load(), 60_000);
    return () => {
      active = false;
      window.clearInterval(poll);
    };
  }, []);

  const totals = summary ?? {
    totalPower: 0,
    totalApparentPower: 0,
    totalReactivePower: 0,
    energyToday: 0,
    online: 0,
    warning: 0,
    offline: 0,
    total: 0,
  };
  const loadByDevice = getLoadByPanel(devices);
  const pageError = [...new Set([error, readingsError].filter(Boolean))].join(" ");

  return (
    <>
      <PageHeader
        title="Overview"
        description="Ringkasan konsumsi energi seluruh sistem"
        action={
          <span className="text-xs text-stone-500">
            {devices.length} power meter terdaftar
          </span>
        }
      />
      {isDemo || profileIsDemo ? <DemoDataNotice /> : null}
      <RealtimeConnectionBanner status={realtimeStatus} isDemo={isDemo} />
      <DataState loading={loading} error={pageError || null} />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <KpiCard
          label="Total Daya"
          value={formatNumber(totals.totalPower)}
          unit="kW"
          icon={Bolt}
          tone="accent"
        />
        <KpiCard
          label="Daya Semu"
          value={formatNumber(totals.totalApparentPower)}
          unit="kVA"
          icon={Bolt}
        />
        <KpiCard
          label="Energy Hari Ini"
          value={formatNumber(totals.energyToday)}
          unit="kWh"
          icon={PlugZap}
        />
        <KpiCard
          label="Device Online"
          value={`${totals.online}/${totals.total}`}
          icon={Wifi}
          tone={totals.offline > 0 ? "danger" : "default"}
        />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader
            title={<span className="uppercase">Profil Konsumsi 24 Jam</span>}
            subtitle={`Daya (kW) dan energy kumulatif (kWh) - ${profileIsDemo ? "profil simulasi" : "meter incoming"}`}
          />
          <CardContent>
            <PowerChart
              data={profile}
              series={OVERVIEW_SERIES}
              xAxisMode="full-day"
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader
            title={<span className="uppercase">Distribusi Beban</span>}
            subtitle="Kontribusi daya per device"
          />
          <CardContent>
            <LoadDistributionChart data={loadByDevice} />
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader
          title={<span className="uppercase">Status Device</span>}
          subtitle="Ringkasan kondisi semua power meter"
        />
        <CardContent>
          <DeviceStatusSummary devices={devices} />
        </CardContent>
      </Card>
    </>
  );
}
