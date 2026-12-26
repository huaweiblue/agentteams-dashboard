'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { SectionHeader } from '@/components/dashboard/section-header';
import { toast } from 'sonner';

type ProxySpec = { type?: string; url?: string; host?: string; port?: number; user?: string };
type EnvStatus = { phase?: string; message?: string; exposed?: boolean; boundWorkers?: string[] };
interface EnvItem {
  name: string;
  teamName: string;
  displayName?: string;
  description?: string;
  host: string;
  port: number;
  user: string;
  auth: { type: string; hasSecret?: boolean };
  proxy: ProxySpec;
  tags?: string[];
  teamDefault?: boolean;
  status?: EnvStatus;
}

interface Draft {
  name: string;
  teamName: string;
  displayName: string;
  description: string;
  host: string;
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

function emptyDraft(): Draft {
  return {
    name: '',
    teamName: 'super-ops-admin',
    displayName: '',
    description: '',
    host: '',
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
    host: env.host || '',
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
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editing, setEditing] = useState(false);
  const [testing, setTesting] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const envRes = await apiJson('/api/agentteams/environments');
      if (!envRes.ok) throw new Error(String(envRes.data.error || `HTTP ${envRes.status}`));
      setEnvs(((envRes.data.environments as EnvItem[]) || []).slice().sort((a, b) => a.name.localeCompare(b.name)));
    } catch (error) {
      toast.error(`加载环境资源失败: ${String(error)}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const saveDraft = async () => {
    if (!draft) return;
    const host = draft.host.trim();
    if (!draft.name.trim() || !draft.teamName.trim() || !host || !draft.user.trim()) {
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
      host,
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
      toast.success(editing ? '环境已更新' : '环境已创建（可在「团队设置 → 环境资源」设为团队默认，或在「Agent → 环境资源」额外关联）');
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

  const setField = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((cur) => (cur ? { ...cur, [key]: value } : cur));
  };

  return (
    <div className="space-y-4">
      <SectionHeader
        title="环境资源"
        description="团队级 SSH 环境定义（Environment CR）：单个主机的 IP/端口/登录用户、凭据（私钥或密码）与网络代理（直连 / 杭州 443 隧道 / SSH 跳板），环境按 主机+端口+用户名 唯一。实际 SSH 执行由 ssh-broker MCP 提供；团队默认环境在「团队设置 → 环境资源」配置，Agent 额外关联在「Agent → 环境资源」配置。凭据只写不读。"
        isRefreshing={loading}
        onRefresh={() => void load()}
        actions={
          <Button
            size="sm"
            onClick={() => {
              setEditing(false);
              setDraft(emptyDraft());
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
                <Input value={draft.name} disabled={editing} onChange={(e) => setField('name', e.target.value)} placeholder="例如 199-211-4-2" />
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
                <span className="text-muted-foreground">主机（单个 IP/主机名；环境按 主机+端口+用户名 唯一，需 Agent/broker 网络可达）</span>
                <Input value={draft.host} onChange={(e) => setField('host', e.target.value)} placeholder="199.211.4.2" />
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
                          <div className="break-all">{env.host || '-'}</div>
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
    </div>
  );
}
