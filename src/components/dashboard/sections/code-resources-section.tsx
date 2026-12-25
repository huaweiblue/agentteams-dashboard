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
  teams?: string[];
};

type Grant = { agent: string; repo: string; permission: 'none' | 'read' | 'write' };

type TeamDetail = {
  team: string;
  repos: CodeRepo[];
  grants: Grant[];
  agent_names?: string[];
  agents?: Array<{ team?: string; agent?: string; created_at?: string }>;
};

type CodeResourcesSectionProps = {
  /** 在团队设置页内嵌时固定当前团队；只显示并配置该团队关联的仓库权限。 */
  fixedTeam?: string;
  /** 团队内尚未生成 broker token 的 Agent 也要出现在权限矩阵里。 */
  agentNames?: string[];
};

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

function matches(repo: CodeRepo, query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [repo.alias, repo.provider, repo.source, repo.local, ...(repo.teams || [])]
    .some((value) => (value || '').toLowerCase().includes(q));
}

export function CodeResourcesSection({ fixedTeam, agentNames = [] }: CodeResourcesSectionProps = {}) {
  const [catalog, setCatalog] = useState<CodeRepo[]>([]);
  const [detail, setDetail] = useState<TeamDetail | null>(null);
  const [permissions, setPermissions] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [showLink, setShowLink] = useState(false);
  const [linkSearch, setLinkSearch] = useState('');
  const [newRepo, setNewRepo] = useState({ alias: '', provider: 'gitcode', source: '', local: '' });

  const teamRepos = fixedTeam ? detail?.repos || [] : [];
  const visibleRepos = fixedTeam ? teamRepos.filter((repo) => matches(repo, search)) : catalog.filter((repo) => matches(repo, search));
  const agents = useMemo(() => {
    if (!detail) return [];
    return Array.from(new Set([
      ...(detail.agent_names || []),
      ...(detail.agents || []).map((item) => item.agent || '').filter(Boolean),
      ...(detail.grants || []).map((g) => g.agent),
      ...agentNames,
    ])).sort();
  }, [detail, agentNames]);

  const loadCatalog = useCallback(async () => {
    const data = await api<{ repos?: CodeRepo[] }>('/repos');
    setCatalog(data.repos || []);
  }, []);

  const loadTeam = useCallback(async (name: string) => {
    const data = await api<TeamDetail>(`/teams/${encodeURIComponent(name)}`);
    setDetail(data);
    const next: Record<string, string> = {};
    const teamAgents = Array.from(new Set([
      ...(data.agent_names || []),
      ...(data.agents || []).map((item) => item.agent || '').filter(Boolean),
      ...(data.grants || []).map((g) => g.agent),
      ...agentNames,
    ]));
    for (const agent of teamAgents) {
      for (const repo of data.repos || []) {
        const grant = (data.grants || []).find((g) => g.agent === agent && g.repo === repo.alias);
        next[`${agent}::${repo.alias}`] = grant?.permission || 'none';
      }
    }
    setPermissions(next);
  }, [agentNames]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      if (fixedTeam) {
        await loadTeam(fixedTeam);
      } else {
        await loadCatalog();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载代码资源失败');
    } finally {
      setLoading(false);
    }
  }, [fixedTeam, loadTeam, loadCatalog]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!fixedTeam) setShowLink(false);
  }, [fixedTeam]);

  async function action(label: string, fn: () => Promise<string | void>) {
    setBusy(label);
    setError('');
    setNotice('');
    try {
      const message = await fn();
      if (message) setNotice(message);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作失败');
    } finally {
      setBusy('');
    }
  }

  async function loadLinkCandidates() {
    setError('');
    setNotice('');
    try {
      const data = await api<{ repos?: CodeRepo[] }>('/repos');
      setCatalog(data.repos || []);
      setShowLink(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载资产中心代码资源失败');
    }
  }

  async function addRepo(event: React.FormEvent) {
    event.preventDefault();
    if (!newRepo.alias.trim() || !newRepo.source.trim()) {
      setError('请填写仓库别名和上游 owner/repo');
      return;
    }
    await action('add', async () => {
      const result = await api<{ hook_status?: string; hook_note?: string }>('/repos', {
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
      return `代码资源已添加；Webhook 状态：${result.hook_status || '未知'}${result.hook_note ? `（${result.hook_note}）` : ''}。镜像同步可能需要几十秒。`;
    });
  }

  async function linkRepo(alias: string) {
    if (!fixedTeam) return;
    await action(`link-${alias}`, async () => {
      await api(`/teams/${encodeURIComponent(fixedTeam)}/repos/${encodeURIComponent(alias)}`, { method: 'POST' });
      setLinkSearch('');
      setShowLink(false);
      return `已关联 ${alias}；接下来可在权限矩阵中为 Agent 配置 read/write。`;
    });
  }

  async function unlinkRepo(alias: string) {
    if (!fixedTeam) return;
    if (!window.confirm(`解除团队与 ${alias} 的关联？该团队内针对此仓库的 Agent 授权会同时删除，资产中心中的仓库和本地镜像不受影响。`)) return;
    await action(`unlink-${alias}`, async () => {
      await api(`/teams/${encodeURIComponent(fixedTeam)}/repos/${encodeURIComponent(alias)}`, { method: 'DELETE' });
      return `已解除关联 ${alias}。`;
    });
  }

  async function savePermissions() {
    if (!fixedTeam || !detail) return;
    await action('grants', async () => {
      const grants = Object.entries(permissions)
        .filter(([, permission]) => permission === 'read' || permission === 'write')
        .map(([key, permission]) => {
          const [agent, repo] = key.split('::');
          return { agent, repo, permission };
        });
      const result = await api<{ provision?: unknown[] }>(`/teams/${encodeURIComponent(fixedTeam)}/grants`, {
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

  const linkCandidates = useMemo(() => {
    if (!fixedTeam) return [];
    const associated = new Set(teamRepos.map((repo) => repo.alias));
    return catalog.filter((repo) => !associated.has(repo.alias) && matches(repo, linkSearch));
  }, [catalog, fixedTeam, teamRepos, linkSearch]);

  return (
    <div className="space-y-4">
      <SectionHeader
        title={fixedTeam ? `团队代码资源 · ${detail?.repos?.length ?? 0}` : `代码资源资产 · ${visibleRepos.length}`}
        description={fixedTeam
          ? '只显示本团队关联的仓库。这里管理 Agent 的 read/write 权限；仓库接入、同步和 Webhook 在资产中心统一管理。'
          : '资产中心统一接入 GitCode / GitHub / Gitee 仓库，镜像到本地 Gitea；团队只按需关联并配置权限，读取走本地镜像，写操作只通过上游 PR。'}
        onRefresh={() => void refresh()}
        isRefreshing={loading}
        meta={(
          <Input
            aria-label="搜索代码资源"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={fixedTeam ? '搜索本团队代码资源' : '搜索仓库 / 来源 / 团队'}
            className="h-9 w-52"
          />
        )}
        actions={fixedTeam
          ? <Button size="sm" variant="outline" onClick={() => (showLink ? setShowLink(false) : void loadLinkCandidates())}>{showLink ? '收起关联' : '关联代码资源'}</Button>
          : <Button size="sm" variant="outline" onClick={() => setShowAdd((value) => !value)}>{showAdd ? '收起添加' : '添加代码资源'}</Button>}
      />

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {notice && <p role="status" className="text-sm text-emerald-600 dark:text-emerald-400">{notice}</p>}

      {!fixedTeam && showAdd && (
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
            <p className="col-span-full text-xs text-muted-foreground">代码资源为全局资产；接入后可在团队设置中搜索并关联。私有仓库的上游凭据需预先在 broker 的 Kubernetes Secret 中配置；本页面不接收 Token。</p>
          </CardContent>
        </Card>
      )}

      {fixedTeam && showLink && (
        <Card>
          <CardContent className="space-y-3 p-4">
            <div>
              <h2 className="text-sm font-semibold">从资产中心关联代码资源</h2>
              <p className="mt-1 text-xs text-muted-foreground">只显示尚未关联的仓库。默认不展开全部；输入仓库名、来源或团队搜索。</p>
            </div>
            <Input
              aria-label="搜索可关联代码资源"
              value={linkSearch}
              onChange={(event) => setLinkSearch(event.target.value)}
              placeholder="输入仓库名 / 上游 owner/repo / 来源"
              className="h-9"
            />
            {!linkSearch.trim() && <p className="text-xs text-muted-foreground">输入关键词后显示匹配的资产中心代码资源。</p>}
            {linkSearch.trim() && linkCandidates.length === 0 && <p className="text-sm text-muted-foreground">没有匹配且尚未关联的代码资源。</p>}
            {linkSearch.trim() && linkCandidates.length > 0 && (
              <div className="max-h-72 space-y-2 overflow-y-auto">
                {linkCandidates.map((repo) => (
                  <div key={repo.alias} className="flex flex-wrap items-center gap-3 rounded-lg border p-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
                        {repo.alias}
                        <Badge variant="outline">{repo.provider}</Badge>
                      </div>
                      <p className="mt-1 break-all text-xs text-muted-foreground">{repo.source} · {repo.local}</p>
                    </div>
                    <Button size="sm" variant="outline" onClick={() => void linkRepo(repo.alias)} disabled={busy === `link-${repo.alias}`}>
                      {busy === `link-${repo.alias}` ? '关联中…' : '关联'}
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {loading && visibleRepos.length === 0 && <p className="text-sm text-muted-foreground">加载代码资源中…</p>}

      {!loading && visibleRepos.length === 0 && (
        <Card>
          <CardContent className="p-6 text-sm text-muted-foreground">
            {fixedTeam
              ? (search.trim() ? '没有匹配的本团队代码资源。可清空搜索，或点击“关联代码资源”从资产中心添加。' : '本团队还没有关联代码资源。点击“关联代码资源”，搜索资产中心已有仓库并关联。')
              : (search.trim() ? '没有匹配的代码资源。' : '资产中心还没有代码资源。点击“添加代码资源”接入第一个仓库。')}
          </CardContent>
        </Card>
      )}

      {visibleRepos.length > 0 && (
        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">仓库</th>
                    <th className="px-4 py-3">上游</th>
                    <th className="px-4 py-3">本地镜像</th>
                    {!fixedTeam && <th className="px-4 py-3">关联团队</th>}
                    <th className="px-4 py-3">Webhook / 最近同步</th>
                    <th className="px-4 py-3">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRepos.map((repo) => (
                    <tr key={repo.alias} className="border-b last:border-0 align-top">
                      <td className="px-4 py-3 font-medium">{repo.alias}<div className="mt-1 text-xs text-muted-foreground">{repo.default_branch || '—'}</div></td>
                      <td className="px-4 py-3"><Badge variant="outline">{repo.provider}</Badge><div className="mt-1 break-all text-xs text-muted-foreground">{repo.source}</div></td>
                      <td className="px-4 py-3"><div className="break-all">{repo.local}</div><Badge variant="outline" className="mt-1 text-xs">{repo.mirror_status || '未知'}</Badge></td>
                      {!fixedTeam && (
                        <td className="px-4 py-3">
                          {(repo.teams || []).length === 0 ? <span className="text-xs text-muted-foreground">未关联</span> : (
                            <div className="flex flex-wrap gap-1">
                              {(repo.teams || []).map((name) => <Badge key={name} variant="outline">{name}</Badge>)}
                            </div>
                          )}
                        </td>
                      )}
                      <td className="px-4 py-3 text-xs text-muted-foreground">
                        <Badge variant="outline" className={statusTone(repo.hook_status)}>{repo.hook_status || '未配置'}</Badge>
                        <div className="mt-1">{shortTime(repo.last_sync)}</div>
                        <div>{repo.last_sync_trigger || '—'}</div>
                      </td>
                      <td className="px-4 py-3">
                        {fixedTeam ? (
                          <Button size="sm" variant="ghost" onClick={() => void unlinkRepo(repo.alias)} disabled={busy === `unlink-${repo.alias}`}>
                            {busy === `unlink-${repo.alias}` ? '解除中…' : '解除关联'}
                          </Button>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            <Button size="sm" variant="outline" onClick={() => void action(`sync-${repo.alias}`, async () => {
                              await api(`/repos/${encodeURIComponent(repo.alias)}/sync`, { method: 'POST' });
                              return `已触发 ${repo.alias} 同步；完成后刷新可查看镜像状态。`;
                            })} disabled={busy === `sync-${repo.alias}`}>{busy === `sync-${repo.alias}` ? '同步中…' : '立即同步'}</Button>
                            <Button size="sm" variant="ghost" onClick={() => void action(`hook-${repo.alias}`, async () => {
                              const result = await api<{ hook_status?: string; hook_note?: string }>(`/repos/${encodeURIComponent(repo.alias)}/hook`, { method: 'POST' });
                              return `Webhook：${result.hook_status || '未知'}${result.hook_note ? `（${result.hook_note}）` : ''}`;
                            })} disabled={busy === `hook-${repo.alias}`}>{busy === `hook-${repo.alias}` ? '检查中…' : '配置 Webhook'}</Button>
                            <Button size="sm" variant="ghost" onClick={() => {
                              if (!window.confirm(`从资产中心删除 ${repo.alias}？会同时移除所有团队关联和 Agent 授权，但不会删除上游仓库或本地 Gitea 镜像。`)) return;
                              void action(`delete-${repo.alias}`, async () => {
                                await api(`/repos/${encodeURIComponent(repo.alias)}`, { method: 'DELETE' });
                                return `已从资产中心删除 ${repo.alias}。`;
                              });
                            }} disabled={busy === `delete-${repo.alias}`}>{busy === `delete-${repo.alias}` ? '删除中…' : '删除'}</Button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {fixedTeam && detail && detail.repos.length > 0 && (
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
