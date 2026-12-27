import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';

import type { DownloadCredentials, EnqueueRequest, ProbeRequest, ProbeResult } from '@modules/vidorax-media/src/VidoraMedia.types';

import { askForSignIn, ensureDownloadSignIn, markSignedIn, setDownloadSignInPrompt, type SignInRequest } from './download-auth';
import type { V2EnginePort } from './engine-port';
import { startFtpDownload } from './ftp-download';
import { deleteLogin, savedLoginFor, saveLogin, setLoginsStorageForTests, siteLabel, siteOfAddress, useSavedLogins } from './saved-logins';

const NAS = 'https://nas.example.com:443';
const ALICE: DownloadCredentials = { username: 'alice', password: 'p@ss:/w' };

let stored: string | null = null;
let failing = false;

beforeEach(() => {
  stored = null;
  failing = false;
  setLoginsStorageForTests({
    read: async () => stored,
    write: async (value) => {
      if (failing) throw new Error('keystore');
      stored = value;
    },
  });
});
afterEach(() => {
  setLoginsStorageForTests(null);
  setDownloadSignInPrompt(null);
});

describe('#487 the site of a login', () => {
  test('is the scheme, host and port native code pins a password to', () => {
    assert.equal(siteOfAddress('nas.example.com'), NAS);
    assert.equal(siteOfAddress(' https://NAS.example.com/films/a.mp4?x=1 '), NAS);
    assert.equal(siteOfAddress('nas.example.com:8443/x'), 'https://nas.example.com:8443');
    assert.equal(siteOfAddress('ftp://bob:pw@files.example.com/a.mkv'), 'ftp://files.example.com:21');
    assert.equal(siteOfAddress('ftps://files.example.com/'), 'ftps://files.example.com:990');
  });

  test('is never one a password may not go to, and never nonsense', () => {
    for (const bad of ['http://nas.example.com', 'nas', '', 'two words.com', 'https://', 'nas.example.com:99999', 'file:///sdcard/a']) {
      assert.equal(siteOfAddress(bad), null, bad);
    }
  });

  test('is shown without the usual port', () => {
    assert.equal(siteLabel(NAS), 'nas.example.com');
    assert.equal(siteLabel('https://nas.example.com:8443'), 'nas.example.com:8443');
    assert.equal(siteLabel('ftp://files.example.com:21'), 'ftp://files.example.com');
  });
});

describe('#487 saving', () => {
  test('one login a site, the new one in place of the old; gone from the store with the last one', async () => {
    assert.equal(await saveLogin('nas.example.com', ALICE), true);
    assert.equal(await saveLogin(`${NAS}/other.mp4`, { username: 'alice', password: 'new' }), true);
    assert.deepEqual(useSavedLogins.getState().logins, [{ origin: NAS, username: 'alice', password: 'new' }]);
    assert.deepEqual(await savedLoginFor('https://nas.example.com/b.mp4'), { username: 'alice', password: 'new' });
    assert.equal(await savedLoginFor('https://nas.example.com:8443/b.mp4'), null, 'another port is another site');
    assert.equal(await savedLoginFor('https://evil.example.com/?u=nas.example.com'), null);
    assert.equal(await deleteLogin(NAS), true);
    assert.equal(stored, null);
  });

  test('is read back after a restart, and says so when the phone could not save', async () => {
    await saveLogin('nas.example.com', ALICE);
    const kept = stored;
    setLoginsStorageForTests({ read: async () => kept, write: async () => { throw new Error('keystore'); } });
    assert.deepEqual(await savedLoginFor(NAS), ALICE);
    assert.equal(await deleteLogin(NAS), false);
    assert.deepEqual(await savedLoginFor(NAS), ALICE, 'still there, as the store has it');
    setLoginsStorageForTests({ read: async () => '{damaged', write: async () => undefined });
    assert.equal(await savedLoginFor(NAS), null);
  });
});

describe('#487 using a saved login', () => {
  function dialog(answer: DownloadCredentials | null) {
    const asked: SignInRequest[] = [];
    setDownloadSignInPrompt(async (request) => {
      asked.push(request);
      return answer;
    });
    return asked;
  }

  test('a site with one is not asked for; any other is', async () => {
    const asked = dialog(null);
    await saveLogin(NAS, ALICE);
    assert.deepEqual(await askForSignIn({ origin: NAS, realm: null }), ALICE);
    assert.equal(asked.length, 0);
    assert.equal(await askForSignIn({ origin: 'https://other.example.com:443', realm: null }), null);
    assert.equal(asked.length, 1);
  });

  test('a download that failed with it asks, with the user name filled in', async () => {
    const asked = dialog({ username: 'alice', password: 'right' });
    await saveLogin(NAS, ALICE);
    const given: DownloadCredentials[] = [];
    const engine = {
      downloadNeedsCredentials: () => ({ origin: NAS, realm: null }),
      setDownloadCredentials: async (_id: string, login: DownloadCredentials) => given.push(login) > 0,
    } as unknown as V2EnginePort;
    assert.equal(await ensureDownloadSignIn(engine, 'after-restart'), 'ready');
    assert.equal(await ensureDownloadSignIn(engine, 'after-restart'), 'ready');
    markSignedIn('failed');
    assert.equal(await ensureDownloadSignIn(engine, 'failed'), 'ready');
    assert.deepEqual(given.map((login) => login.password), [ALICE.password, 'right', 'right']);
    assert.deepEqual(asked.map((request) => request.username), ['alice', 'alice']);
  });

  function ftp(accepts: string) {
    const probes: string[] = [];
    const enqueued: string[] = [];
    const engine = {
      probe: async ({ url }: ProbeRequest) => {
        probes.push(url);
        return (url === accepts
          ? { ok: true, kind: 'ftp', sizeBytes: 9 }
          : { ok: false, reason: 'HTTP_403', httpStatus: 401, message: null }) as ProbeResult;
      },
      enqueueUnique: async (request: EnqueueRequest) => {
        enqueued.push(request.url);
        return { outcome: 'ENQUEUED', record: { id: 'd1' } as never, libraryItemId: null };
      },
    } as unknown as V2EnginePort;
    return { engine, probes, enqueued };
  }

  test('an FTP link without a login gets the saved one, escaped; one with its own keeps it', async () => {
    await saveLogin('ftp://files.example.com', ALICE);
    const signedIn = 'ftp://alice:p%40ss%3A%2Fw@files.example.com/a.mkv';
    const server = ftp(signedIn);
    assert.equal((await startFtpDownload(server.engine, 'ftp://files.example.com/a.mkv')).kind, 'started');
    assert.deepEqual(server.enqueued, [signedIn]);
    const own = ftp(signedIn);
    assert.deepEqual(await startFtpDownload(own.engine, 'ftp://bob:x@files.example.com/a.mkv'), { kind: 'refused', reason: 'sign-in' });
    assert.equal(own.probes.length, 1);
  });

  test('an open FTP server never sees it', async () => {
    await saveLogin('ftp://files.example.com', ALICE);
    const open = ftp('ftp://files.example.com/a.mkv');
    assert.equal((await startFtpDownload(open.engine, 'ftp://files.example.com/a.mkv')).kind, 'started');
    assert.deepEqual(open.probes, ['ftp://files.example.com/a.mkv']);
  });
});
