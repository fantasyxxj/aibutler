// 冷门内置工具(Workflow/Monitor/TaskStop/SendMessage)走 ToolSearch 按需加载, 常用的照旧常驻。
// 延迟工具只发占位([deferred] + 首句 + 去掉说明的参数骨架), 加载前后工具清单一字不变(前缀缓存不断)。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ToolRegistry } from '../dist/tools/registry.js';
import { Agent, TaskStop, SendMessage } from '../dist/tools/agent.js';
import { Read, Workflow, Monitor } from '../dist/node/index.js';

const all = [Read, Agent, Workflow, Monitor, TaskStop, SendMessage];
const cold = ['Workflow', 'Monitor', 'TaskStop', 'SendMessage'];

const isStub = (t) => /^\[deferred\] /.test(t.description) && !/"description":"/.test(JSON.stringify(t.inputSchema.jsonSchema));
const snap = (r) => JSON.stringify(Object.entries(r.toolSet()).map(([n, t]) => [n, t.description, t.inputSchema.jsonSchema]));

test('开了 ToolSearch: 冷门内置工具只发占位, select 之后清单不变、完整 schema 在结果里', () => {
  const r = new ToolRegistry({ tools: ['ToolSearch', 'Read', 'Agent', ...cold] }, all, []);
  const set = r.toolSet();
  for (const n of ['ToolSearch', 'Read', 'Agent']) assert.ok(set[n] && !isStub(set[n]), n);
  for (const n of cold) assert.ok(set[n] && isStub(set[n]), n);
  assert.deepEqual(r.deferredNames().sort(), [...cold].sort());
  assert.match(r.deferredNotice(), /\[deferred\]/);
  const before = snap(r);
  const out = r.search('select:Workflow', 5);
  assert.match(out.content[0].text, /"name":"Workflow"/);
  assert.ok(r.isLoaded(r.get('Workflow')));
  assert.equal(snap(r), before);
});

test('没开 ToolSearch: 冷门内置工具照常全量发', () => {
  const r = new ToolRegistry({ tools: ['Read', ...cold] }, all, []);
  const sent = Object.keys(r.toolSet());
  for (const n of cold) assert.ok(sent.includes(n) && !isStub(r.toolSet()[n]), n);
  assert.equal(r.deferredNotice(), '');
});

test('宿主点名的内置工具(deferredBuiltins)也只发占位, select 之后清单不变', () => {
  const r = new ToolRegistry({ tools: ['ToolSearch', 'Read', 'Agent'], deferredBuiltins: ['Agent'] }, all, []);
  const set = r.toolSet();
  assert.ok(!isStub(set.Read) && isStub(set.Agent));
  assert.ok(!r.isLoaded(r.get('Agent')));
  const before = snap(r);
  r.search('select:Agent', 5);
  assert.ok(r.isLoaded(r.get('Agent')));
  assert.equal(snap(r), before);
});

test('占位描述只留首句, 最长 160 字', () => {
  const long = { ...Monitor, name: 'Long', deferred: true, description: 'x'.repeat(300) };
  const two = { ...Monitor, name: 'Two', deferred: true, description: 'First one. Second one.\nMore.' };
  const r = new ToolRegistry({ tools: ['ToolSearch', 'Long', 'Two'] }, [long, two], []);
  const set = r.toolSet();
  assert.equal(set.Two.description, '[deferred] First one.');
  assert.equal(set.Long.description.length, '[deferred] '.length + 160);
});

test('占位参数骨架: 留名字/类型/必填/枚举, 摘说明; 参数名叫 description 的照留', () => {
  const schema = { type: 'object', description: 'top', required: ['q'], properties: {
    q: { type: 'string', description: 'the query', examples: ['a'] },
    mode: { type: 'string', enum: ['a', 'b'], title: 'Mode' },
    description: { type: 'string', description: 'a param literally named description' },
    opts: { type: 'object', properties: { n: { type: 'number', description: 'deep' } } },
  } };
  const t = { ...Monitor, name: 'Sk', deferred: true, inputSchema: schema };
  const r = new ToolRegistry({ tools: ['ToolSearch', 'Sk'] }, [t], []);
  const got = r.toolSet().Sk.inputSchema.jsonSchema;
  assert.deepEqual(got, { type: 'object', required: ['q'], properties: {
    q: { type: 'string' }, mode: { type: 'string', enum: ['a', 'b'] }, description: { type: 'string' },
    opts: { type: 'object', properties: { n: { type: 'number' } } },
  } });
  assert.match(r.search('select:Sk', 5).content[0].text, /the query/);
});
