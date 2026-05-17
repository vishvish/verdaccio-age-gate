import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import plugin from './index.js';

function makeRes() {
  let statusCode = 200;
  const res = {
    status(code) { statusCode = code; return res; },
    json(body) { res._body = body; res._status = statusCode; return res; },
    accepts: () => true,
    _body: null,
    _status: 200,
  };
  return res;
}

function makeApp() {
  const handlers = [];
  return {
    use(path, fn) { handlers.push({ path, fn }); },
    async dispatch(pkg, req, res) {
      let called = false;
      const next = () => { called = true; };
      for (const h of handlers) {
        await h.fn(req, res, next);
      }
      return called;
    },
  };
}

function makeBody(versions, timeDelta = {}) {
  const now = Date.now();
  const time = { created: new Date(now - 60 * 86400000).toISOString() };
  for (const [v, daysAgo] of Object.entries(versions)) {
    time[v] = new Date(now - daysAgo * 86400000).toISOString();
  }
  Object.assign(time, timeDelta);
  return {
    name: 'test-pkg',
    versions: Object.fromEntries(Object.keys(versions).map(v => [v, { name: 'test-pkg', version: v }])),
    time,
    'dist-tags': { latest: Object.keys(versions).at(-1) },
  };
}

const options = { config: { min_age_days: 14 }, logger: { warn: () => {} } };
const middleware = plugin({}, options);
const app = makeApp();
middleware.register_middlewares(app, null, null);

describe('verdaccio-age-gate', () => {
  it('passes versions older than min_age_days', async () => {
    const res = makeRes();
    const body = makeBody({ '1.0.0': 30, '1.1.0': 20 });
    await app.dispatch('test-pkg', { accepts: () => true }, res);
    res.json(body);
    assert.equal(res._status, 200);
    assert.ok(body.versions['1.0.0']);
    assert.ok(body.versions['1.1.0']);
  });

  it('strips versions newer than min_age_days', async () => {
    const res = makeRes();
    const body = makeBody({ '1.0.0': 30, '1.1.0': 5 });
    await app.dispatch('test-pkg', { accepts: () => true }, res);
    res.json(body);
    assert.equal(res._status, 200);
    assert.ok(body.versions['1.0.0']);
    assert.equal(body.versions['1.1.0'], undefined);
  });

  it('returns 404 when all versions are too new', async () => {
    const res = makeRes();
    const body = makeBody({ '1.0.0': 3, '1.1.0': 1 });
    await app.dispatch('test-pkg', { accepts: () => true }, res);
    res.json(body);
    assert.equal(res._status, 404);
    assert.ok(res._body.error.includes('age-gate'));
  });

  it('removes dist-tag pointing to blocked version', async () => {
    const res = makeRes();
    const body = makeBody({ '1.0.0': 30, '2.0.0': 2 });
    body['dist-tags'].latest = '2.0.0';
    await app.dispatch('test-pkg', { accepts: () => true }, res);
    res.json(body);
    assert.equal(body['dist-tags'].latest, undefined);
    assert.equal(body['dist-tags'].old, undefined);
  });

  it('skips non-json requests', async () => {
    const res = makeRes();
    const body = makeBody({ '1.0.0': 1 });
    const req = { accepts: () => false };
    let nexted = false;
    const app2 = makeApp();
    middleware.register_middlewares(app2, null, null);
    await app2.dispatch('test-pkg', req, res);
    res.json(body);
    assert.equal(res._status, 200);
  });
});
