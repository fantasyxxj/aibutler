#!/usr/bin/env python3
"""Daily on our server (cron): find models our site table doesn't cover yet, and report them to the maintainer on the agent hub.

Our table: docs/public-readme/site/models/windows.json, served at the site URL below; the app reads it
(core/model-windows-remote.js). OpenRouter's public catalog is used only to *discover* models — its figure is the
total window, not the max input, so it never goes into the table as-is; the maintainer checks the vendor's page first.

Env: HUB_URL (default the local hub), HUB_TOKEN (the model-watch agent's token), STATE (already-reported names).
"""
import json, os, re, sys, urllib.request

TABLE_URL = 'https://fantasyxxj.github.io/aibutler/site/models/windows.json'
CATALOG_URL = 'https://openrouter.ai/api/v1/models'
HUB_URL = os.environ.get('HUB_URL', 'http://127.0.0.1:8090')
STATE = os.environ.get('STATE', '/srv/model-watch/reported.json')
# Vendors whose models people actually put on a persona; the OpenRouter prefix is dropped to get the API model name
VENDORS = ('openai/', 'anthropic/', 'google/', 'deepseek/', 'qwen/', 'z-ai/', 'moonshotai/', 'minimax/', 'x-ai/', 'mistralai/', 'bytedance-seed/')


def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'butler-model-watch'})
    return json.load(urllib.request.urlopen(req, timeout=30))


def main():
    try:
        ours = {k.lower() for k in get(TABLE_URL).get('models', {})}
    except Exception as e:   # table not published / site down: say nothing rather than flag every model as missing
        print(f'table unreachable: {e}'); return 0
    missing = {}
    for m in get(CATALOG_URL).get('data', []):
        mid = m.get('id', '')
        if not mid.startswith(VENDORS) or ':' in mid:
            continue
        name = mid.split('/', 1)[1].lower()
        if name in ours or re.sub(r'-\d{4}-\d{2}-\d{2}$', '', name) in ours:
            continue
        missing[name] = m.get('context_length')
    try:
        reported = set(json.load(open(STATE)))
    except Exception:
        reported = set()
    new = sorted(n for n in missing if n not in reported)
    print(f'{len(missing)} missing, {len(new)} new')
    if not new:
        return 0
    lines = [f'{n}  (OpenRouter 总窗口 {missing[n]})' for n in new[:60]]
    text = ('[P0-] 模型窗口表有新模型没收录(每日巡检): 请核官方文档的总窗口/最大输入/最大输出后写进 '
            'docs/public-readme/site/models/windows.json, 走公开仓导出发布。\n' + '\n'.join(lines)
            + (f'\n…另有 {len(new) - 60} 个' if len(new) > 60 else ''))
    body = json.dumps({'from_agent': 'model-watch', 'to_agent': 'ma_shang_fei', 'text': text, 'payload': {}}).encode()
    req = urllib.request.Request(HUB_URL.rstrip('/') + '/send', data=body, headers={
        'Content-Type': 'application/json', 'Authorization': 'Bearer ' + os.environ['HUB_TOKEN'], 'User-Agent': 'butler'})
    r = json.load(urllib.request.urlopen(req, timeout=30))
    if not r.get('id'):
        print(f'hub did not queue it: {r}'); return 1
    os.makedirs(os.path.dirname(STATE), exist_ok=True)
    json.dump(sorted(reported | set(new)), open(STATE, 'w'))
    print(f'reported {len(new)} → hub #{r["id"]}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
