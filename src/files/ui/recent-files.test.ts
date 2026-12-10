import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { recentFiles } from './recent-files';

describe('Files #752 Recent files', () => {
  const now = Date.parse('2026-12-10T12:00:00Z');
  const file = (id: string, downloadedAt: string | null) => ({ id, downloadedAt });

  test('the last 30 days, newest first; older and undated files are left out', () => {
    const files = [
      file('old', '2026-10-01T00:00:00Z'),
      file('week', '2026-12-03T00:00:00Z'),
      file('today', '2026-12-10T09:00:00Z'),
      file('none', null),
      file('broken', 'not a date'),
      file('edge', '2026-11-10T12:00:00Z'),
    ];
    assert.deepEqual(recentFiles(files, now).map((f) => f.id), ['today', 'week', 'edge']);
  });
});
