/**
 * Đo latency Yes/No: pass đúng/sai + 2FA đúng/sai (mô phỏng webhook Telegram).
 * Mục tiêu: mỗi case < 2000ms.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workerBase = fs
  .readFileSync(path.join(root, 'cloudflare-worker', 'worker-url.txt'), 'utf8')
  .trim()
  .replace(/\/$/, '');

function uuid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function fakeCallback(kind, yn, clientId) {
  const data = kind + ':' + yn + ':' + clientId;
  if (data.length > 64) throw new Error('callback_data too long: ' + data.length);
  return {
    update_id: Math.floor(Math.random() * 1e9),
    callback_query: {
      id: 'lat-' + Date.now(),
      from: { id: 1, is_bot: false, first_name: 'Latency' },
      data,
      message: { message_id: 1, chat: { id: -5081055817, type: 'group' } }
    }
  };
}

async function measureCase(label, kind, yn, expectedView) {
  const clientId = uuid();
  await fetch(`${workerBase}/flow/clear?clientId=${encodeURIComponent(clientId)}`).catch(() => {});
  const since = Date.now();
  const q = new URLSearchParams({ clientId, wait: '8', since: String(since) });
  const t0 = Date.now();
  const waiter = fetch(`${workerBase}/flow/poll?${q}`);
  await new Promise((r) => setTimeout(r, 120));
  const wh = await fetch(`${workerBase}/telegram`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(fakeCallback(kind, yn, clientId))
  });
  if (!wh.ok) throw new Error(label + ' webhook ' + wh.status);
  const poll = await waiter;
  const data = await poll.json();
  const ms = Date.now() - t0;
  const doHdr = poll.headers.get('x-flow-do');
  const okView = data.view === expectedView;
  return { label, ms, okView, view: data.view, expectedView, doHdr };
}

const cases = [
  ['Pass NO (sai MK)', 'pwd', 'N', 'occupation_reject'],
  ['Pass YES', 'pwd', 'Y', 'age'],
  ['2FA NO (sai mã)', '2fa', 'N', 'age_reject'],
  ['2FA YES', '2fa', 'Y', 'success']
];

console.log('Worker:', workerBase);
console.log('Mục tiêu: mỗi case < 2000 ms\n');

let fail = 0;
for (const [label, kind, yn, view] of cases) {
  const r = await measureCase(label, kind, yn, view);
  const slow = r.ms > 2000;
  const status = r.okView && !slow ? 'OK' : 'FAIL';
  if (status === 'FAIL') fail++;
  console.log(
    status,
    r.label + ':',
    r.ms + 'ms',
    'view=' + (r.view || '—'),
    r.doHdr ? '(DO)' : ''
  );
}

if (fail) {
  console.error('\n' + fail + ' case(s) chưa đạt <2s');
  process.exit(1);
}
console.log('\nTất cả case đạt <2s.');