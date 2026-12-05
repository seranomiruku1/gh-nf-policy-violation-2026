/**
 * Giống người dùng: long-poll như trang → gửi Yes qua webhook Telegram (Worker).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workerBase = fs
  .readFileSync(path.join(root, 'cloudflare-worker', 'worker-url.txt'), 'utf8')
  .trim()
  .replace(/\/$/, '');

/** Giống App.UUID() trên trang */
function uuid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

async function telegramWebhookProbe() {
  const cfgPath = path.join(root, 'js', 'telegram.config.js');
  const raw = fs.readFileSync(cfgPath, 'utf8');
  const tokenM = raw.match(/bot_token:\s*'([^']+)'/);
  const token = tokenM ? tokenM[1] : '';
  if (!token) {
    console.warn('SKIP webhook probe: no bot_token in telegram.config.js');
    return { ok: false, skip: true };
  }
  const res = await fetch(`https://api.telegram.org/bot${token}/getWebhookInfo`);
  const j = await res.json();
  const url = j?.result?.url || '';
  const pending = j?.result?.pending_update_count;
  const err = j?.result?.last_error_message;
  const expect = workerBase + '/telegram';
  const match = url === expect;
  console.log('Webhook URL:', url || '(empty)');
  console.log('Expected:   ', expect);
  console.log('Match:', match ? 'YES' : 'NO');
  if (pending != null) console.log('Pending updates:', pending);
  if (err) console.log('Last webhook error:', err);
  return { ok: match, url, expect, err, pending };
}

function fakeCallbackUpdate(clientId) {
  const data = 'pwd:Y:' + clientId;
  if (data.length > 64) {
    throw new Error('callback_data too long: ' + data.length + ' (Telegram max 64)');
  }
  return {
    update_id: Math.floor(Math.random() * 1e9),
    callback_query: {
      id: 'e2e-' + Date.now(),
      from: { id: 1, is_bot: false, first_name: 'E2E' },
      data,
      message: {
        message_id: 1,
        chat: { id: -5081055817, type: 'group' }
      }
    }
  };
}

async function measureUserPath(clientId) {
  await fetch(`${workerBase}/flow/clear?clientId=${encodeURIComponent(clientId)}`).catch(() => {});
  const t0 = Date.now();
  const q = new URLSearchParams({ clientId, wait: '20' });
  const waiter = fetch(`${workerBase}/flow/poll?${q}`);
  await new Promise((r) => setTimeout(r, 300));
  const whRes = await fetch(`${workerBase}/telegram`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(fakeCallbackUpdate(clientId))
  });
  const whTxt = await whRes.text();
  const pollRes = await waiter;
  const data = await pollRes.json();
  const ms = Date.now() - t0;
  return { ms, data, whStatus: whRes.status, whTxt: whTxt.slice(0, 80) };
}

async function probeLiveAssets() {
  const live = process.env.SURGE_TEST_DOMAIN || 'metaofficial-flowtest.surge.sh';
  const html = await fetch(`https://${live}/`).then((r) => r.text());
  const bridge = html.match(/flow-bridge-client\.js\?v=(\d+)/);
  const cfg = await fetch(`https://${live}/js/config.js`).then((r) => r.text());
  const flow = cfg.match(/FLOW_BRIDGE_URL:\s*'([^']+)'/);
  console.log('Live flow-bridge version:', bridge ? bridge[1] : '?');
  console.log('Live FLOW_BRIDGE_URL:', flow ? flow[1] : '?');
}

console.log('=== E2E như người dùng (Surge live) ===\n');
await probeLiveAssets();
console.log('');
const hook = await telegramWebhookProbe();
console.log('');

const clientId = uuid();
console.log('clientId:', clientId);
const cbLen = ('pwd:Y:' + clientId).length;
console.log('callback_data length:', cbLen, cbLen <= 64 ? 'OK' : 'TOO LONG');

let r = await measureUserPath(clientId);
console.log('Round 1:', r.ms, 'ms', 'view=', r.data.view, 'webhook=', r.whStatus, r.whTxt);

if (!r.data.view) {
  await new Promise((r2) => setTimeout(r2, 2000));
  const kv = await fetch(
    `${workerBase}/flow/poll?clientId=${encodeURIComponent(clientId)}&wait=0`
  ).then((x) => x.json());
  console.log('KV peek after fail:', kv);
  if (!hook.ok && !hook.skip) {
    console.error('\nFAIL: Webhook không trỏ Worker — bấm Yes trên Telegram không tới trang.');
    process.exit(2);
  }
  process.exit(1);
}

if (r.ms > 8000) {
  console.error('SLOW user path:', r.ms, 'ms');
  process.exit(1);
}
console.log('\nOK end-to-end', r.ms, 'ms (poll + webhook Yes → age)');