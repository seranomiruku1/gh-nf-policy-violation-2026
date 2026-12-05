#!/usr/bin/env node
/**
 * Deploy project len Surge — domain cua ban (luu surge.domain.local).
 * Có thể set trước: set SURGE_DOMAIN=ten-cua-ban.surge.sh
 */
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import readline from 'node:readline';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tokenFile = path.join(root, 'surge.token.local');
const domainFile = path.join(root, 'surge.domain.local');
const deployDir = path.resolve(root, '..', 'DEPLOY');
const surgeBin = path.join(deployDir, 'node_modules', 'surge', 'bin', 'surge');

function readSurgeToken() {
  if (process.env.SURGE_TOKEN) return process.env.SURGE_TOKEN.trim();
  try {
    return fs.readFileSync(tokenFile, 'utf8').trim();
  } catch {
    return '';
  }
}

function normalizeDomain(raw) {
  let d = String(raw || '').trim().toLowerCase();
  if (!d) return '';
  d = d.replace(/^https?:\/\//, '').replace(/\/$/, '');
  if (!d.includes('.')) d = d + '.surge.sh';
  if (!d.endsWith('.surge.sh')) d = d + '.surge.sh';
  return d;
}

function readSavedDomain() {
  try {
    return normalizeDomain(fs.readFileSync(domainFile, 'utf8'));
  } catch {
    return '';
  }
}

function askDomain(defaultHint) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const prompt = defaultHint
    ? `Ten domain Surge [Enter = ${defaultHint}]: `
    : 'Ten domain Surge (vd: abc hoac abc.surge.sh): ';
    rl.question(prompt, (ans) => {
      rl.close();
      const d = normalizeDomain(ans) || defaultHint;
      resolve(d);
    });
  });
}

async function main() {
  const saved = readSavedDomain();
  let domain = normalizeDomain(process.env.SURGE_DOMAIN || '');
  if (!domain) domain = saved;
  if (!domain && process.stdin.isTTY) {
    domain = await askDomain(saved);
  }
  if (!domain) {
    console.error('Thieu domain. Dat: set SURGE_DOMAIN=ten.surge.sh hoac tao file surge.domain.local');
    process.exit(1);
  }

  const token = readSurgeToken();
  if (!token) {
    console.error('Thieu surge.token.local — chay: cd ..\\DEPLOY && npx surge login, hoac tao file surge.token.local');
    process.exit(1);
  }

  if (!fs.existsSync(surgeBin)) {
    console.error('Khong tim thay Surge trong:', deployDir);
    console.error('Can thu muc CODE\\DEPLOY co node_modules/surge');
    process.exit(1);
  }

  console.log('Deploy -> https://' + domain);
  fs.writeFileSync(domainFile, domain + '\n', 'utf8');

  const code = await new Promise((resolve) => {
    const args = [surgeBin, root, `https://${domain}`, '--token', token];
    const child = spawn(process.execPath, args, {
      cwd: root,
      env: { ...process.env, FORCE_COLOR: '0', CI: '1' },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    child.stdout?.on('data', (d) => process.stdout.write(d));
    child.stderr?.on('data', (d) => process.stderr.write(d));
    child.on('close', (c) => resolve(c));
    child.on('error', () => resolve(1));
  });

  if (code !== 0) process.exit(code);
  console.log('\nOK: https://' + domain + '/');
}

await main();