'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, BookOpen, Loader2, Plus, Upload, X } from 'lucide-react';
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
import {
  agentteamsApi,
  type TeamKnowledgeBase,
  type WorkerResponse,
} from '@/lib/agentteams-api';
import { formatErrorMessage } from '@/lib/api-error';

type AddMode = 'existing' | 'create';

interface WorkerKnowledgePanelProps {
  worker: WorkerResponse;
  workerName: string;
  workerTeam?: string;
  canEdit: boolean;
  onChanged?: () => void;
}

/**
 * WeKnora team knowledge binding for one Agent.
 *
 * The team knowledge base is automatic: the controller adds it to every Agent
 * in the team. External knowledge bases are additional team-tenant KBs that
 * are attached to this Agent only (Worker.spec.knowledgeBaseIds) and are
 * projected into the Agent's WeKnora MCP endpoint.
 */
export function WorkerKnowledgePanel({
  worker,
  workerName,
  workerTeam,
  canEdit,
  onChanged,
}: WorkerKnowledgePanelProps) {
  const team = workerTeam || worker.team || '';
  const knowledge = worker.knowledge;
  const attachedIds = useMemo(() => worker.knowledgeBaseIds ?? [], [worker.knowledgeBaseIds]);

  const [knowledgeBases, setKnowledgeBases] = useState<TeamKnowledgeBase[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [addMode, setAddMode] = useState<AddMode>('existing');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const fileInputs = useRef<Record<string, HTMLInputElement | null>>({});

  const load = useCallback(async () => {
    if (!team) {
      setKnowledgeBases([]);
      setLoadError('');
      return;
    }
    setLoading(true);
    setLoadError('');
    try {
      const result = await agentteamsApi.listTeamKnowledgeBases(team);
      setKnowledgeBases(result.knowledgeBases ?? []);
    } catch (err) {
      setKnowledgeBases([]);
      setLoadError(formatErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [team]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  const teamKbId = knowledge?.knowledgeBaseId;
  const teamKb = knowledgeBases.find((kb) => kb.id === teamKbId || kb.isTeamKnowledgeBase);
  const teamKbName = teamKb?.name || knowledge?.knowledgeBaseName || '';
  const available = knowledgeBases.filter(
    (kb) => !kb.isTeamKnowledgeBase && kb.id !== teamKbId && !attachedIds.includes(kb.id),
  );
  const externalRows = attachedIds.map((id) => {
    const kb = knowledgeBases.find((item) => item.id === id);
    return { id, kb };
  });

  const saveAttached = useCallback(
    async (ids: string[], closeDialog: boolean) => {
      if (!team) {
        setActionError('该 Agent 不属于团队，无法挂载团队知识库。');
        return false;
      }
      setBusy(true);
      setActionError('');
      setNotice('');
      try {
        await agentteamsApi.updateWorker(workerName, { knowledgeBaseIds: ids });
        onChanged?.();
        if (closeDialog) {
          setAddOpen(false);
          setSelectedIds([]);
          setAddMode('existing');
          setNewName('');
          setNewDescription('');
        }
        setNotice('已更新知识库挂载，控制器正在同步 MCP 配置。');
        return true;
      } catch (err) {
        setActionError(formatErrorMessage(err));
        return false;
      } finally {
        setBusy(false);
      }
    },
    [onChanged, team, workerName],
  );

  const handleAttachSelected = useCallback(async () => {
    if (selectedIds.length === 0 || busy) return;
    const next = [...attachedIds];
    for (const id of selectedIds) {
      if (!next.includes(id)) next.push(id);
    }
    await saveAttached(next, true);
  }, [attachedIds, busy, saveAttached, selectedIds]);

  const handleCreate = useCallback(async () => {
    const name = newName.trim();
    if (!team || !name || busy) return;
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      const created = await agentteamsApi.createTeamKnowledgeBase(team, {
        name,
        description: newDescription.trim() || undefined,
      });
      const next = [...attachedIds];
      if (!next.includes(created.id)) next.push(created.id);
      await agentteamsApi.updateWorker(workerName, { knowledgeBaseIds: next });
      setKnowledgeBases((prev) => (prev.some((kb) => kb.id === created.id) ? prev : [...prev, created]));
      onChanged?.();
      setAddOpen(false);
      setSelectedIds([]);
      setAddMode('existing');
      setNewName('');
      setNewDescription('');
      setNotice('已创建并挂载外部知识库，控制器正在同步 MCP 配置。');
    } catch (err) {
      setActionError(formatErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }, [attachedIds, busy, newDescription, newName, onChanged, team, workerName]);

  const handleUploadFile = useCallback(
    async (knowledgeBaseId: string, file: File) => {
      if (!team) return;
      setUploadingId(knowledgeBaseId);
      setActionError('');
      setNotice('');
      try {
        const result = await agentteamsApi.uploadTeamKnowledgeDocument(team, knowledgeBaseId, file);
        setNotice(
          `已上传 ${result.title || file.name}，解析状态：${result.parseStatus || '处理中'}`,
        );
      } catch (err) {
        setActionError(formatErrorMessage(err));
      } finally {
        setUploadingId(null);
      }
    },
    [team],
  );

  const renderUploadButton = (kbId: string) => {
    if (!canEdit) return null;
    const uploading = uploadingId === kbId;
    return (
      <>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="shrink-0"
          disabled={busy || uploadingId !== null}
          aria-label={`上传文档到 ${kbId}`}
          onClick={() => fileInputs.current[kbId]?.click()}
        >
          {uploading ? (
            <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Upload className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
          )}
          上传文档
        </Button>
        <input
          ref={(el) => {
            fileInputs.current[kbId] = el;
          }}
          type="file"
          className="hidden"
          aria-label={`选择要上传到 ${kbId} 的文档`}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void handleUploadFile(kbId, file);
          }}
        />
      </>
    );
  };

  return (
    <div className="space-y-3 pt-2">
      <p className="text-xs text-muted-foreground">
        团队知识库由控制器自动创建并挂载给全部成员；外部知识库只挂载给当前 Agent。
      </p>

      {!team && (
        <p className="rounded-md border border-dashed p-2.5 text-xs text-muted-foreground">
          该 Agent 不属于团队，没有可用的团队知识库。
        </p>
      )}

      {loadError && (
        <div className="flex items-start gap-2 rounded-md border border-amber-500/25 bg-amber-500/5 p-2.5 text-xs text-amber-700 dark:text-amber-400">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 break-words">
            知识库列表读取失败：{loadError}
          </span>
          <Button type="button" size="sm" variant="outline" onClick={() => void load()}>
            重试
          </Button>
        </div>
      )}

      {actionError && (
        <p role="alert" className="break-words text-xs text-destructive">
          {actionError}
        </p>
      )}
      {notice && (
        <p role="status" className="break-words text-xs text-muted-foreground">
          {notice}
        </p>
      )}

      <div className="space-y-2 rounded-md border p-3">
        <div className="flex items-start gap-2">
          <BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium">团队知识库</span>
              {knowledge?.ready ? (
                <Badge variant="secondary">已就绪</Badge>
              ) : knowledge ? (
                <Badge variant="outline">未就绪</Badge>
              ) : (
                <Badge variant="outline">等待控制器初始化</Badge>
              )}
              {knowledge?.ready && <Badge variant="outline">自动挂载</Badge>}
            </div>
            {teamKbName ? (
              <p className="mt-0.5 truncate text-xs text-muted-foreground" title={teamKbName}>
                {teamKbName}
              </p>
            ) : (
              <p className="mt-0.5 text-xs text-muted-foreground">尚未生成团队知识库。</p>
            )}
            {knowledge?.message && !knowledge.ready && (
              <p className="mt-1 break-words text-xs text-destructive">{knowledge.message}</p>
            )}
          </div>
          {knowledge?.ready && teamKbId && renderUploadButton(teamKbId)}
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-medium">外部知识库</h4>
            <p className="text-xs text-muted-foreground">仅当前 Agent 可搜索，挂载后自动写入其 WeKnora MCP endpoint。</p>
          </div>
          {canEdit && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!team || busy || loading}
              onClick={() => {
                setAddMode('existing');
                setSelectedIds([]);
                setActionError('');
                setAddOpen(true);
              }}
            >
              <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
              添加外部知识库
            </Button>
          )}
        </div>

        {loading ? (
          <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            正在读取团队知识库…
          </div>
        ) : externalRows.length === 0 ? (
          <p className="rounded-md border border-dashed p-2.5 text-xs text-muted-foreground">
            尚未挂载外部知识库。{canEdit ? '点击“添加外部知识库”选择或新建。' : ''}
          </p>
        ) : (
          <ul aria-label="已挂载的外部知识库" className="divide-y rounded-md border">
            {externalRows.map(({ id, kb }) => (
              <li key={id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium" title={kb?.name || id}>
                    {kb?.name || id}
                  </div>
                  {kb?.description && (
                    <div className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{kb.description}</div>
                  )}
                  {!kb && (
                    <div className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground" title={id}>
                      {id}
                    </div>
                  )}
                </div>
                {renderUploadButton(id)}
                {canEdit && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={busy || uploadingId !== null}
                    aria-label={`移除外部知识库 ${kb?.name || id}`}
                    onClick={() => {
                      void saveAttached(
                        attachedIds.filter((item) => item !== id),
                        false,
                      );
                    }}
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <Dialog
        open={addOpen}
        onOpenChange={(next) => {
          if (busy) return;
          setAddOpen(next);
          if (!next) {
            setSelectedIds([]);
            setActionError('');
            setNewName('');
            setNewDescription('');
            setAddMode('existing');
          }
        }}
      >
        <DialogContent className="max-h-[90vh] max-w-[95vw] overflow-y-auto sm:max-w-[640px]">
          <DialogHeader>
            <DialogTitle>添加外部知识库</DialogTitle>
            <DialogDescription>
              外部知识库来自团队 WeKnora 租户，只挂载到 {workerName}。其他 Agent 不会自动获得。
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant={addMode === 'existing' ? 'default' : 'outline'}
              disabled={busy}
              onClick={() => setAddMode('existing')}
            >
              已有知识库
            </Button>
            <Button
              type="button"
              size="sm"
              variant={addMode === 'create' ? 'default' : 'outline'}
              disabled={busy}
              onClick={() => setAddMode('create')}
            >
              新建知识库
            </Button>
          </div>

          {addMode === 'existing' ? (
            <>
              {loading ? (
                <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  正在读取…
                </div>
              ) : loadError ? (
                <p className="break-words text-xs text-destructive">{loadError}</p>
              ) : available.length === 0 ? (
                <p className="rounded-md border border-dashed p-3 text-xs text-muted-foreground">
                  没有更多可挂载的知识库。可以新建一个。
                </p>
              ) : (
                <ul className="max-h-[40vh] space-y-1 overflow-y-auto rounded-md border p-1">
                  {available.map((kb) => {
                    const checked = selectedIds.includes(kb.id);
                    return (
                      <li key={kb.id}>
                        <label className="flex cursor-pointer items-start gap-2 rounded px-2 py-2 hover:bg-muted/50">
                          <input
                            type="checkbox"
                            className="mt-0.5 h-4 w-4"
                            checked={checked}
                            disabled={busy}
                            onChange={() =>
                              setSelectedIds((prev) =>
                                prev.includes(kb.id)
                                  ? prev.filter((item) => item !== kb.id)
                                  : [...prev, kb.id],
                              )
                            }
                          />
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-medium" title={kb.name}>
                              {kb.name}
                            </span>
                            {kb.description && (
                              <span className="mt-0.5 block line-clamp-2 text-xs text-muted-foreground">
                                {kb.description}
                              </span>
                            )}
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              )}
              {actionError && <p className="break-words text-xs text-destructive">{actionError}</p>}
              <DialogFooter>
                <Button type="button" variant="outline" disabled={busy} onClick={() => setAddOpen(false)}>
                  取消
                </Button>
                <Button
                  type="button"
                  disabled={busy || selectedIds.length === 0}
                  onClick={() => void handleAttachSelected()}
                >
                  {busy ? '保存中…' : `挂载所选（${selectedIds.length}）`}
                </Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <div className="space-y-3">
                <label className="block space-y-1 text-xs">
                  <span className="font-medium">名称</span>
                  <input
                    type="text"
                    className="h-9 w-full rounded-md border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    value={newName}
                    maxLength={200}
                    disabled={busy}
                    placeholder="例如：生产故障案例库"
                    onChange={(event) => setNewName(event.target.value)}
                  />
                </label>
                <label className="block space-y-1 text-xs">
                  <span className="font-medium">说明（可选）</span>
                  <textarea
                    className="min-h-20 w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    value={newDescription}
                    maxLength={2000}
                    disabled={busy}
                    placeholder="这个知识库收录什么内容"
                    onChange={(event) => setNewDescription(event.target.value)}
                  />
                </label>
                <p className="text-xs text-muted-foreground">
                  新建后会立即挂载到当前 Agent。文档可在挂载后上传。
                </p>
              </div>
              {actionError && <p className="break-words text-xs text-destructive">{actionError}</p>}
              <DialogFooter>
                <Button type="button" variant="outline" disabled={busy} onClick={() => setAddOpen(false)}>
                  取消
                </Button>
                <Button type="button" disabled={busy || !newName.trim()} onClick={() => void handleCreate()}>
                  {busy ? '创建中…' : '新建并挂载'}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
