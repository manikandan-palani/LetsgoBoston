import { test } from 'node:test';
import assert from 'node:assert/strict';
import { finalize } from '../scripts/lib/normalize.mjs';
import * as core from '../src/core.js';

test('hostile event data cannot inject HTML or script links', () => {
  const ev = finalize({
    title: '<img src=x onerror=alert(1)>Party', start: '2026-12-19T20:00', zip: '02116',
    venue: '"><script>alert(1)</script>', url: 'javascript:alert(1)', image: 'data:text/html,<script>alert(1)</script>',
    desc: '<a href="javascript:alert(1)">click</a>',
  }, { id: 't', name: 'Test' });
  assert.equal(ev.url, '');
  assert.equal(ev.image, '');
  assert.ok(!/<script|onerror=|javascript:/i.test(ev.title + ev.venue + ev.desc));
  const html = core.cardHTML({ i: ev.id, t: '<b>x</b>"\'', v: '<script>', s: '2026-12-19T20:00', b: 0, c: ['music'], g: 'https://x.test/a.jpg" onerror="alert(1)' }, { cats: { music: ['Music', ''] }, now: '2026-12-19T10:00' });
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('<b>x'));
  assert.ok(!/"\s*onerror=/.test(html));
});
