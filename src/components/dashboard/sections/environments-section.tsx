'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { SectionHeader } from '@/components/dashboard/section-header';
import { agentteamsApi } from '@/lib/agentteams-api';
import { toast } from 'sonner';

type ProxySpec = { type?: string; url?: string; host?: string; port?: number; user?: string };
type EnvStatus = { phase?: string; message?: string; exposed?: boolean; boundWorkers?: string[] };
interface EnvItem {
  name: string;
  teamName: string;
  displayName?: string;
  description?: string;
  hosts: string[];
  port: number;
  user: string;
  auth: { type: string; hasSecret?: boolean };
  proxy: ProxySpec;
  tags?: string[];
  teamDefault?: boolean;
  status?: EnvStatus;
}
interface WorkerLite {
  name: string;
  model?: string;
  runtime?: string;
  phase?: string;
}

interface Draft {
  name: string;
  teamName: string;
  displayName: string;
  description: string;
  hosts: string;
  port: string;
  user: string;
  authType: 'key' | 'password';
  credential: string;
  proxyType: 'none' | 'https-ws' | 'ssh-jump';
  proxyUrl: string;
  proxyHost: string;
  proxyPort: string;
  proxyUser: string;
}

function emptyDraft(teamName: string): Draft {
  return {
    name: '',
    teamName,
    displayName: '',
    description: '',
    hosts: '',
    port: '22',
    user: 'root',
    authType: 'key',
    credential: '',
    proxyType: 'none',
    proxyUrl: '',
    proxyHost: '',
    proxyPort: '22',
    proxyUser: '',
  };
}

