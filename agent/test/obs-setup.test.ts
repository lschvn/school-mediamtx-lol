import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { iniGet, iniSet, obsConfigDir, planObsConfig } from '../src/obs-setup.ts';

test('iniSet keeps BOM, CRLF and other keys', () => {
  const text = '\uFEFF[General]\r\nName=Sans titre\r\n\r\n[Output]\r\nMode=Advanced\r\nOther=1\r\n';
  const out = iniSet(text, 'Output', 'Mode', 'Simple');
  assert.ok(out.startsWith('\uFEFF'));
  assert.equal(out, '\uFEFF[General]\r\nName=Sans titre\r\n\r\n[Output]\r\nMode=Simple\r\nOther=1\r\n');
  assert.equal(iniGet(out, 'Output', 'Mode'), 'Simple');
  assert.equal(iniGet(iniSet('[General]\nName=x\n', 'Output', 'Mode', 'Simple'), 'Output', 'Mode'), 'Simple');
  assert.equal(iniGet(iniSet('', 'Output', 'Mode', 'Simple'), 'Output', 'Mode'), 'Simple');
});

test('obsConfigDir per platform', () => {
  assert.equal(obsConfigDir('win32', { APPDATA: 'C:\\Users\\a\\AppData\\Roaming' }, 'C:\\Users\\a'), join('C:\\Users\\a\\AppData\\Roaming', 'obs-studio'));
  assert.equal(obsConfigDir('darwin', {}, '/Users/a'), '/Users/a/Library/Application Support/obs-studio');
});

test('planObsConfig enables the WebSocket server and Simple mode, then has nothing left to do', () => {
  const dir = mkdtempSync(join(tmpdir(), 'obs-'));
  mkdirSync(join(dir, 'basic', 'profiles', 'Sans_titre'), { recursive: true });
  writeFileSync(join(dir, 'user.ini'), '\uFEFF[Basic]\r\nProfile=Sans titre\r\nProfileDir=Sans_titre\r\n');
  writeFileSync(join(dir, 'basic', 'profiles', 'Sans_titre', 'basic.ini'), '\uFEFF[Output]\r\nMode=Advanced\r\n');

  const first = planObsConfig(dir);
  assert.equal(first.writes.length, 2);
  for (const w of first.writes) {
    mkdirSync(join(w.path, '..'), { recursive: true });
    writeFileSync(w.path, w.content);
  }
  const ws = JSON.parse(readFileSync(join(dir, 'plugin_config', 'obs-websocket', 'config.json'), 'utf8'));
  assert.equal(ws.server_enabled, true);
  assert.equal(ws.server_port, 4455);
  assert.equal(ws.auth_required, true);
  assert.equal(ws.server_password, first.password);
  assert.equal(iniGet(readFileSync(join(dir, 'basic', 'profiles', 'Sans_titre', 'basic.ini'), 'utf8'), 'Output', 'Mode'), 'Simple');

  const second = planObsConfig(dir);
  assert.equal(second.writes.length, 0);
  assert.equal(second.password, first.password);
});

test('planObsConfig keeps an existing password', () => {
  const dir = mkdtempSync(join(tmpdir(), 'obs-'));
  mkdirSync(join(dir, 'plugin_config', 'obs-websocket'), { recursive: true });
  writeFileSync(join(dir, 'plugin_config', 'obs-websocket', 'config.json'),
    JSON.stringify({ alerts_enabled: false, auth_required: true, first_load: false, server_enabled: false, server_password: 'abcdef123', server_port: 4455 }));
  const plan = planObsConfig(dir);
  assert.equal(plan.password, 'abcdef123');
  assert.equal(plan.writes.length, 1);
});
