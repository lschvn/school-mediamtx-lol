import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findFriend, parseLockfile } from '../src/lcu.ts';
import { findPlayer, portraitSlot, withReplayApi } from '../src/camera.ts';

test('parseLockfile', () => {
  assert.deepEqual(parseLockfile('LeagueClient:1234:54321:s3cr3t:https\n'), { pid: 1234, port: 54321, password: 's3cr3t', protocol: 'https' });
  assert.throws(() => parseLockfile('garbage'));
});

test('findFriend matches the Riot ID whatever the case', () => {
  const friends = [{ gameName: 'massif', gameTag: 'SQL', lol: { gameStatus: 'inGame', spectatorKey: 'k' } }, { gameName: 'Other', gameTag: 'EUW' }];
  assert.equal(findFriend(friends, 'Massif#sql')?.lol?.spectatorKey, 'k');
  assert.equal(findFriend(friends, 'massif#EUW'), undefined);
});

test('withReplayApi: Replay API on, directed camera off, other lines kept', () => {
  assert.equal(
    withReplayApi('[General]\r\nEnableReplayApi=0\r\nWindowMode=2\r\n[Replay]\r\nEnableDirectedCamera=1\r\n'),
    '[General]\r\nEnableReplayApi=1\r\nWindowMode=2\r\n[Replay]\r\nEnableDirectedCamera=0\r\n',
  );
  assert.equal(withReplayApi('[General]\nWindowMode=2\n'), '[Replay]\nEnableDirectedCamera=0\n[General]\nEnableReplayApi=1\nWindowMode=2\n');
  const on = '[General]\nEnableReplayApi=1\n[Replay]\nEnableDirectedCamera=0\n';
  assert.equal(withReplayApi(on), on);
});

test('findPlayer matches the full Riot ID or the name alone', () => {
  const players = [{ riotId: 'Owarino777#777', gameName: 'Owarino777', championName: 'Mordekaiser', team: 'ORDER' }];
  assert.equal(findPlayer(players, 'owarino777#777')?.championName, 'Mordekaiser');
  assert.equal(findPlayer(players, 'Owarino777#EUW')?.championName, 'Mordekaiser');
  assert.equal(findPlayer(players, 'Other#1'), undefined);
});

test('portraitSlot: blue team on the left, red on the right, in list order', () => {
  const mk = (gameName: string, team: string) => ({ riotId: `${gameName}#X`, gameName, championName: gameName, team });
  const players = ['a', 'b', 'c', 'd', 'e'].map((n) => mk(n, 'ORDER')).concat(['f', 'g', 'h', 'i', 'j'].map((n) => mk(n, 'CHAOS')));
  assert.deepEqual(portraitSlot(players, players[0]), { side: 'left', slot: 0 });
  assert.deepEqual(portraitSlot(players, players[7]), { side: 'right', slot: 2 });
});
