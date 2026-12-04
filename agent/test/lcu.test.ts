import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseLockfile } from '../src/lcu.ts';

test('parseLockfile', () => {
  assert.deepEqual(parseLockfile('LeagueClient:1234:54321:s3cr3t:https\n'), { pid: 1234, port: 54321, password: 's3cr3t', protocol: 'https' });
  assert.throws(() => parseLockfile('garbage'));
});
