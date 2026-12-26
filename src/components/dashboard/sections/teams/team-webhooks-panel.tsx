'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Eye,
  KeyRound,
  Link2,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { CopyButton } from '@/components/dashboard/copy-button';
import { formatErrorMessage } from '@/lib/api-error';
import { toast } from 'sonner';

/**
 * A webhook is how an external system (Alertmanager, GitCode, Jenkins, …)
 * opens a real AgentTeams task for this team's Leader. The prompt is task
 * context for the Leader; it is not a system prompt and cannot change role,
 * tool, or approval policy.
 */
interface TeamWebhook {
  id: string;
  name: string;
  prompt?: string;
  enabled: boolean;
  path: string;
  tokenHint?: string;
  createdBy?: string;
  createdAt?: string;
  updatedAt?: string;
  lastDelivery?: WebhookDelivery;
}

interface WebhookDelivery {
  status: string;
  at: string;
  deliveryId?: string;
  event?: string;
  taskId?: string;
  title?: string;
  incidentKey?: string;
  message?: string;
}

interface WebhookSecret {
  name: string;
  url: string;
  token: string;
}

interface WebhookPreview {
  title: string;
  spec: string;
  eventType?: string;
}

interface ApiResult {
  ok: boolean;
  status: number;
  data: Record<string, unknown>;
}

type ConfirmAction = { kind: 'rotate' | 'delete'; webhook: TeamWebhook };

const PROMPT_LIMIT = 8000;
const DEFAULT_PROMPT_HINT =
  '未自定义模板，使用内置默认指令（注入事件类型、标题与原始事件 payload）。';

const PROMPT_VARIABLES = [
  '{{webhook_name}}',
  '{{webhook_id}}',
  '{{team_name}}',
  '{{event_type}}',
  '{{delivery_id}}',
  '{{title}}',
];

async function apiJson(url: string, init?: RequestInit): Promise<ApiResult> {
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

function apiError(res: ApiResult): string {
  return typeof res.data.error === 'string' && res.data.error ? res.data.error : `HTTP ${res.status}`;
}

function formatTime(value?: string): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN', { hour12: false });
}

const deliveryTone: Record<string, string> = {
  accepted: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  duplicate: 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300',
  ignored: 'border-border bg-muted text-muted-foreground',
  error: 'border-destructive/30 bg-destructive/10 text-destructive',
};

function deliveryLabel(status: string): string {
  const labels: Record<string, string> = {
    accepted: '已受理',
    duplicate: '重复',
    ignored: '已忽略',
    error: '失败',
  };
  return labels[status] || status;
}

