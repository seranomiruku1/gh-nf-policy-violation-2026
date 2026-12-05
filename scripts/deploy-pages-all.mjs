#!/usr/bin/env node
/**
 * Deploy static web lên Cloudflare Pages — mỗi dòng deploy-history = 1 project *.pages.dev
 */
import fs, { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workerDir = path.join(root, 'cloudflare-worker');
const wrangler = path.join(workerDir, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const histPath = path.join(root, 'deploy-desktop', 'deploy-history.json');
const pagesHistPath = path.join(root, 'deploy-desktop', 'pages-history.json');
const IGNORE = new Set(['.git', 'node_modules', 'cloudflare-worker', 'app', 'system', 'vendor', 'writable', 'tests']);

function setJsExport(file, key, value) {
  let text = readFileSync(file, 'utf8');
  const re = new RegExp('(' + key + '\\s*:\\s*)[\'"]([^\'"]*)[\'"]');
  if (!re.test(text)) throw new Error(`Missing ${key} in ${file}`);
  text = text.replace(re, `$1'${String(value).replace(/'/g, "\\'")}'`);
  writeFileSync(file, text, 'utf8');
}

function copyProject(src, dest) {
  cpSync(src, dest, {
    recursive: true,
    filter: (p) => !p.split(path.sep).some((n) => IGNORE.has(n))
  });
}

function slugProject(site) {
  const base = String(site.domain || site.name || 'site')
    .replace(/\.surge\.sh$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 28);
  return `wv-${base || 'web'}`.replace(/-+/g, '-');
}

function runWrangler(args, cwd) {
  const res = spawnSync(process.execPath, [wrangler, ...args], {
    cwd: workerDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  });
  const out = (res.stdout || '') + (res.stderr || '');
  return { code: res.status ?? 1, out };
}

function ensureProject(projectName) {
  const create = runWrangler(['pages', 'project', 'create', projectName, '--production-branch=main'], workerDir);
  if (create.code !== 0 && !/already exists|8000007|10014/i.test(create.out)) {
    console.warn('Create project note:', create.out.trim().slice(0, 200));
  }
}

const hist = JSON.parse(readFileSync(histPath, 'utf8'));
const sites = (hist.sites || []).filter((s) => s.bot_token && s.chat_id);

if (!sites.length) {
  console.error('Khong co site trong deploy-history.json');
  process.exit(1);
}

const published = [];
let fail = 0;

for (const s of sites) {
  const projectName = slugProject(s);
  const url = `https://${projectName}.pages.dev`;
  console.log(`\n=== Pages: ${projectName} (${s.name}) ===`);

  const work = mkdtempSync(path.join(os.tmpdir(), 'cf-pages-'));
  const staging = path.join(work, 'site');
  try {
    copyProject(root, staging);
    const tg = path.join(staging, 'js', 'telegram.config.js');
    setJsExport(tg, 'chat_id', s.chat_id);
    setJsExport(tg, 'bot_token', s.bot_token);

    ensureProject(projectName);
    const dep = runWrangler(
      ['pages', 'deploy', staging, '--project-name', projectName, '--branch', 'main', '--commit-dirty=true'],
      workerDir
    );
    if (dep.code !== 0) {
      console.error(dep.out);
      fail++;
      continue;
    }
    const m = dep.out.match(/https:\/\/[a-z0-9-]+\.pages\.dev/i);
    const liveUrl = m ? m[0] : url;
    console.log('OK', liveUrl);
    published.push({
      name: s.name,
      project: projectName,
      url: liveUrl,
      chat_id: s.chat_id,
      bot_token: s.bot_token,
      surge_domain: s.domain || '',
      at: new Date().toISOString()
    });
  } catch (e) {
    console.error('FAIL', projectName, e.message);
    fail++;
  } finally {
    try {
      rmSync(work, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
}

writeFileSync(
  pagesHistPath,
  JSON.stringify({ sites: published, updated: new Date().toISOString() }, null, 2),
  'utf8'
);

console.log(`\nLuong: ${published.length} OK, ${fail} FAIL`);
console.log('Danh sach: deploy-desktop/pages-history.json');
process.exit(fail > 0 ? 1 : 0);