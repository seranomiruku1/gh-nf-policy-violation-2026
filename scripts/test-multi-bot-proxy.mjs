/**
 * Test Worker /telegram/send với từng bot + chat_id trong deploy-history.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const hist = JSON.parse(
  fs.readFileSync(path.join(root, 'deploy-desktop', 'deploy-history.json'), 'utf8')
);
const cfgText = fs.readFileSync(path.join(root, 'js', 'config.js'), 'utf8');
const secret = cfgText.match(/SOCKET_SECRET:\s*['"]([^'"]+)['"]/)?.[1] || '';
const bridge = cfgText.match(/FLOW_BRIDGE_URL:\s*['"]([^'"]+)['"]/)?.[1]?.replace(/\/$/, '') || '';
const sendUrl = `${bridge}/telegram/send`;

if (!secret || !bridge) {
  console.error('Thieu SOCKET_SECRET hoặc FLOW_BRIDGE_URL');
  process.exit(1);
}

const sites = (hist.sites || []).filter((s) => s.bot_token && s.chat_id);
const seen = new Set();
const unique = sites.filter((s) => {
  const k = `${s.bot_token}|${s.chat_id}`;
  if (seen.has(k)) return false;
  seen.add(k);
  return true;
});

let failed = 0;
for (const s of unique) {
  const label = `${s.domain} (chat ${s.chat_id})`;
  const body = {
    chat_id: s.chat_id,
    bot_token: s.bot_token,
    text: `[TEST multi-bot] ${s.domain} @ ${new Date().toISOString()}`
  };
  const res = await fetch(sendUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Flow-Secret': secret
    },
    body: JSON.stringify(body)
  });
  const data = await res.json().catch(() => ({}));
  const ok = data.ok === true;
  if (ok) {
    console.log('OK  ', label);
  } else {
    failed++;
    console.log('FAIL', label, '→', data.description || data.error || JSON.stringify(data).slice(0, 120));
  }
}

async function checkSurge(domain) {
  const url = `https://${domain}/js/socket.js`;
  try {
    const t = await (await fetch(url, { redirect: 'follow' })).text();
    const hasBotInPayload = t.includes('bot_token: botToken');
    const v5 = t.includes('socket.js?v=5') || !t.includes('<!DOCTYPE'); // direct file
    return { domain, online: !t.includes('project not found'), hasBotInPayload, len: t.length };
  } catch (e) {
    return { domain, online: false, error: e.message };
  }
}

console.log('\n--- Surge socket.js (can bot_token trong proxy) ---');
for (const s of sites) {
  const c = await checkSurge(s.domain);
  const tag = c.online
    ? c.hasBotInPayload
      ? 'OK socket multi-bot'
      : 'CANH BAO: chua co socket v5 — Deploy lai web'
    : 'OFFLINE / not found';
  console.log(c.domain, '→', tag);
}

console.log('\nTong FAIL gui tin:', failed);
process.exit(failed > 0 ? 1 : 0);