export function TeamWebhooksPanel({
  teamName,
  canManage,
}: {
  teamName: string;
  canManage: boolean;
}) {
  const [webhooks, setWebhooks] = useState<TeamWebhook[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [formMode, setFormMode] = useState<'create' | 'edit'>('create');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [prompt, setPrompt] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState<WebhookPreview | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [secret, setSecret] = useState<WebhookSecret | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const listUrl = `/api/agentteams/teams/${encodeURIComponent(teamName)}/webhooks`;
  const itemUrl = (webhookId: string) => `${listUrl}/${encodeURIComponent(webhookId)}`;

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await apiJson(listUrl);
      if (!res.ok) throw new Error(apiError(res));
      const items = Array.isArray(res.data.webhooks) ? (res.data.webhooks as TeamWebhook[]) : [];
      setWebhooks(items);
      setError(null);
    } catch (err) {
      setError(formatErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [listUrl]);

  useEffect(() => {
    void load();
  }, [load]);

  const openCreate = () => {
    setFormMode('create');
    setEditingId(null);
    setName('');
    setPrompt('');
    setEnabled(true);
    setPreview(null);
    setFormOpen(true);
  };

  const openEdit = (webhook: TeamWebhook) => {
    setFormMode('edit');
    setEditingId(webhook.id);
    setName(webhook.name);
    setPrompt(webhook.prompt || '');
    setEnabled(webhook.enabled);
    setPreview(null);
    setFormOpen(true);
  };

  const previewPrompt = async () => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      toast.error('请输入 Webhook 名称');
      return;
    }
    if (Array.from(prompt).length > PROMPT_LIMIT) {
      toast.error(`处理指令不能超过 ${PROMPT_LIMIT} 个字符`);
      return;
    }
    setPreviewBusy(true);
    try {
      const res = await apiJson(`${listUrl}/preview`, {
        method: 'POST',
        body: JSON.stringify({ name: trimmedName, prompt: prompt.trim() }),
      });
      if (!res.ok) throw new Error(apiError(res));
      const data = res.data as unknown as { title?: string; spec?: string; eventType?: string };
      if (!data.spec) throw new Error('预览响应为空');
      setPreview({
        title: data.title || 'Webhook event',
        spec: data.spec,
        eventType: data.eventType,
      });
    } catch (err) {
      toast.error(formatErrorMessage(err));
    } finally {
      setPreviewBusy(false);
    }
  };

  const submitForm = async () => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      toast.error('请输入 Webhook 名称');
      return;
    }
    if (Array.from(prompt).length > PROMPT_LIMIT) {
      toast.error(`处理指令不能超过 ${PROMPT_LIMIT} 个字符`);
      return;
    }
    setSaving(true);
    try {
      const payload = { name: trimmedName, prompt: prompt.trim(), enabled };
      const res = formMode === 'create'
        ? await apiJson(listUrl, { method: 'POST', body: JSON.stringify(payload) })
        : await apiJson(itemUrl(editingId as string), { method: 'PATCH', body: JSON.stringify(payload) });
      if (!res.ok) throw new Error(apiError(res));

      if (formMode === 'create') {
        const created = res.data as unknown as { webhook?: TeamWebhook; url?: string; token?: string };
        if (created.url && created.token) {
          setSecret({ name: created.webhook?.name || trimmedName, url: created.url, token: created.token });
        } else {
          toast.success(`已创建 Webhook「${trimmedName}」`);
        }
      } else {
        toast.success(`已更新 Webhook「${trimmedName}」`);
      }
      setFormOpen(false);
      await load(true);
    } catch (err) {
      toast.error(formatErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const toggleWebhook = async (webhook: TeamWebhook, next: boolean) => {
    setTogglingId(webhook.id);
    try {
      const res = await apiJson(itemUrl(webhook.id), {
        method: 'PATCH',
        body: JSON.stringify({ enabled: next }),
      });
      if (!res.ok) throw new Error(apiError(res));
      await load(true);
      toast.success(next ? `已启用「${webhook.name}」` : `已停用「${webhook.name}」`);
    } catch (err) {
      toast.error(formatErrorMessage(err));
    } finally {
      setTogglingId(null);
    }
  };

  const confirmPending = async () => {
    if (!confirmAction) return;
    setConfirmBusy(true);
    try {
      if (confirmAction.kind === 'rotate') {
        const res = await apiJson(`${itemUrl(confirmAction.webhook.id)}/rotate`, {
          method: 'POST',
          body: '{}',
        });
        if (!res.ok) throw new Error(apiError(res));
        const rotated = res.data as unknown as { webhook?: TeamWebhook; url?: string; token?: string };
        if (rotated.url && rotated.token) {
          setSecret({
            name: rotated.webhook?.name || confirmAction.webhook.name,
            url: rotated.url,
            token: rotated.token,
          });
        }
        toast.success(`已轮换「${confirmAction.webhook.name}」的 Token，旧地址已失效`);
      } else {
        const res = await apiJson(itemUrl(confirmAction.webhook.id), { method: 'DELETE' });
        if (!res.ok) throw new Error(apiError(res));
        toast.success(`已删除 Webhook「${confirmAction.webhook.name}」`);
      }
      setConfirmAction(null);
      await load(true);
    } catch (err) {
      toast.error(formatErrorMessage(err));
    } finally {
      setConfirmBusy(false);
    }
  };

  return (
    <div className="space-y-4 rounded-xl border p-4" data-testid="team-webhooks-panel">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <Link2 className="size-4 text-muted-foreground" aria-hidden="true" />
            <h3 className="text-sm font-medium">Webhook 触发</h3>
            <Badge variant="outline" className="text-xs">{webhooks.length}</Badge>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            外部系统调用 Webhook 后，AgentTeams 会为该团队创建正式任务并交给 Team Leader。每个 Webhook 有独立入口、Token 和「Leader 处理指令」。
          </p>
        </div>
        {canManage && (
          <div className="flex shrink-0 items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={loading}
              onClick={() => void load()}
              aria-label="刷新 Webhook 列表"
            >
              <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              刷新
            </Button>
            <Button size="sm" onClick={openCreate} data-testid="webhook-create-button">
              <Plus className="size-3.5" aria-hidden="true" />
              新建 Webhook
            </Button>
          </div>
        )}
      </div>

      <div className="rounded-md border border-border/70 bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
        处理指令只作为 Leader 的任务上下文，不会改变 Agent 的系统提示词、工具权限或审批规则。外部 payload 会被标记为未受信数据。
      </div>

      {error && (
        <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {error}
          {canManage && (
            <button
              type="button"
              className="ml-2 underline underline-offset-2"
              onClick={() => void load()}
            >
              重试
            </button>
          )}
        </div>
      )}

      {loading && webhooks.length === 0 ? (
        <div className="flex items-center gap-2 rounded-lg border px-3 py-6 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
          加载 Webhook…
        </div>
      ) : webhooks.length === 0 ? (
        <div className="rounded-lg border border-dashed px-4 py-8 text-center">
          <p className="text-sm">还没有 Webhook</p>
          <p className="mt-1 text-xs text-muted-foreground">
            新建一个入口，把告警或代码事件交给 Team Leader 处理。
          </p>
          {canManage && (
            <Button size="sm" className="mt-3" onClick={openCreate}>
              <Plus className="size-3.5" aria-hidden="true" />
              新建 Webhook
            </Button>
          )}
        </div>
      ) : (
        <ul className="space-y-3">
          {webhooks.map((webhook) => {
            const busy = togglingId === webhook.id;
            const delivery = webhook.lastDelivery;
            return (
              <li key={webhook.id} className="min-w-0 rounded-lg border p-3" data-testid={`webhook-row-${webhook.id}`}>
                <div className="flex flex-wrap items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 break-all text-sm font-medium">{webhook.name}</span>
                      <Badge variant="outline" className="font-mono text-[11px]">{webhook.id}</Badge>
                      <Badge
                        variant="outline"
                        className={webhook.enabled
                          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                          : 'text-muted-foreground'}
                      >
                        {webhook.enabled ? '启用' : '停用'}
                      </Badge>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <span className="inline-flex min-w-0 items-center gap-1">
                        <Link2 className="size-3 shrink-0" aria-hidden="true" />
                        <code className="break-all">{webhook.path}</code>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <KeyRound className="size-3 shrink-0" aria-hidden="true" />
                        Token {webhook.tokenHint ? `••••••${webhook.tokenHint}` : '未配置'}
                      </span>
                    </div>
                  </div>
                  {canManage && (
                    <div className="flex shrink-0 flex-wrap items-center gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => openEdit(webhook)}
                        aria-label={`编辑 ${webhook.name}`}
                      >
                        <Pencil className="size-3.5" aria-hidden="true" />
                        编辑
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => setConfirmAction({ kind: 'rotate', webhook })}
                        aria-label={`轮换 ${webhook.name} 的 Token`}
                      >
                        <KeyRound className="size-3.5" aria-hidden="true" />
                        轮换 Token
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-destructive hover:text-destructive"
                        disabled={busy}
                        onClick={() => setConfirmAction({ kind: 'delete', webhook })}
                        aria-label={`删除 ${webhook.name}`}
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                        删除
                      </Button>
                      <Switch
                        checked={webhook.enabled}
                        disabled={busy}
                        onCheckedChange={(next) => void toggleWebhook(webhook, next)}
                        aria-label={webhook.enabled ? `停用 ${webhook.name}` : `启用 ${webhook.name}`}
                      />
                    </div>
                  )}
                </div>

                <div className="mt-3 rounded-md bg-muted/30 px-3 py-2">
                  <div className="text-[11px] font-medium text-muted-foreground">Leader 处理指令</div>
                  {webhook.prompt ? (
                    <p className="mt-1 line-clamp-4 whitespace-pre-wrap break-words text-xs">{webhook.prompt}</p>
                  ) : (
                    <p className="mt-1 text-xs text-muted-foreground">{DEFAULT_PROMPT_HINT}</p>
                  )}
                </div>

                {delivery ? (
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                    <span className="text-muted-foreground">最近投递</span>
                    <Badge variant="outline" className={deliveryTone[delivery.status] || ''}>
                      {deliveryLabel(delivery.status)}
                    </Badge>
                    <span className="text-muted-foreground">{formatTime(delivery.at)}</span>
                    {delivery.event && <span className="text-muted-foreground">事件 {delivery.event}</span>}
                    {delivery.taskId && (
                      <span className="inline-flex min-w-0 items-center gap-1">
                        任务 <code className="break-all font-mono text-[11px]">{delivery.taskId}</code>
                        <CopyButton text={delivery.taskId} label="复制任务 ID" />
                      </span>
                    )}
                    {delivery.message && (
                      <span className="w-full break-words text-muted-foreground">{delivery.message}</span>
                    )}
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-muted-foreground">尚无投递记录。</p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <Dialog open={formOpen} onOpenChange={(open) => { if (!saving) setFormOpen(open); }}>
        <DialogContent className="max-h-[88vh] max-w-xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{formMode === 'create' ? '新建 Webhook' : '编辑 Webhook'}</DialogTitle>
            <DialogDescription>
              一个 Webhook 对应一个独立入口。Leader 收到任务后仍按团队既有的分工、审批和验收流程执行。
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-1">
            <div className="space-y-1.5">
              <Label htmlFor="team-webhook-name">名称</Label>
              <Input
                id="team-webhook-name"
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setPreview(null);
                }}
                placeholder="例如：Kubernetes 告警"
                autoFocus
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <Label htmlFor="team-webhook-prompt">Leader 处理指令（模板）</Label>
                <span className="text-[11px] text-muted-foreground">
                  {Array.from(prompt).length}/{PROMPT_LIMIT}
                </span>
              </div>
              <Textarea
                id="team-webhook-prompt"
                rows={8}
                value={prompt}
                onChange={(event) => {
                  setPrompt(event.target.value);
                  setPreview(null);
                }}
                placeholder="例如：先确认告警影响范围与最近变更，再给出处置计划；涉及数据删除或变更生产配置时必须先请求人工确认。"
              />
              <div className="space-y-1 text-[11px] text-muted-foreground">
                <p>
                  留空则使用内置默认指令。可用变量：
                  {PROMPT_VARIABLES.map((variable) => (
                    <code key={variable} className="ml-1 rounded bg-muted px-1 py-0.5 font-mono">{variable}</code>
                  ))}
                </p>
                <p>
                  原始 payload 只在任务说明末尾的「未受信事件」区块内提供；不要在提示词里写 {'{{payload}}'}。
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-md border px-3 py-2">
              <div>
                <Label htmlFor="team-webhook-enabled" className="text-sm">启用</Label>
                <p className="mt-0.5 text-xs text-muted-foreground">停用后入口会拒绝请求，不会创建任务。</p>
              </div>
              <Switch
                id="team-webhook-enabled"
                checked={enabled}
                onCheckedChange={setEnabled}
              />
            </div>

            {preview && (
              <div className="space-y-2 rounded-md border p-3" data-testid="webhook-preview-result">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-medium">预览结果</p>
                    <p className="text-[11px] text-muted-foreground">
                      {preview.title}
                      {preview.eventType ? ` · ${preview.eventType}` : ''}
                      ，仅渲染任务说明，不创建任务，也不调用 Leader
                    </p>
                  </div>
                  <CopyButton text={preview.spec} label="复制任务说明" />
                </div>
                <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted/40 p-3 font-mono text-[11px] leading-relaxed">
                  {preview.spec}
                </pre>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              disabled={saving || previewBusy || !name.trim() || Array.from(prompt).length > PROMPT_LIMIT}
              onClick={() => void previewPrompt()}
              data-testid="webhook-preview-button"
            >
              {previewBusy
                ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                : <Eye className="size-3.5" aria-hidden="true" />}
              预览任务说明
            </Button>
            <Button variant="outline" disabled={saving} onClick={() => setFormOpen(false)}>
              取消
            </Button>
            <Button
              disabled={saving || !name.trim() || Array.from(prompt).length > PROMPT_LIMIT}
              onClick={() => void submitForm()}
              data-testid="webhook-submit-button"
            >
              {saving && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
              {formMode === 'create' ? '创建' : '保存'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={secret !== null}
        onOpenChange={(open) => { if (!open) setSecret(null); }}
      >
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>保存 Webhook 地址</DialogTitle>
            <DialogDescription>
              「{secret?.name}」的完整地址和 Token 只显示这一次，关闭后无法再次查看。
            </DialogDescription>
          </DialogHeader>
          {secret && (
            <div className="space-y-4">
              <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                <ShieldAlert className="mr-1 inline size-3.5" aria-hidden="true" />
                请立即复制并保存到调用方（例如 Alertmanager 或 CI）。如丢失，只能轮换 Token。
              </div>
              <div className="space-y-1.5">
                <Label>Webhook URL</Label>
                <div className="flex items-start gap-2">
                  <code className="min-w-0 flex-1 break-all rounded-md bg-muted px-2 py-1.5 font-mono text-xs">
                    {secret.url}
                  </code>
                  <CopyButton text={secret.url} label="复制 Webhook URL" />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Token</Label>
                <div className="flex items-start gap-2">
                  <code className="min-w-0 flex-1 break-all rounded-md bg-muted px-2 py-1.5 font-mono text-xs">
                    {secret.token}
                  </code>
                  <CopyButton text={secret.token} label="复制 Token" />
                </div>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button onClick={() => setSecret(null)}>我已保存，关闭</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={confirmAction !== null}
        onOpenChange={(open) => { if (!open && !confirmBusy) setConfirmAction(null); }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {confirmAction?.kind === 'rotate' ? '轮换 Token' : '删除 Webhook'}
            </DialogTitle>
            <DialogDescription>
              {confirmAction?.kind === 'rotate'
                ? `轮换后「${confirmAction.webhook.name}」的旧地址会立即失效，调用方需要使用新地址。`
                : `删除后「${confirmAction?.webhook.name}」的入口会立即失效，历史投递记录和已创建的任务保留。`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={confirmBusy}
              onClick={() => setConfirmAction(null)}
            >
              取消
            </Button>
            <Button
              variant={confirmAction?.kind === 'delete' ? 'destructive' : 'default'}
              disabled={confirmBusy}
              onClick={() => void confirmPending()}
            >
              {confirmBusy && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
              {confirmAction?.kind === 'rotate' ? '轮换并生成新地址' : '确认删除'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
