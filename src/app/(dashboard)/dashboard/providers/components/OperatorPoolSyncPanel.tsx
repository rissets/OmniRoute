"use client";

import { useCallback, useEffect, useState } from "react";
import { Badge, Button, Card } from "@/shared/components";
import Icon from "@/shared/components/Icon";

type OperatorPoolResponse = {
  configured?: boolean;
  error?: string;
  hellodigi?: Record<string, unknown> | null;
  tenantSyncConfig?: Record<string, unknown> | null;
  providerPools?: Record<string, unknown> | null;
};

function fmtNum(value: unknown): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return "0";
  return num.toLocaleString("id-ID");
}

function fmtUsdFromNano(value: unknown): string {
  const nano = Number(value ?? 0);
  if (!Number.isFinite(nano)) return "$0.00";
  return `$${(nano / 1_000_000_000).toFixed(4)}`;
}

export default function OperatorPoolSyncPanel() {
  const [data, setData] = useState<OperatorPoolResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [pulling, setPulling] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const loadPool = useCallback(
    () =>
      fetch("/api/operator-pool", { cache: "no-store" })
        .then((res) => res.json() as Promise<OperatorPoolResponse>)
        .then(setData)
        .catch(() => setData({ configured: false, error: "Gagal memuat status pool Gateway BP" }))
        .finally(() => setLoading(false)),
    []
  );

  useEffect(() => {
    void loadPool();
  }, [loadPool]);

  const refreshPool = () => {
    setLoading(true);
    return loadPool();
  };

  const handlePull = async () => {
    setPulling(true);
    setMessage(null);
    try {
      const res = await fetch("/api/operator-pool", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "pull" }),
      });
      const json = (await res.json()) as Record<string, unknown>;
      if (!res.ok) {
        setMessage(String(json.error || "Sync pull gagal"));
      } else {
        setMessage(
          `Sinkronisasi DigiPod selesai: ${Number(json.synced_models ?? 0)} model ditemukan.`
        );
        await refreshPool();
      }
    } catch {
      setMessage("Gagal menjalankan sinkronisasi DigiPod.");
    } finally {
      setPulling(false);
    }
  };

  if (loading) {
    return (
      <Card padding="md">
        <div className="text-sm text-text-muted">
          Memuat status pool token & biaya Gateway BP...
        </div>
      </Card>
    );
  }

  if (!data || data.configured === false) {
    return (
      <Card padding="md">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-text-main">Sinkronisasi Pool Gateway BP</h3>
            <p className="text-xs text-text-muted mt-0.5">
              Integrasi OIDC ke Gateway BP belum dikonfigurasi pada environment lokal ini.
            </p>
          </div>
          <Badge variant="default">Standby</Badge>
        </div>
      </Card>
    );
  }

  const hd = (data.hellodigi || {}) as Record<string, any>;
  const hdQuota = (hd.quota || {}) as Record<string, unknown>;
  const pools = (data.providerPools || {}) as Record<string, any>;
  const directPool = (pools.direct_pool || {}) as Record<string, unknown>;
  const providerRows = Array.isArray(pools.providers)
    ? (pools.providers as Array<Record<string, unknown>>)
    : [];

  return (
    <Card padding="md">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-text-main flex items-center gap-2">
              <Icon name="sync" size={16} />
              Status Pool & Sinkronisasi Gateway BP (Read-Only / OIDC)
            </h3>
            <p className="text-xs text-text-muted mt-0.5">
              Pool token disinkronkan dari DigiPod; Pool biaya BP (USD) & top-up provider lain
              dikelola di Control Panel (/console).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" icon="refresh" onClick={() => void refreshPool()}>
              Muat Ulang
            </Button>
            <Button
              size="sm"
              icon="sync"
              loading={pulling}
              onClick={() => void handlePull()}
              disabled={pulling}
            >
              Sync DigiPod
            </Button>
          </div>
        </div>

        {message && (
          <div className="text-xs px-3 py-2 rounded-lg bg-surface-subtle text-text-main">
            {message}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="rounded-lg border border-border-subtle p-3 flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-text-main">Pool token DigiPod</span>
              <Badge variant={hd.enabled ? "success" : "default"}>
                {hd.enabled ? "Aktif" : "Nonaktif"}
              </Badge>
            </div>
            <div className="text-xs text-text-muted">
              Sisa Token:{" "}
              <strong className="text-text-main">
                {fmtNum(hdQuota.remaining_tokens ?? hd.remaining_tokens)}
              </strong>
              {" / "}
              Kuota:{" "}
              <strong className="text-text-main">
                {fmtNum(hdQuota.granted_tokens ?? hd.granted_tokens)}
              </strong>
            </div>
            <div className="text-xs text-text-muted">
              Terpakai: {fmtNum(hdQuota.used_tokens ?? hd.used_tokens)} token
            </div>
          </div>

          <div className="rounded-lg border border-border-subtle p-3 flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-text-main">
                Pool biaya BP (Control Panel — Read-Only)
              </span>
              <Badge variant="default">Read-Only</Badge>
            </div>
            <div className="text-xs text-text-muted">
              Saldo Pool biaya BP:{" "}
              <strong className="text-text-main">
                {fmtUsdFromNano(directPool.balance_nano_usd ?? pools.direct_balance_nano_usd)}
              </strong>
            </div>
            <div className="text-xs text-text-muted">
              Provider aktif terpantau: {providerRows.length}
            </div>
          </div>
        </div>
      </div>
    </Card>
  );
}
