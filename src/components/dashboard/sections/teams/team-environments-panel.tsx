'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';

interface EnvItem {
  name: string;
  displayName?: string;
  description?: string;
  host: string;
  port: number;
  user: string;
  auth?: { type?: string };
  status?: { phase?: string; exposed?: boolean };
}

async function apiJson(url: string, init?: RequestInit): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const res = await fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    cache: 'no-store',
  });
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    data = {};
  }
  return { ok: res.ok, status: res.status, data };
}

export function TeamEnvironmentsPanel({ teamName }: { teamName: string }) {
  const [envs, setEnvs] = useState<EnvItem[]>([]);
  const [refs, setRefs] = useState<string[]>([]);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [envRes, teamRes] = await Promise.all([
        apiJson(`/api/agentteams/environments?team=${encodeURIComponent(teamName)}`),
        apiJson(`/api/agentteams/teams/${encodeURIComponent(teamName)}/environments`),
      ]);
      if (!envRes.ok) throw new Error(String(envRes.data.error || `HTTP ${envRes.status}`));
      if (!teamRes.ok) throw new Error(String(teamRes.data.error || `HTTP ${teamRes.status}`));
      setEnvs(((envRes.data.environments as EnvItem[]) || []).slice().sort((a, b) => a.name.localeCompare(b.name)));
      setRefs(((teamRes.data.refs as string[]) || []).slice());
      setDirty(false);
    } catch (error) {
      toast.error(`加载团队环境失败: ${String(error)}`);
    } finally {
      setLoading(false);
    }
  }, [teamName]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggle = (name: string) => {
    setDirty(true);
    setRefs((cur) => (cur.includes(name) ? cur.filter((n) => n !== name) : [...cur, name]));
  };

  const save = async () => {
    setSaving(true);
    try {
      const r = await apiJson(`/api/agentteams/teams/${encodeURIComponent(teamName)}/environments`, {
        method: 'PUT',
        body: JSON.stringify({ refs }),
      });
      if (!r.ok) throw new Error(String(r.data.error || `HTTP ${r.status}`));
      toast.success(`已更新团队「${teamName}」默认环境（${refs.length} 个）`);
      setDirty(false);
      await load();
    } catch (error) {
      toast.error(`保存团队默认失败: ${String(error)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3 rounded-lg border p-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium">团队默认环境</div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            写入 Team.spec.environmentRefs：该团队所有 Agent 默认都能使用这些环境（与 Agent 自身额外关联取并集）。
          </p>
        </div>
        <Button size="sm" variant="outline" disabled={loading} onClick={() => void load()}>
          {loading ? '刷新中…' : '刷新'}
        </Button>
        <Button size="sm" disabled={saving || !dirty} onClick={() => void save()}>
          {saving ? '保存中…' : '保存团队默认'}
        </Button>
      </div>
      <div className="text-xs text-muted-foreground">
        已选 {refs.length} 个 / 团队环境 {envs.length} 个
      </div>
      {envs.length === 0 ? (
        <p className="text-xs text-muted-foreground">该团队暂无环境资源，请先到「资产中心 → 环境资源」新建。</p>
      ) : (
        <div className="grid gap-2 md:grid-cols-2">
          {envs.map((env) => (
            <label key={env.name} className="flex items-start gap-2 rounded-md border px-2.5 py-2 text-xs">
              <input type="checkbox" className="mt-0.5" checked={refs.includes(env.name)} onChange={() => toggle(env.name)} />
              <span className="min-w-0">
                <span className="font-medium">{env.name}</span>
                <span className="ml-1 text-muted-foreground">
                  {env.host}:{env.port} · {env.user} · {env.auth?.type === 'password' ? '密码' : '私钥'}
                </span>
                {env.displayName ? <span className="block text-muted-foreground">{env.displayName}</span> : null}
              </span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
