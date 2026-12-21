/**
 * 公開した Fabric の Data Agent（MCP streamable HTTP）に 1 つ質問する（スキル fabric-data-agent の references/mcp-streamable-http.md を写した）。
 * トークン・質問・回答・相手の返した本文は、ログに書かない。
 */
import { extractText, parseJsonRpc, pickTool } from './agent-core.js';

type Rpc = ReturnType<typeof parseJsonRpc>;

async function post(endpoint: string, token: string, payload: Record<string, unknown>, signal: AbortSignal, sessionId?: string): Promise<{ status: number; sessionId: string | null; body: Rpc }> {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'MCP-Protocol-Version': '2025-03-26',
      ...(sessionId ? { 'Mcp-Session-Id': sessionId } : {}),
    },
    body: JSON.stringify(payload),
    signal,
  });
  const session = response.headers.get('mcp-session-id');
  if (!response.ok) return { status: response.status, sessionId: session, body: null };
  const type = response.headers.get('content-type')?.toLowerCase() ?? '';
  const text = await response.text();
  const json = type.includes('application/json') || type.includes('text/event-stream');
  return { status: response.status, sessionId: session, body: json ? parseJsonRpc(text) : null };
}

export class AgentError extends Error {}

/** initialize → notifications/initialized → tools/list → tools/call の順に送り、回答の文を返す。 */
export async function askAgent(endpoint: string, token: string, prompt: string, signal: AbortSignal): Promise<string | null> {
  const init = await post(endpoint, token, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'town-price', version: '1.0.0' } } }, signal);
  if (!init.body?.result) throw new AgentError(`initialize ${init.status}`);
  const sid = init.sessionId ?? undefined;
  // 受け取りの返事だけ（本文が JSON でなくてもよい）
  await post(endpoint, token, { jsonrpc: '2.0', method: 'notifications/initialized' }, signal, sid);
  const list = await post(endpoint, token, { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }, signal, sid);
  const tool = pickTool(list.body?.result);
  if (!tool) throw new AgentError(`tools/list ${list.status}`);
  const call = await post(endpoint, token, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: tool.name, arguments: { [tool.arg]: prompt } } }, signal, sid);
  if (!call.body?.result || (call.body.result as { isError?: unknown }).isError === true) throw new AgentError(`tools/call ${call.status}`);
  return extractText(call.body.result);
}
