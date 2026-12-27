import assert from 'node:assert/strict';
import { test } from 'node:test';

import { currentFolder, goUp, isSong, mediaServerProblem, openFolder, openServer } from './media-servers';

const server = { id: 'uuid:1', name: 'PC', control: 'http://192.168.1.2:8200/cd', service: 'urn:x' };

test('#665: down the folders of a server and back up to the list of servers', () => {
  const top = openServer(server);
  assert.deepEqual(currentFolder(top), { id: '0', title: 'PC' });
  const films = openFolder(top, { id: '64', title: 'Films' });
  assert.deepEqual(films.path.map((f) => f.title), ['PC', 'Films']);
  assert.deepEqual(goUp(films), top);
  assert.equal(goUp(top), null);
});

test('#665: songs and videos, and what a refusal means', () => {
  assert.equal(isSong({ mimeType: 'audio/flac' }), true);
  assert.equal(isSong({ mimeType: 'application/ogg' }), true);
  assert.equal(isSong({ mimeType: 'video/mp4' }), false);
  assert.equal(mediaServerProblem({ code: 'ERR_NO_WIFI' }), 'no_wifi');
  assert.equal(mediaServerProblem({ code: 'ERR_UNSUPPORTED' }), 'unsupported');
  assert.equal(mediaServerProblem(new Error('x')), 'no_answer');
});
