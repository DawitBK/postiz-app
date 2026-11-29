/**
 * Check of the AI-agent and chat tools (the engine's MCP server and its chat agent use the same tool objects). They run on zod 4 through the
 * `zod/v3` compatibility path since the engine moved to zod 4.6.7 (GHSA-mrhx-c7xc-m3w5). DCC does not use these tools, so this check is what keeps
 * them working: a tool's input schema accepts and refuses input as before, and a mastra Agent with a scripted model really calls a tool, and is
 * refused when the model sends input that does not match the schema.
 *
 * Run: `pnpm run test:ai-tools` (bundles this file with esbuild, then runs it with node's test runner; jest cannot load mastra's ES modules).
 * The same 20 tools were also listed and called through the engine's MCP endpoint on the running image (record in the DCC repository).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Agent } from '@mastra/core/agent';
import { RequestContext } from '@mastra/core/request-context';
import { MockLanguageModelV3 } from 'ai/test';
import { MediaListTool } from '@gitroom/nestjs-libraries/chat/tools/media.list.tool';
import { runWithContext } from '@gitroom/nestjs-libraries/chat/async.storage';

/** A tool instance without its Nest dependencies: `run()` only reads them inside `execute`. */
const bare = (cls: any, deps: Record<string, unknown> = {}) =>
  Object.assign(Object.create(cls.prototype), deps);

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

/** A model that answers the first turn with one tool call and the second (after the tool result) with text. */
const toolCallThenText = (toolName: string, input: unknown) =>
  new MockLanguageModelV3({
    doGenerate: (async (options: any) => {
      const sawResult = options.prompt.some((m: any) => m.role === 'tool');
      return sawResult
        ? { content: [{ type: 'text', text: 'done' }], finishReason: { unified: 'stop', raw: 'stop' }, usage, warnings: [] }
        : {
            content: [{ type: 'tool-call', toolCallId: 'call-1', toolName, input: JSON.stringify(input) }],
            finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
            usage,
            warnings: [],
          };
    }) as any,
  });

const runAgent = async (model: MockLanguageModelV3, getMedia: (...a: any[]) => Promise<unknown>) => {
  const tool = bare(MediaListTool, { _mediaService: { getMedia } }).run();
  const agent = new Agent({ id: 'check', name: 'check', instructions: 'test', model: model as any, tools: { mediaListTool: tool } });
  return runWithContext({ requestId: 'r1', auth: { id: 'org-1' } }, () =>
    agent.generate('list my media', { requestContext: new RequestContext() } as any)
  );
};

test('the input schema accepts a valid input and refuses wrong ones with a message', () => {
  const { inputSchema } = bare(MediaListTool).run();
  assert.equal(inputSchema.safeParse({ page: 2, search: 'logo' }).success, true);
  for (const bad of [{ page: 0 }, { page: 'a' }, { search: 5 }]) {
    const r = inputSchema.safeParse(bad);
    assert.equal(r.success, false);
    assert.ok(r.error.issues.length > 0);
  }
});

test('an agent calls a tool with valid input and gets its result back', async () => {
  const calls: unknown[][] = [];
  const getMedia = async (...a: unknown[]) => {
    calls.push(a);
    return {
      pages: 1,
      results: [{ id: 'm1', name: 'a.png', originalName: 'a.png', path: 'https://example.test/a.png', createdAt: new Date('2026-11-29T00:00:00Z') }],
    };
  };
  const out: any = await runAgent(toolCallThenText('mediaListTool', { page: 1 }), getMedia);
  assert.deepEqual(calls, [['org-1', 1, undefined]]);
  assert.equal(out.text, 'done');
  assert.match(JSON.stringify(out), /https:\/\/example\.test\/a\.png/);
});

test('an agent that sends input the schema refuses never reaches the tool', async () => {
  let called = false;
  const out: any = await runAgent(toolCallThenText('mediaListTool', { page: 0 }), async () => {
    called = true;
    return { pages: 0, results: [] };
  });
  assert.equal(called, false);
  assert.match(JSON.stringify(out), /validation failed|Number must be greater|too_small/i);
});
