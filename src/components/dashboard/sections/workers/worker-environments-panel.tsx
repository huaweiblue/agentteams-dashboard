'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';

interface EnvItem {
  name: string;
  displayName?: string;
  host: string;
  port: number;
  user: string;
  auth?: { type?: string };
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

export function WorkerEnvironmentsPanel({ workerName }: { workerName: string }) {
  const [envs, setEnvs] = useState<EnvItem[]>([]);
  const [team, setTeam] = useState('');
  const [refs, setRefs] = useState<string[]>([]);
  const [teamRefs, setTeamRefs] = useState<string[]>([]);
  const [effective, setEffective] = useState<string[]>([]);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const wRes = await apiJson(`/api/agentteams/workers/${encodeURIComponent(workerName)}/environments`);
      if (!wRes.ok) throw new Error(String(wRes.data.error || `HTTP ${wRes.status}`));
      const workerTeam = String(wRes.data.team || '');
      setTeam(workerTeam);
      setRefs(((wRes.data.refs as string[]) || []).slice());
      setTeamRefs(((wRes.data.teamRefs as string[]) || []).slice());
      setEffective(((wRes.data.effective as string[]) || []).slice());
      setDirty(false);
      const envUrl = workerTeam
        ? `/api/agentteams/environments?team=${encodeURIComponent(workerTeam)}`
        : '/api/agentteams/environments';
      const envRes = await apiJson(envUrl);
      if (!envRes.ok) throw new Error(String(envRes.data.error || `HTTP ${envRes.status}`));
      setEnvs(((envRes.data.environments as EnvItem[]) || []).slice().sort((a, b) => a.name.localeCompare(b.name)));
    } catch (error) {
      toast.error(`加载 Agent 环境关联失败: ${String(error)}`);
    } finally {
      setLoading(false);
    }
  }, [workerName]);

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
      const r = await apiJson(`/api/agentteams/workers/${encodeURIComponent(workerName)}/environments`, {
        method: 'PUT',
        body: JSON.stringify({ refs }),
      });
      if (!r.ok) throw new Error(String(r.data.error || `HTTP ${r.status}`));
      toast.success(`已更新 ${workerName} 的环境关联（有效 ${new Set([...teamRefs, ...refs]).size} 个）`);
      await load();
    } catch (error) {
      toast.error(`保存 Agent 关联失败: ${String(error)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3 rounded-lg border p-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium">环境资源关联</div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            团队默认环境已自动生效（灰显只读）；可额外勾选该 Agent 专属可用环境（1..n 个）。有效环境 = 团队默认 ∪ 额外关联，ssh-broker 按有效集合做隔离。
          </p>
        </div>
        <Button size="sm" variant="outline" disabled={loading} onClick={() => void load()}>
          {loading ? '刷新中…' : '刷新'}
        </Button>
        <Button size="sm" disabled={saving || !dirty} onClick={() => void save()}>
          {saving ? '保存中…' : '保存关联'}
        </Button>
      </div>
      <div className="text-xs text-muted-foreground">
        {team ? `团队 ${team} · ` : ''}团队默认 {teamRefs.length} 个 · 额外 {refs.length} 个 · 有效 {effective.length} 个
      </div>
      {envs.length === 0 ? (
        <p className="text-xs text-muted-foreground">该团队暂无环境资源，请先到「资产中心 → 环境资源」新建，并在「团队设置 → 环境资源」设为团队默认。</p>
      ) : (
        <div className="grid gap-2 md:grid-cols-2">
          {envs.map((env) => {
            const fromTeam = teamRefs.includes(env.name);
            return (
              <label key={env.name} className="flex items-start gap-2 rounded-md border px-2.5 py-2 text-xs">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={fromTeam || refs.includes(env.name)}
                  disabled={fromTeam}
                  onChange={() => toggle(env.name)}
                />
                <span className="min-w-0">
                  <span className="font-medium">{env.name}</span>
                  {fromTeam ? <span className="ml-1 rounded bg-muted px-1 text-[10px]">团队默认</span> : null}
                  <span className="ml-1 text-muted-foreground">
                    {env.host}:{env.port} · {env.user} · {env.auth?.type === 'password' ? '密码' : '私钥'}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}
