// group: BRM-KANCA, BRM-OTEL
// Format guard checks (docs/06 §8). A check agrees with its mapper: a recognised hook maps to an
// event, an unknown one maps to nothing. A missing required field is named; values never are.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isRecognized } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { checkClaudeCodeHook, checkClaudeCodeStatusLine } from './format.ts';
import { mapClaudeCodeHook } from './hook-map.ts';
import { checkOtlpLogs, mapOtlpLogs } from './otlp.ts';

const ROOT = fileURLToPath(new URL('../../../../fixtures/claude-code/2.1.329/', import.meta.url));
const read = (p: string): Record<string, unknown> => JSON.parse(readFileSync(path.join(ROOT, p), 'utf8'));

describe('[BRM-KANCA] hook format checks', () => {
  it('every sample hook is recognised exactly when the mapper turns it into events', () => {
    const files = readdirSync(path.join(ROOT, 'hooks')).filter((f) => f.endsWith('.json'));
    expect(files.length).toBeGreaterThanOrEqual(21);
    for (const f of files) {
      const payload = read(`hooks/${f}`);
      expect(isRecognized(checkClaudeCodeHook(payload)), f).toBe(mapClaudeCodeHook(payload).length > 0);
    }
    expect(checkClaudeCodeHook(read('hooks/unknown-future-event.json'))).toMatchObject({ unknown: true });
  });

  it('names the first missing required field, and only names', () => {
    const pre = read('hooks/pre-tool-use-bash.json');
    expect(checkClaudeCodeHook(pre)).toEqual({ name: 'PreToolUse' });
    expect(checkClaudeCodeHook({ ...pre, tool_use_id: undefined })).toEqual({
      name: 'PreToolUse',
      missing: 'tool_use_id',
    });
    expect(checkClaudeCodeHook({ ...pre, session_id: '' })).toEqual({ name: 'PreToolUse', missing: 'session_id' });
    expect(checkClaudeCodeHook({ ...pre, hook_event_name: undefined })).toEqual({ missing: 'hook_event_name' });
    const sub = read('hooks/subagent-start.json');
    expect(checkClaudeCodeHook({ ...sub, agent_id: 7 })).toEqual({ name: 'SubagentStart', missing: 'agent_id' });
    // A name that is not an identifier is not repeated back.
    expect(checkClaudeCodeHook({ ...pre, hook_event_name: 'rm -rf / && echo hi' })).toEqual({
      name: '<?>',
      unknown: true,
    });
    expect(checkClaudeCodeHook('not an object')).toEqual({ missing: 'hook_event_name' });
  });
});

describe('[BRM-KANCA] status line format check', () => {
  it('reads the version and requires the session, the model and the context window', () => {
    const line = read('statusline/statusline.json');
    expect(checkClaudeCodeStatusLine(line)).toEqual({ name: 'statusline', version: '2.1.90' });
    expect(checkClaudeCodeStatusLine({ ...line, context_window: undefined })).toEqual({
      name: 'statusline',
      missing: 'context_window',
      version: '2.1.90',
    });
    expect(checkClaudeCodeStatusLine({ ...line, session_id: undefined, version: 'v 1; rm' })).toEqual({
      name: 'statusline',
      missing: 'session_id',
    });
  });
});

describe('[BRM-KANCA] fields the session state is read from', () => {
  it('a Stop without background_tasks, or a Notification without its type, is reported missing', () => {
    const stop = read('hooks/stop.json');
    expect(checkClaudeCodeHook(stop)).toEqual({ name: 'Stop' });
    expect(checkClaudeCodeHook({ ...stop, background_tasks: undefined })).toEqual({
      name: 'Stop',
      missing: 'background_tasks',
    });
    expect(checkClaudeCodeHook({ ...stop, background_tasks: [] })).toEqual({ name: 'Stop' });
    const note = read('hooks/notification-permission.json');
    expect(checkClaudeCodeHook({ ...note, notification_type: undefined })).toEqual({
      name: 'Notification',
      missing: 'notification_type',
    });
    expect(checkClaudeCodeHook({ ...read('hooks/stop-failure.json'), error: undefined })).toMatchObject({
      missing: 'error',
    });
    expect(checkClaudeCodeHook({ ...read('hooks/session-start-resume.json'), source: undefined })).toMatchObject({
      missing: 'source',
    });
  });
});

describe('[BRM-OTEL] logs of another program are not the agent', () => {
  it('a resource whose service is not the agent is neither mapped nor counted, and its version is not taken', () => {
    const body = read('otlp/logs.json') as { resourceLogs: Array<{ resource: { attributes: unknown[] } }> };
    const other = structuredClone(body);
    for (const rl of other.resourceLogs) {
      rl.resource.attributes = [
        { key: 'service.name', value: { stringValue: 'my-app' } },
        { key: 'service.version', value: { stringValue: '9.9.9' } },
      ];
    }
    expect(mapOtlpLogs(other)).toEqual([]);
    expect(checkOtlpLogs(other)).toEqual({ checks: [] });
    expect(mapOtlpLogs(body).length).toBeGreaterThan(0);
  });
});

describe('[BRM-OTEL] telemetry format check', () => {
  it('one check per log record; the sample export is fully recognised', () => {
    // user_prompt, api_request, tool_result, api_request, api_error (fixture order).
    expect(checkOtlpLogs(read('otlp/logs.json'))).toEqual({
      checks: [
        { name: 'user_prompt' },
        { name: 'api_request' },
        { name: 'tool_result' },
        { name: 'api_request' },
        { name: 'api_error' },
      ],
      version: '2.1.329',
    });
  });

  it('an unknown event, a request without token counts and a record without a name are told apart', () => {
    const attr = (key: string, value: unknown) => ({ key, value });
    const body = {
      resourceLogs: [
        {
          resource: { attributes: [attr('service.version', { stringValue: '9.9.9' })] },
          scopeLogs: [
            {
              logRecords: [
                {
                  attributes: [
                    attr('event.name', { stringValue: 'hook_execution' }),
                    attr('session.id', { stringValue: 's' }),
                  ],
                },
                {
                  attributes: [
                    attr('event.name', { stringValue: 'claude_code.api_request' }),
                    attr('session.id', { stringValue: 's' }),
                    attr('model', { stringValue: 'm' }),
                    attr('input_tokens', { intValue: '1' }),
                  ],
                },
                { attributes: [attr('event.name', { stringValue: 'api_error' })] },
                { attributes: [] },
              ],
            },
          ],
        },
      ],
    };
    expect(checkOtlpLogs(body)).toEqual({
      checks: [
        { name: 'hook_execution', unknown: true },
        { name: 'api_request', missing: 'output_tokens' },
        { name: 'api_error', missing: 'session.id' },
        { missing: 'event.name' },
      ],
      version: '9.9.9',
    });
    expect(checkOtlpLogs('nonsense')).toEqual({ checks: [] });
  });
});
