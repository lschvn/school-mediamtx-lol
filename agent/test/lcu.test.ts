import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findFriend, parseLockfile } from '../src/lcu.ts';

test('parseLockfile', () => {
  assert.deepEqual(parseLockfile('LeagueClient:1234:54321:s3cr3t:https\n'), { pid: 1234, port: 54321, password: 's3cr3t', protocol: 'https' });
  assert.throws(() => parseLockfile('garbage'));
});

test('findFriend matches the Riot ID whatever the case', () => {
  const friends = [{ gameName: 'massif', gameTag: 'SQL', lol: { gameStatus: 'inGame', spectatorKey: 'k' } }, { gameName: 'Other', gameTag: 'EUW' }];
  assert.equal(findFriend(friends, 'Massif#sql')?.lol?.spectatorKey, 'k');
  assert.equal(findFriend(friends, 'massif#EUW'), undefined);
});
