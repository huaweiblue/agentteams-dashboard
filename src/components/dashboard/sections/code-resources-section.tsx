'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { SectionHeader } from '@/components/dashboard/section-header';

type CodeRepo = {
  alias: string;
  provider: string;
  source: string;
  local: string;
  default_branch?: string;
  hook_status?: string;
  hook_url?: string;
  mirror_status?: string;
  last_sync?: string;
  last_sync_trigger?: string;
  has_read_credential?: boolean;
  has_write_credential?: boolean;
};

type Grant = { agent: string; repo: string; permission: 'none' | 'read' | 'write' };

type TeamDetail = {
  team: string;
  repos: CodeRepo[];
  grants: Grant[];
  agent_names?: string[];
};

type TeamsResponse = { teams?: string[] } | string[];

const base = '/api/agentteams/code-resources';

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${base}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    cache: 'no-store',
  });
  const text = await response.text();
  let data: unknown = text;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    // Keep non-JSON text for the error message.
  }
  if (!response.ok) {
    const message = data && typeof data === 'object' && 'error' in data
      ? String((data as { error: unknown }).error)
      : String(data || `请求失败 (${response.status})`);
    throw new Error(message);
  }
  return data as T;
}

function statusTone(value?: string) {
  const status = (value || '').toLowerCase();
  if (status === 'created' || status === 'triggered' || status === 'existing' || status === 'synced' || status === 'ok') {
    return 'border-emerald-500/30 text-emerald-600 dark:text-emerald-400';
  }
  if (status.startsWith('error') || status === 'failed') {
    return 'border-destructive/30 text-destructive';
  }
  return 'border-amber-500/30 text-amber-700 dark:text-amber-400';
}

function shortTime(value?: string) {
  if (!value) return '—';
  return value.replace('T', ' ').replace(/\.\d+/, '');
}

