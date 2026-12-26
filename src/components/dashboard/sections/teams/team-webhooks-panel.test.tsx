import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { TeamWebhooksPanel } from './team-webhooks-panel';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const existingWebhook = {
  id: 'wh-1',
  name: '告警处理',
  prompt: '检查最近变更并给出处置计划。',
  enabled: true,
  path: '/api/v1/webhooks/teams/alpha/wh-1',
  tokenHint: 'abc123',
};

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

beforeEach(() => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(jsonResponse({ webhooks: [existingWebhook] }))
    .mockResolvedValueOnce(jsonResponse({
      webhook: { ...existingWebhook, id: 'wh-2', name: '夜间告警', prompt: '先确认影响范围' },
      token: 'wh_secret',
      url: 'https://agentteams.example/api/v1/webhooks/teams/alpha/wh-2/wh_secret',
    }, 201))
    .mockResolvedValueOnce(jsonResponse({ webhooks: [existingWebhook] }));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('lists webhooks and shows the one-time URL with the prompt sent to the leader', async () => {
  render(<TeamWebhooksPanel teamName="alpha" canManage />);

  expect(await screen.findByText('告警处理')).toBeInTheDocument();
  expect(screen.getByText('检查最近变更并给出处置计划。')).toBeInTheDocument();
  expect(screen.getByText(/••••••abc123/)).toBeInTheDocument();

  fireEvent.click(screen.getByTestId('webhook-create-button'));
  fireEvent.change(screen.getByLabelText('名称'), { target: { value: '夜间告警' } });
  fireEvent.change(screen.getByLabelText('Leader 处理指令（模板）'), {
    target: { value: '先确认影响范围' },
  });
  fireEvent.click(screen.getByTestId('webhook-submit-button'));

  expect(await screen.findByText('保存 Webhook 地址')).toBeInTheDocument();
  expect(screen.getByText('https://agentteams.example/api/v1/webhooks/teams/alpha/wh-2/wh_secret')).toBeInTheDocument();
  expect(screen.getByText('wh_secret')).toBeInTheDocument();

  await waitFor(() => {
    expect(vi.mocked(fetch)).toHaveBeenCalledWith(
      '/api/agentteams/teams/alpha/webhooks',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ name: '夜间告警', prompt: '先确认影响范围', enabled: true }),
      }),
    );
  });
});

it('previews the rendered Leader instruction without creating a webhook', async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(jsonResponse({ webhooks: [existingWebhook] }))
    .mockResolvedValueOnce(jsonResponse({
      title: 'BackupJobFailed',
      spec: '# Webhook event\n\n- Team: alpha\n\nInvestigate BackupJobFailed',
      eventType: 'alertmanager:firing',
      deliveryId: 'h-preview',
    }));
  vi.stubGlobal('fetch', fetchMock);

  render(<TeamWebhooksPanel teamName="alpha" canManage />);
  expect(await screen.findByText('告警处理')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: '编辑 告警处理' }));
  fireEvent.change(screen.getByLabelText('Leader 处理指令（模板）'), {
    target: { value: 'Investigate {{title}}' },
  });
  fireEvent.click(screen.getByTestId('webhook-preview-button'));

  expect(await screen.findByTestId('webhook-preview-result')).toHaveTextContent(
    'Investigate BackupJobFailed',
  );
  expect(screen.getByText('BackupJobFailed · alertmanager:firing，仅渲染任务说明，不创建任务，也不调用 Leader')).toBeInTheDocument();
  expect(screen.queryByText('保存 Webhook 地址')).not.toBeInTheDocument();

  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/agentteams/teams/alpha/webhooks/preview',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ name: '告警处理', prompt: 'Investigate {{title}}' }),
      }),
    );
  });
  expect(fetchMock).toHaveBeenCalledTimes(2);
});
