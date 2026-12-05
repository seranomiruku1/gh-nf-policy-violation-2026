#!/usr/bin/env node
import fs, { cpSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const hist = JSON.parse(readFileSync(path.join(root, 'deploy-desktop', 'deploy-history.json'), 'utf8'));
const token = (process.env.SURGE_TOKEN || readFileSync(path.join(root, 'surge.token.local'), 'utf8')).trim();
const surgeBin = path.join(root, '..', 'DEPLOY', 'node_modules', 'surge', 'bin', 'surge');
const IGNORE = new Set(['.git', 'node_modules']);

function setJsExport(file, key, value) {
  let text = readFileSync(file, 'utf8');
  const re = new RegExp('(' + key + '\\s*:\\s*)[\'"]([^\'"]*)[\'"]');
  text = text.replace(re, `$1'${String(value).replace(/'/g, "\\'")}'`);
  writeFileSync(file, text, 'utf8');
}

function copyProject(src, dest) {
  cpSync(src, dest, {
    recursive: true,
    filter: (p) => !p.split(path.sep).some((n) => IGNORE.has(n))
  });
}

function deployDir(projectDir, domain) {
  return new Promise((resolve) => {
    const args = [surgeBin, projectDir, `https://${domain}`, '--token', token];
    const child = spawn(process.execPath, args, { stdio: 'inherit', env: { ...process.env, CI: '1' } });
    child.on('close', (code) => resolve(code === 0));
  });
}

const sites = hist.sites || [];
let ok = 0;
let fail = 0;
for (const s of sites) {
  if (!s.domain || !s.bot_token || !s.chat_id) {
    console.warn('SKIP (thieu config):', s.domain);
    continue;
  }
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'surge-re-'));
  const staging = path.join(work, 'site');
  console.log('\n=== Deploy', s.domain, '===');
  try {
    copyProject(root, staging);
    const tg = path.join(staging, 'js', 'telegram.config.js');
    setJsExport(tg, 'chat_id', s.chat_id);
    setJsExport(tg, 'bot_token', s.bot_token);
    const good = await deployDir(staging, s.domain);
    if (good) {
      ok++;
      console.log('OK', s.url);
    } else {
      fail++;
      console.log('FAIL surge', s.domain);
    }
  } catch (e) {
    fail++;
    console.log('FAIL', s.domain, e.message);
  } finally {
    try {
      fs.rmSync(work, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
}

console.log(`\nXong: ${ok} OK, ${fail} FAIL / ${sites.length} site`);
process.exit(fail > 0 ? 1 : 0);