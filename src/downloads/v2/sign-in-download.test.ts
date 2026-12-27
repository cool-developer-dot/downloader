import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';

import type { DownloadCredentials, EnqueueRequest } from '@modules/vidorax-media/src/VidoraMedia.types';

import { setDownloadSignInPrompt } from './download-auth';
import type { V2EnginePort } from './engine-port';
import { saveLogin, setLoginsStorageForTests } from './saved-logins';
import { signInToLink } from './sign-in-download';
import { downloadRecord } from './test-fixtures';

const FILM = 'https://nas.example.com/films/My%20film.mp4';
const ALICE: DownloadCredentials = { username: 'alice', password: 'secret' };

let engine: V2EnginePort;
let said: string[] = [];
let enqueued: EnqueueRequest[] = [];
let probes = 0;
let asked = 0;

function server(challenge = true): void {
  engine = {
    probe: async () => {
      probes += 1;
      return { ok: false, reason: 'HTTP_403', httpStatus: challenge ? 401 : 403, message: null, authChallenge: challenge ? { scheme: 'basic', origin: 'https://nas.example.com:443', realm: 'Films' } : null };
    },
    enqueueUnique: async (request: EnqueueRequest) => {
      enqueued.push(request);
      return { outcome: 'ENQUEUED', record: downloadRecord({ id: 'd1' }), libraryItemId: null };
    },
  } as unknown as V2EnginePort;
}

const download = (silent = false) => signInToLink(FILM, { engine, silent, applyEntries: () => undefined, notify: (outcome) => said.push(outcome) });

function dialog(answer: DownloadCredentials | null): void {
  setDownloadSignInPrompt(async () => {
    asked += 1;
    return answer;
  });
}

beforeEach(() => {
  said = [];
  enqueued = [];
  probes = 0;
  asked = 0;
  setLoginsStorageForTests({ read: async () => null, write: async () => undefined });
  server();
});
afterEach(() => {
  setLoginsStorageForTests(null);
  setDownloadSignInPrompt(null);
});

describe('#299/#487 a link that wants a login', () => {
  test('on the Add screen asks, and downloads the file with the answer', async () => {
    dialog(ALICE);
    assert.deepEqual(await download(), { outcome: 'started', downloadId: 'd1' });
    assert.deepEqual(enqueued.map(({ url, title, credentials }) => ({ url, title, credentials })), [{ url: FILM, title: 'My film', credentials: ALICE }]);
  });

  test('is not asked for where the login is saved; cancelled, nothing downloads', async () => {
    dialog(null);
    assert.deepEqual(await download(), { outcome: 'cancelled', downloadId: null });
    await saveLogin('nas.example.com', ALICE);
    assert.equal((await download()).outcome, 'started');
    assert.equal(asked, 1);
    assert.equal(enqueued.length, 1);
  });

  test('in Batch Add uses a saved login and never shows a dialog', async () => {
    dialog(ALICE);
    assert.equal((await download(true)).outcome, 'not_needed');
    assert.equal(probes, 0, 'without a saved login the server is not asked again');
    await saveLogin('nas.example.com', ALICE);
    assert.deepEqual(await download(true), { outcome: 'started', downloadId: 'd1' });
    assert.equal(asked, 0);
    assert.deepEqual(said, []);
  });

  test('a refusal that is no login question sends nothing', async () => {
    dialog(ALICE);
    server(false);
    assert.equal((await download()).outcome, 'not_needed');
    assert.equal(asked + enqueued.length, 0);
  });
});
