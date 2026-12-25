'use client';

import { useCallback, useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

type Grant = { agent: string; repo: string; permission: 'none' | 'read' | 'write' };
type Repo = { alias: string; provider: string; source: string; local: string; mirror_status?: string };
type TeamDetail = { team: string; repos: Repo[]; grants: Grant[] };

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/agentteams/code-resources${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    cache: 'no-store',
  });
  const text = await response.text();
  let data: unknown = text;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    // Keep text for the error message.
  }
  if (!response.ok) {
    throw new Error(data && typeof data === 'object' && 'error' in data
      ? String((data as { error: unknown }).error)
      : String(data || `请求失败 (${response.status})`));
  }
  return data as T;
}

export function WorkerCodeResourcesPanel({ workerName, team }: { workerName: string; team?: string }) {
  const [detail, setDetail] = useState<TeamDetail | null>(null);
  const [permissions, setPermissions] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    if (!team) {
      setDetail(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const data = await api<TeamDetail>(`/teams/${encodeURIComponent(team)}`);
      setDetail(data);
      const next: Record<string, string> = {};
      for (const repo of data.repos || []) {
        const grant = (data.grants || []).find((item) => item.agent === workerName && item.repo === repo.alias);
        next[repo.alias] = grant?.permission || 'none';
      }
      setPermissions(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载代码资源失败');
    } finally {
      setLoading(false);
    }
  }, [team, workerName]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save() {
    if (!team || !detail) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const others = (detail.grants || [])
        .filter((grant) => grant.agent !== workerName && grant.permission !== 'none')
        .map(({ agent, repo, permission }) => ({ agent, repo, permission }));
      const mine = (detail.repos || []).flatMap((repo) => {
        const permission = permissions[repo.alias] || 'none';
        return permission === 'none' ? [] : [{ agent: workerName, repo: repo.alias, permission }];
      });
      await api(`/teams/${encodeURIComponent(team)}/grants`, {
        method: 'POST',
        body: JSON.stringify({ grants: [...others, ...mine] }),
      });
      setNotice('代码权限已保存，并已同步 MCP 绑定。');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }

  if (!team) {
    return <p className="text-sm text-muted-foreground">该 Agent 尚未归属团队，无法配置代码资源。</p>;
  }
  if (loading) {
    return <p className="text-sm text-muted-foreground">加载代码资源中…</p>;
  }
  if (!detail) {
    return <p role="alert" className="text-sm text-destructive">{error || '加载代码资源失败'}</p>;
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">仅显示当前 Agent（{workerName}）的权限；保存时会保留其他 Agent 的授权。读取走本地镜像，write 只能通过上游 PR 提交。</p>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {notice && <p role="status" className="text-sm text-emerald-600 dark:text-emerald-400">{notice}</p>}
      {detail.repos.length === 0 ? (
        <p className="text-sm text-muted-foreground">团队还没有关联代码仓库，请先在团队设置的「代码资源」中从资产中心关联。</p>
      ) : (
        <div className="space-y-2">
          {detail.repos.map((repo) => (
            <div key={repo.alias} className="flex flex-wrap items-center gap-3 rounded-lg border p-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
                  {repo.alias}
                  <Badge variant="outline">{repo.provider}</Badge>
                </div>
                <p className="mt-1 break-all text-xs text-muted-foreground">{repo.local} · {repo.mirror_status || '未知'}</p>
              </div>
              <select
                aria-label={`${workerName} 对 ${repo.alias} 的权限`}
                value={permissions[repo.alias] || 'none'}
                onChange={(event) => setPermissions({ ...permissions, [repo.alias]: event.target.value })}
                className="h-9 rounded-md border bg-background px-2 text-sm"
              >
                <option value="none">无权限</option>
                <option value="read">read（读取本地镜像）</option>
                <option value="write">write（可提交上游 PR）</option>
              </select>
            </div>
          ))}
          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-xs text-muted-foreground">保存后会为已选权限的 Agent 生成或复用 broker 令牌。</span>
            <Button size="sm" onClick={() => void save()} disabled={saving}>{saving ? '保存中…' : '保存代码权限'}</Button>
          </div>
        </div>
      )}
    </div>
  );
}