function draftFrom(env: EnvItem): Draft {
  const p = env.proxy || {};
  return {
    name: env.name,
    teamName: env.teamName || '',
    displayName: env.displayName || '',
    description: env.description || '',
    hosts: (env.hosts || []).join(', '),
    port: String(env.port || 22),
    user: env.user || '',
    authType: (env.auth?.type as 'key' | 'password') || 'key',
    credential: '',
    proxyType: (p.type as Draft['proxyType']) || 'none',
    proxyUrl: p.url || '',
    proxyHost: p.host || '',
    proxyPort: String(p.port || 22),
    proxyUser: p.user || '',
  };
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

export function EnvironmentsSection() {
  const [envs, setEnvs] = useState<EnvItem[]>([]);
  const [workers, setWorkers] = useState<WorkerLite[]>([]);
  const [teams, setTeams] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editing, setEditing] = useState(false);
  const [testing, setTesting] = useState('');
  const [selectedTeam, setSelectedTeam] = useState('');
  const [teamRefs, setTeamRefs] = useState<string[]>([]);
  const [teamDirty, setTeamDirty] = useState(false);
  const [selectedWorker, setSelectedWorker] = useState('');
  const [workerRefs, setWorkerRefs] = useState<string[]>([]);
  const [workerTeam, setWorkerTeam] = useState('');
  const [workerTeamRefs, setWorkerTeamRefs] = useState<string[]>([]);
  const [workerEffective, setWorkerEffective] = useState<string[]>([]);
  const [refsDirty, setRefsDirty] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const envRes = await apiJson('/api/agentteams/environments');
      if (!envRes.ok) throw new Error(String(envRes.data.error || `HTTP ${envRes.status}`));
      const envList = ((envRes.data.environments as EnvItem[]) || []).slice().sort((a, b) => a.name.localeCompare(b.name));
      setEnvs(envList);
      let wl: WorkerLite[] = [];
      try {
        const list = await agentteamsApi.listWorkers();
        wl = (list || []).map((w) => ({
          name: w.name,
          model: w.model ? String(w.model) : undefined,
          runtime: w.runtime,
          phase: w.phase,
        }));
      } catch {
        wl = [];
      }
      setWorkers(wl);
      let tl: string[] = [];
      try {
        const tlist = await agentteamsApi.listTeams();
        tl = (tlist || []).map((t) => t.name).filter(Boolean).sort();
      } catch {
        tl = [];
      }
      setTeams(tl);
      if (!selectedTeam && tl.length) {
        setSelectedTeam(tl.includes('super-ops-admin') ? 'super-ops-admin' : tl[0]);
      }
      if (!selectedWorker && wl.length) {
        const preferred = wl.find((w) => w.name === 'super-ops') || wl[0];
        setSelectedWorker(preferred.name);
      }
    } catch (error) {
      toast.error(`加载环境资源失败: ${String(error)}`);
    } finally {
      setLoading(false);
    }
  }, [selectedTeam, selectedWorker]);

  const loadTeamRefs = useCallback(async (team: string) => {
    if (!team) return;
    const r = await apiJson(`/api/agentteams/teams/${encodeURIComponent(team)}/environments`);
    if (r.ok) {
      setTeamRefs(((r.data.refs as string[]) || []).slice());
      setTeamDirty(false);
    } else {
      toast.error(`读取团队默认环境失败: ${String(r.data.error || r.status)}`);
    }
  }, []);

  const loadWorkerRefs = useCallback(async (worker: string) => {
    if (!worker) return;
    const r = await apiJson(`/api/agentteams/workers/${encodeURIComponent(worker)}/environments`);
    if (r.ok) {
      setWorkerRefs(((r.data.refs as string[]) || []).slice());
      setWorkerTeam(String(r.data.team || ''));
      setWorkerTeamRefs(((r.data.teamRefs as string[]) || []).slice());
      setWorkerEffective(((r.data.effective as string[]) || []).slice());
      setRefsDirty(false);
    } else {
      toast.error(`读取 Agent 关联失败: ${String(r.data.error || r.status)}`);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void loadTeamRefs(selectedTeam);
  }, [selectedTeam, loadTeamRefs]);

  useEffect(() => {
    void loadWorkerRefs(selectedWorker);
  }, [selectedWorker, loadWorkerRefs]);

  const saveDraft = async () => {
    if (!draft) return;
    const hosts = draft.hosts
      .split(/[\s,，]+/)
      .map((h) => h.trim())
      .filter(Boolean);
    if (!draft.name.trim() || !draft.teamName.trim() || !hosts.length || !draft.user.trim()) {
      toast.error('名称、团队、主机、用户为必填');
      return;
    }
    if (!editing && !draft.credential.trim()) {
      toast.error('新建环境必须填写凭据（私钥 PEM 或密码）');
      return;
    }
    const payload: Record<string, unknown> = {
      name: draft.name.trim(),
      teamName: draft.teamName.trim(),
      displayName: draft.displayName.trim(),
      description: draft.description.trim(),
      hosts,
      port: Number(draft.port) || 22,
      user: draft.user.trim(),
      auth: { type: draft.authType, ...(draft.credential.trim() ? { value: draft.credential } : {}) },
      proxy:
        draft.proxyType === 'https-ws'
          ? { type: 'https-ws', url: draft.proxyUrl.trim() }
          : draft.proxyType === 'ssh-jump'
            ? {
                type: 'ssh-jump',
                host: draft.proxyHost.trim(),
                port: Number(draft.proxyPort) || 22,
                user: draft.proxyUser.trim(),
              }
            : { type: 'none' },
    };
    setSaving(true);
    try {
      const r = editing
        ? await apiJson(`/api/agentteams/environments/${encodeURIComponent(draft.name)}`, {
            method: 'PUT',
            body: JSON.stringify(payload),
          })
        : await apiJson('/api/agentteams/environments', { method: 'POST', body: JSON.stringify(payload) });
      if (!r.ok) throw new Error(String(r.data.error || `HTTP ${r.status}`));
      toast.success(editing ? '环境已更新' : '环境已创建（加入团队默认或关联到 Agent 后才会暴露给 ssh-broker）');
      setDraft(null);
      setEditing(false);
      await load();
    } catch (error) {
      toast.error(`保存失败: ${String(error)}`);
    } finally {
      setSaving(false);
    }
  };

  const deleteEnv = async (name: string) => {
    if (!window.confirm(`删除环境「${name}」？团队默认与关联它的 Agent 都会自动解除关联，凭据 Secret 同步清理。`)) return;
    const r = await apiJson(`/api/agentteams/environments/${encodeURIComponent(name)}`, { method: 'DELETE' });
    if (r.ok) {
      toast.success(`已删除 ${name}`);
      await load();
      if (selectedWorker) await loadWorkerRefs(selectedWorker);
      if (selectedTeam) await loadTeamRefs(selectedTeam);
    } else {
      toast.error(`删除失败: ${String(r.data.error || r.status)}`);
    }
  };

  const testEnv = async (name: string) => {
    setTesting(name);
    try {
      const r = await apiJson(`/api/agentteams/environments/${encodeURIComponent(name)}/test`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      const result = (r.data.result || {}) as { ok?: boolean; stdout?: string; stderr?: string; error?: string };
      if (r.ok && result.ok) {
        toast.success(`连接成功: ${(result.stdout || '').trim().split('\n')[0] || 'ok'}`);
      } else {
        toast.error(`连接失败: ${result.error || result.stderr || String(r.data.error || r.status)}`);
      }
    } catch (error) {
      toast.error(`测试失败: ${String(error)}`);
    } finally {
      setTesting('');
    }
  };

  const toggleTeamRef = (name: string) => {
    setTeamDirty(true);
    setTeamRefs((cur) => (cur.includes(name) ? cur.filter((n) => n !== name) : [...cur, name]));
  };

  const saveTeamRefs = async () => {
    if (!selectedTeam) return;
    setSaving(true);
    try {
      const r = await apiJson(`/api/agentteams/teams/${encodeURIComponent(selectedTeam)}/environments`, {
        method: 'PUT',
        body: JSON.stringify({ refs: teamRefs }),
      });
      if (!r.ok) throw new Error(String(r.data.error || `HTTP ${r.status}`));
      toast.success(`已更新团队「${selectedTeam}」默认环境（${teamRefs.length} 个）`);
      setTeamDirty(false);
      await load();
      if (selectedWorker) await loadWorkerRefs(selectedWorker);
    } catch (error) {
      toast.error(`保存团队默认失败: ${String(error)}`);
    } finally {
      setSaving(false);
    }
  };

  const toggleWorkerRef = (name: string) => {
    setRefsDirty(true);
    setWorkerRefs((cur) => (cur.includes(name) ? cur.filter((n) => n !== name) : [...cur, name]));
  };

  const saveWorkerRefs = async () => {
    if (!selectedWorker) return;
    setSaving(true);
    try {
      const r = await apiJson(`/api/agentteams/workers/${encodeURIComponent(selectedWorker)}/environments`, {
        method: 'PUT',
        body: JSON.stringify({ refs: workerRefs }),
      });
      if (!r.ok) throw new Error(String(r.data.error || `HTTP ${r.status}`));
      toast.success(`已更新 ${selectedWorker} 的环境关联（有效 ${new Set([...workerTeamRefs, ...workerRefs]).size} 个）`);
      await loadWorkerRefs(selectedWorker);
      await load();
    } catch (error) {
      toast.error(`保存关联失败: ${String(error)}`);
    } finally {
      setSaving(false);
    }
  };

  const setField = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((cur) => (cur ? { ...cur, [key]: value } : cur));
  };

  const teamEnvChoices = envs.filter((e) => e.teamName === selectedTeam);

  return (
    <div className="space-y-4">
      <SectionHeader
        title="环境资源"
        description="团队级 SSH 环境资源（Environment CR）：配置主机、端口、登录用户与凭据、网络代理（直连 / 杭州 443 隧道 / SSH 跳板）。团队可设置默认环境（该团队所有 Agent 可用），Agent 可再额外关联；每个 Agent 的 SSH 工具只能看到其有效环境集合。凭据只写不读。"
        isRefreshing={loading}
        onRefresh={() => void load()}
        actions={
          <Button
            size="sm"
            onClick={() => {
              setEditing(false);
              setDraft(emptyDraft(selectedTeam || 'super-ops-admin'));
            }}
          >
            新建环境
          </Button>
        }
      />

      {draft ? (
        <Card>
          <CardContent className="space-y-3 pt-4">
            <div className="text-sm font-medium">{editing ? `编辑环境：${draft.name}` : '新建环境'}</div>
            <div className="grid gap-3 md:grid-cols-2">
              <label className="text-xs">
                <span className="text-muted-foreground">名称（字母数字-_，唯一）</span>
                <Input value={draft.name} disabled={editing} onChange={(e) => setField('name', e.target.value)} placeholder="例如 a3-physical" />
              </label>
              <label className="text-xs">
                <span className="text-muted-foreground">所属团队（Team 名）</span>
                <Input value={draft.teamName} onChange={(e) => setField('teamName', e.target.value)} placeholder="super-ops-admin" />
              </label>
              <label className="text-xs">
                <span className="text-muted-foreground">显示名</span>
                <Input value={draft.displayName} onChange={(e) => setField('displayName', e.target.value)} />
              </label>
              <label className="text-xs md:col-span-2">
                <span className="text-muted-foreground">说明</span>
                <Input value={draft.description} onChange={(e) => setField('description', e.target.value)} />
              </label>
              <label className="text-xs md:col-span-2">
                <span className="text-muted-foreground">主机列表（IP/主机名，逗号或换行分隔；需 Agent/broker 网络可达）</span>
                <textarea
                  className="mt-1 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm outline-none"
                  rows={2}
                  value={draft.hosts}
                  onChange={(e) => setField('hosts', e.target.value)}
                  placeholder="199.211.4.2, 199.211.4.3"
                />
              </label>
              <label className="text-xs">
                <span className="text-muted-foreground">端口</span>
                <Input value={draft.port} onChange={(e) => setField('port', e.target.value)} />
              </label>
              <label className="text-xs">
                <span className="text-muted-foreground">登录用户名</span>
                <Input value={draft.user} onChange={(e) => setField('user', e.target.value)} />
              </label>
              <label className="text-xs">
                <span className="text-muted-foreground">认证方式</span>
                <select
                  className="mt-1 h-9 w-full rounded-md border border-input bg-transparent px-2 text-sm"
                  value={draft.authType}
                  onChange={(e) => setField('authType', e.target.value as 'key' | 'password')}
                >
                  <option value="key">私钥（PEM）</option>
                  <option value="password">密码</option>
                </select>
              </label>
              <label className="text-xs">
                <span className="text-muted-foreground">网络代理</span>
                <select
                  className="mt-1 h-9 w-full rounded-md border border-input bg-transparent px-2 text-sm"
                  value={draft.proxyType}
                  onChange={(e) => setField('proxyType', e.target.value as Draft['proxyType'])}
                >
                  <option value="none">无（内网直连）</option>
                  <option value="https-ws">HTTPS 隧道（443，如杭州）</option>
                  <option value="ssh-jump">SSH 跳板（ProxyJump）</option>
                </select>
              </label>
              <label className="text-xs md:col-span-2">
                <span className="text-muted-foreground">
                  {draft.authType === 'key' ? '私钥 PEM 内容（只写不读）' : '登录密码（只写不读）'}
                  {editing ? ' —— 编辑时留空表示保持不变' : ''}
                </span>
                <textarea
                  className="mt-1 w-full rounded-md border border-input bg-transparent px-3 py-2 font-mono text-xs outline-none"
                  rows={3}
                  value={draft.credential}
                  onChange={(e) => setField('credential', e.target.value)}
                  placeholder={draft.authType === 'key' ? '-----BEGIN OPENSSH PRIVATE KEY-----' : '密码'}
                />
              </label>
              {draft.proxyType === 'https-ws' ? (
                <label className="text-xs md:col-span-2">
                  <span className="text-muted-foreground">隧道地址（wss://…）</span>
                  <Input value={draft.proxyUrl} onChange={(e) => setField('proxyUrl', e.target.value)} placeholder="wss://47-111-107-107.sslip.io/ssh-tunnel" />
                </label>
              ) : null}
              {draft.proxyType === 'ssh-jump' ? (
                <>
                  <label className="text-xs">
                    <span className="text-muted-foreground">跳板主机</span>
                    <Input value={draft.proxyHost} onChange={(e) => setField('proxyHost', e.target.value)} />
                  </label>
                  <label className="text-xs">
                    <span className="text-muted-foreground">跳板端口</span>
                    <Input value={draft.proxyPort} onChange={(e) => setField('proxyPort', e.target.value)} />
                  </label>
                  <label className="text-xs">
                    <span className="text-muted-foreground">跳板用户（可选）</span>
                    <Input value={draft.proxyUser} onChange={(e) => setField('proxyUser', e.target.value)} />
                  </label>
                </>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" disabled={saving} onClick={() => void saveDraft()}>
                {saving ? '保存中…' : '保存'}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setDraft(null);
                  setEditing(false);
                }}
              >
                取消
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardContent className="pt-4">
          <div className="mb-2 text-sm font-medium">团队环境资源（{envs.length}）</div>
          {envs.length === 0 ? (
            <p className="text-xs text-muted-foreground">还没有环境资源，点击「新建环境」添加。</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-muted-foreground">
                  <tr className="border-b">
                    <th className="py-2 pr-3">名称</th>
                    <th className="py-2 pr-3">团队</th>
                    <th className="py-2 pr-3">主机 / 端口 / 用户</th>
                    <th className="py-2 pr-3">认证</th>
                    <th className="py-2 pr-3">代理</th>
                    <th className="py-2 pr-3">状态</th>
                    <th className="py-2 pr-3">可用 Agent</th>
                    <th className="py-2">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {envs.map((env) => {
                    const st = env.status || {};
                    return (
                      <tr key={env.name} className="border-b align-top">
                        <td className="py-2 pr-3 font-medium">
                          {env.name}
                          {env.teamDefault ? <span className="ml-1 rounded bg-muted px-1 text-[10px]">团队默认</span> : null}
                          {env.displayName ? <div className="text-muted-foreground">{env.displayName}</div> : null}
                        </td>
                        <td className="py-2 pr-3">{env.teamName}</td>
                        <td className="py-2 pr-3">
                          <div className="max-w-[260px] break-all">{(env.hosts || []).join(', ')}</div>
                          <div className="text-muted-foreground">
                            :{env.port} · {env.user}
                          </div>
                        </td>
                        <td className="py-2 pr-3">{env.auth?.type === 'password' ? '密码' : '私钥'}</td>
                        <td className="py-2 pr-3">
                          {env.proxy?.type === 'https-ws'
                            ? `HTTPS 隧道 ${env.proxy.url || ''}`
                            : env.proxy?.type === 'ssh-jump'
                              ? `SSH 跳板 ${env.proxy.host || ''}:${env.proxy.port || 22}`
                              : '直连'}
                        </td>
                        <td className="py-2 pr-3">
                          <span className={st.phase === 'Active' ? 'text-emerald-600' : 'text-amber-600'}>{st.phase || '-'}</span>
                          {st.exposed ? <div className="text-emerald-600">已暴露给 broker</div> : <div className="text-muted-foreground">未关联</div>}
                          {st.message ? <div className="text-muted-foreground">{st.message}</div> : null}
                        </td>
                        <td className="py-2 pr-3">{(st.boundWorkers || []).join(', ') || '-'}</td>
                        <td className="py-2">
                          <div className="flex flex-wrap gap-1">
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={testing === env.name || !st.exposed}
                              onClick={() => void testEnv(env.name)}
                            >
                              {testing === env.name ? '测试中…' : '测试连接'}
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setEditing(true);
                                setDraft(draftFrom(env));
                              }}
                            >
                              编辑
                            </Button>
                            <Button size="sm" variant="destructive" onClick={() => void deleteEnv(env.name)}>
                              删除
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-3 pt-4">
          <div className="text-sm font-medium">团队默认环境</div>
          <p className="text-xs text-muted-foreground">
            写入 Team.spec.environmentRefs：该团队的所有 Agent 默认都能使用这些环境（与 Agent 自身额外关联取并集）。
          </p>
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-xs">
              <span className="text-muted-foreground">团队</span>
              <select
                className="mt-1 h-9 min-w-[180px] rounded-md border border-input bg-transparent px-2 text-sm"
                value={selectedTeam}
                onChange={(e) => setSelectedTeam(e.target.value)}
              >
                {teams.length === 0 ? <option value="">（无）</option> : null}
                {teams.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
            <Button size="sm" disabled={saving || !selectedTeam || !teamDirty} onClick={() => void saveTeamRefs()}>
              {saving ? '保存中…' : '保存团队默认'}
            </Button>
            <span className="text-xs text-muted-foreground">
              已选 {teamRefs.length} 个 / 团队环境 {teamEnvChoices.length} 个
            </span>
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {teamEnvChoices.map((env) => (
              <label key={env.name} className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={teamRefs.includes(env.name)} onChange={() => toggleTeamRef(env.name)} />
                <span>{env.name}</span>
              </label>
            ))}
            {teamEnvChoices.length === 0 ? <span className="text-xs text-muted-foreground">该团队暂无环境资源</span> : null}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-3 pt-4">
          <div className="text-sm font-medium">Agent 关联环境（额外）</div>
          <p className="text-xs text-muted-foreground">
            选择 Agent 并勾选它额外可用的环境。团队默认环境已自动生效（灰显勾选），Agent 有效环境 = 团队默认 ∪ 本 Agent 关联；ssh-broker 按每个 Agent 的有效集合做隔离。
          </p>
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-xs">
              <span className="text-muted-foreground">Agent</span>
              <select
                className="mt-1 h-9 min-w-[180px] rounded-md border border-input bg-transparent px-2 text-sm"
                value={selectedWorker}
                onChange={(e) => setSelectedWorker(e.target.value)}
              >
                {workers.length === 0 ? <option value="">（无）</option> : null}
                {workers.map((w) => (
                  <option key={w.name} value={w.name}>
                    {w.name}
                    {w.model ? ` · ${String(w.model)}` : ''}
                  </option>
                ))}
              </select>
            </label>
            <Button size="sm" disabled={saving || !selectedWorker || !refsDirty} onClick={() => void saveWorkerRefs()}>
              {saving ? '保存中…' : '保存 Agent 关联'}
            </Button>
            <span className="text-xs text-muted-foreground">
              {workerTeam ? `团队 ${workerTeam} · ` : ''}团队默认 {workerTeamRefs.length} 个 · 额外 {workerRefs.length} 个 · 有效 {workerEffective.length} 个
            </span>
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {envs.map((env) => {
              const fromTeam = workerTeamRefs.includes(env.name);
              return (
                <label key={env.name} className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={fromTeam || workerRefs.includes(env.name)}
                    disabled={fromTeam}
                    onChange={() => toggleWorkerRef(env.name)}
                  />
                  <span>
                    {env.name}
                    <span className="text-muted-foreground">（{env.teamName}）</span>
                    {fromTeam ? <span className="ml-1 rounded bg-muted px-1 text-[10px]">团队默认</span> : null}
                  </span>
                </label>
              );
            })}
            {envs.length === 0 ? <span className="text-xs text-muted-foreground">暂无环境可选</span> : null}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