export function CodeResourcesSection() {
  const [teams, setTeams] = useState<string[]>([]);
  const [team, setTeam] = useState('');
  const [detail, setDetail] = useState<TeamDetail | null>(null);
  const [permissions, setPermissions] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [newRepo, setNewRepo] = useState({ alias: '', provider: 'gitcode', source: '', local: '' });

  const loadDetail = useCallback(async (name: string) => {
    if (!name) {
      setDetail(null);
      return;
    }
    const data = await api<TeamDetail>(`/teams/${encodeURIComponent(name)}`);
    setDetail(data);
    const next: Record<string, string> = {};
    const agents = Array.from(new Set([...(data.agent_names || []), ...(data.grants || []).map((g) => g.agent)]));
    for (const agent of agents) {
      for (const repo of data.repos || []) {
        const grant = (data.grants || []).find((g) => g.agent === agent && g.repo === repo.alias);
        next[`${agent}::${repo.alias}`] = grant?.permission || 'none';
      }
    }
    setPermissions(next);
  }, []);

  const refresh = useCallback(async (name = team) => {
    setLoading(true);
    setError('');
    try {
      const listed = await api<TeamsResponse>('/teams');
      const names = Array.isArray(listed) ? listed : listed.teams || [];
      setTeams(names);
      const selected = name && names.includes(name) ? name : names[0] || '';
      setTeam(selected);
      await loadDetail(selected);
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载代码资源失败');
    } finally {
      setLoading(false);
    }
  }, [team, loadDetail]);

  useEffect(() => {
    void refresh();
    // Initial load only; team changes call loadDetail directly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectTeam = async (name: string) => {
    setTeam(name);
    setError('');
    setNotice('');
    setLoading(true);
    try {
      await loadDetail(name);
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载团队失败');
    } finally {
      setLoading(false);
    }
  };

  const agents = useMemo(() => {
    if (!detail) return [];
    return Array.from(new Set([...(detail.agent_names || []), ...(detail.grants || []).map((g) => g.agent)])).sort();
  }, [detail]);

  async function action(label: string, fn: () => Promise<string | void>) {
    setBusy(label);
    setError('');
    setNotice('');
    try {
      const message = await fn();
      if (message) setNotice(message);
      await loadDetail(team);
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作失败');
    } finally {
      setBusy('');
    }
  }

  async function savePermissions() {
    if (!detail) return;
    await action('grants', async () => {
      const grants = Object.entries(permissions)
        .filter(([, permission]) => permission === 'read' || permission === 'write')
        .map(([key, permission]) => {
          const [agent, repo] = key.split('::');
          return { agent, repo, permission };
        });
      const result = await api<{ provision?: unknown[] }>(`/teams/${encodeURIComponent(team)}/grants`, {
        method: 'POST',
        body: JSON.stringify({ grants }),
      });
      const failed = (result.provision || []).filter((item) => {
        if (!item || typeof item !== 'object') return false;
        return (item as { ok?: unknown }).ok === false;
      });
      return failed.length ? `权限已保存，但有 ${failed.length} 个 Worker 绑定失败` : 'Agent 权限已保存，并已同步 Worker MCP 绑定。';
    });
  }

  async function addRepo(event: React.FormEvent) {
    event.preventDefault();
    if (!newRepo.alias.trim() || !newRepo.source.trim()) {
      setError('请填写仓库别名和上游 owner/repo');
      return;
    }
    await action('add', async () => {
      const result = await api<{ hook_status?: string; hook_note?: string }>(`/teams/${encodeURIComponent(team)}/repos`, {
        method: 'POST',
        body: JSON.stringify({
          alias: newRepo.alias.trim(),
          provider: newRepo.provider,
          source: newRepo.source.trim(),
          local: newRepo.local.trim() || undefined,
          create_mirror: true,
          create_hook: true,
        }),
      });
      setNewRepo({ alias: '', provider: 'gitcode', source: '', local: '' });
      setShowAdd(false);
      return `仓库已登记；Webhook 状态：${result.hook_status || '未知'}${result.hook_note ? `（${result.hook_note}）` : ''}。镜像同步可能需要几十秒。`;
    });
  }

  return (
    <div className="space-y-4">
      <SectionHeader
        title={`代码资源 · ${detail?.repos?.length ?? 0}`}
        description="GitCode / GitHub / Gitee 仓库统一镜像到本地 Gitea；读取走本地镜像，写操作只通过上游 PR。"
        onRefresh={() => void refresh()}
        isRefreshing={loading}
        meta={
          <select
            aria-label="选择团队"
            value={team}
            onChange={(event) => void selectTeam(event.target.value)}
            className="h-9 rounded-md border bg-background px-3 text-sm"
          >
            {teams.length === 0 && <option value="">暂无团队</option>}
            {teams.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        }
        actions={<Button size="sm" variant="outline" onClick={() => setShowAdd((value) => !value)}>{showAdd ? '收起添加' : '添加仓库'}</Button>}
      />

      {!team && !loading && (
        <Card><CardContent className="p-6 text-sm text-muted-foreground">还没有代码资源团队。可先在 broker 中创建团队并登记仓库，或通过 API 创建。</CardContent></Card>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {notice && <p role="status" className="text-sm text-emerald-600 dark:text-emerald-400">{notice}</p>}

      {showAdd && team && (
        <Card>
          <CardContent className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
            <label className="space-y-1 text-xs text-muted-foreground">
              别名
              <Input value={newRepo.alias} onChange={(event) => setNewRepo({ ...newRepo, alias: event.target.value })} placeholder="aidd-platform" className="mt-1" />
            </label>
            <label className="space-y-1 text-xs text-muted-foreground">
              来源
              <select value={newRepo.provider} onChange={(event) => setNewRepo({ ...newRepo, provider: event.target.value })} className="mt-1 h-9 w-full rounded-md border bg-background px-3 text-sm">
                <option value="gitcode">GitCode</option>
                <option value="github">GitHub</option>
                <option value="gitee">Gitee</option>
              </select>
            </label>
            <label className="space-y-1 text-xs text-muted-foreground">
              上游 owner/repo
              <Input value={newRepo.source} onChange={(event) => setNewRepo({ ...newRepo, source: event.target.value })} placeholder="AECG/aidd-platform" className="mt-1" />
            </label>
            <label className="space-y-1 text-xs text-muted-foreground">
              本地 owner/repo
              <Input value={newRepo.local} onChange={(event) => setNewRepo({ ...newRepo, local: event.target.value })} placeholder="留空则使用 aecg/别名" className="mt-1" />
            </label>
            <div className="flex items-end">
              <Button type="submit" form="add-code-repo" disabled={busy === 'add'}>{busy === 'add' ? '保存中…' : '保存'}</Button>
            </div>
            <form id="add-code-repo" onSubmit={addRepo} className="hidden" />
            <p className="col-span-full text-xs text-muted-foreground">私有仓库的上游凭据需预先在 broker 的 Kubernetes Secret 中配置；本页面不接收 Token。</p>
          </CardContent>
        </Card>
      )}

      {detail && detail.repos.length === 0 && <Card><CardContent className="p-6 text-sm text-muted-foreground">该团队还没有登记代码仓库。</CardContent></Card>}

      {detail && detail.repos.length > 0 && (
        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">仓库</th>
                    <th className="px-4 py-3">上游</th>
                    <th className="px-4 py-3">本地镜像</th>
                    <th className="px-4 py-3">Webhook</th>
                    <th className="px-4 py-3">最近同步</th>
                    <th className="px-4 py-3">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.repos.map((repo) => (
                    <tr key={repo.alias} className="border-b last:border-0 align-top">
                      <td className="px-4 py-3 font-medium">{repo.alias}<div className="mt-1 text-xs text-muted-foreground">{repo.default_branch || '—'}</div></td>
                      <td className="px-4 py-3"><Badge variant="outline">{repo.provider}</Badge><div className="mt-1 break-all text-xs text-muted-foreground">{repo.source}</div></td>
                      <td className="px-4 py-3"><div className="break-all">{repo.local}</div><Badge variant="outline" className="mt-1 text-xs">{repo.mirror_status || '未知'}</Badge></td>
                      <td className="px-4 py-3"><Badge variant="outline" className={statusTone(repo.hook_status)}>{repo.hook_status || '未配置'}</Badge>{repo.hook_url && <div className="mt-1 max-w-64 break-all text-xs text-muted-foreground">{repo.hook_url}</div>}</td>
                      <td className="px-4 py-3 text-xs text-muted-foreground"><div>{shortTime(repo.last_sync)}</div><div>{repo.last_sync_trigger || '—'}</div></td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-2">
                          <Button size="sm" variant="outline" onClick={() => void action(`sync-${repo.alias}`, async () => {
                            await api(`/teams/${encodeURIComponent(team)}/repos/${encodeURIComponent(repo.alias)}/sync`, { method: 'POST' });
                            return `已触发 ${repo.alias} 同步；完成后刷新可查看镜像状态。`;
                          })} disabled={busy === `sync-${repo.alias}`}>{busy === `sync-${repo.alias}` ? '同步中…' : '立即同步'}</Button>
                          <Button size="sm" variant="ghost" onClick={() => void action(`hook-${repo.alias}`, async () => {
                            const result = await api<{ hook_status?: string; hook_note?: string }>(`/teams/${encodeURIComponent(team)}/repos/${encodeURIComponent(repo.alias)}/hook`, { method: 'POST' });
                            return `Webhook：${result.hook_status || '未知'}${result.hook_note ? `（${result.hook_note}）` : ''}`;
                          })} disabled={busy === `hook-${repo.alias}`}>{busy === `hook-${repo.alias}` ? '检查中…' : '配置 Webhook'}</Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {detail && detail.repos.length > 0 && (
        <Card>
          <CardContent className="p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold">Agent 权限矩阵</h2>
                <p className="text-xs text-muted-foreground">读取走本地只读镜像；write 允许通过 broker 在对应上游创建分支与 PR，不能直接推主分支。</p>
              </div>
              <Button size="sm" onClick={() => void savePermissions()} disabled={busy === 'grants'}>{busy === 'grants' ? '保存中…' : '保存权限'}</Button>
            </div>
            {agents.length === 0 ? (
              <p className="text-sm text-muted-foreground">还没有 Agent 授权记录。</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-b text-left text-xs text-muted-foreground">
                    <tr><th className="px-3 py-2">Agent</th>{detail.repos.map((repo) => <th key={repo.alias} className="px-3 py-2">{repo.alias}</th>)}</tr>
                  </thead>
                  <tbody>
                    {agents.map((agent) => (
                      <tr key={agent} className="border-b last:border-0">
                        <td className="px-3 py-2 font-medium">{agent}</td>
                        {detail.repos.map((repo) => {
                          const key = `${agent}::${repo.alias}`;
                          return (
                            <td key={repo.alias} className="px-3 py-2">
                              <select
                                aria-label={`${agent} 对 ${repo.alias} 的权限`}
                                value={permissions[key] || 'none'}
                                onChange={(event) => setPermissions({ ...permissions, [key]: event.target.value })}
                                className="h-8 rounded-md border bg-background px-2 text-xs"
                              >
                                <option value="none">无</option>
                                <option value="read">read</option>
                                <option value="write">write</option>
                              </select>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
