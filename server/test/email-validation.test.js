import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gmailIdentityKey, validateRegistrationEmail as validateServer } from '../utils/emailValidation.js';
import { validateRegistrationEmail as validateClient } from '../../client/src/utils/emailValidation.js';
import { requireVerifiedEmail } from '../middleware/firebaseAuth.js';

const cases = [
  ['1223 gmial.com', false, /complete email address/i],
  ['usergmail.com', false, /complete email address/i],
  ['user@', false, /complete email address/i],
  ['user@gmail.c', false, /complete email address/i],
  ['@gmail.com', false, /complete email address/i],
  [' user@gmail.com ', true, null],
  ['user@gmial.com', false, /Did you mean user@gmail\.com/i],
  ['user@gmai.com', false, /Did you mean user@gmail\.com/i],
  ['user@gmal.com', false, /Did you mean user@gmail\.com/i],
  ['user@gmail.con', false, /Did you mean user@gmail\.com/i],
  ['user@gmaill.com', false, /Did you mean user@gmail\.com/i],
  ['user@g-mail.com', false, /Did you mean user@gmail\.com/i],
  ['user@gl.com', false, /not supported/i],
  ['user@yahoo.com', false, /not supported/i],
  ['user@gmail.co', false, /Did you mean user@gmail\.com/i],
  ['fakeaccount123@gmail.com', true, null],
];

test('client and server apply the same Gmail format and typo rules', () => {
  for (const [email, valid, message] of cases) {
    for (const validate of [validateClient, validateServer]) {
      const result = validate(email);
      assert.equal(result.valid, valid, `${email} validation`);
      if (message) assert.match(result.message, message, `${email} guidance`);
    }
  }
});

test('Gmail dot and plus aliases map to the same account key', () => {
  assert.equal(gmailIdentityKey('first.last+linkup@gmail.com'), 'firstlast@gmail.com');
  assert.equal(gmailIdentityKey('firstlast@gmail.com'), 'firstlast@gmail.com');
});

test('a fake Gmail address cannot proceed to activation until Firebase verifies ownership', () => {
  const req = { firebaseUser: { email: 'fakeaccount123@gmail.com', email_verified: false } };
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  let continued = false;
  requireVerifiedEmail(req, res, () => { continued = true; });
  assert.equal(res.statusCode, 403);
  assert.equal(continued, false);
  assert.match(res.body.message, /verify your Gmail/i);
});

test('backend APIs reject missing Firebase ID tokens', async () => {
  process.env.NODE_ENV = 'test';
  const { default: app } = await import('../app.js');
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    const origin = `http://127.0.0.1:${server.address().port}/api`;
    for (const path of ['/auth/activate', '/projects', '/communities', '/organizations', '/resources']) {
      const response = await fetch(`${origin}${path}`, path === '/auth/activate' ? { method: 'POST' } : {});
      assert.equal(response.status, 401, `${path} must require Firebase authentication`);
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('registered verified Gmail identities are accepted by the login controller', async () => {
  process.env.NODE_ENV = 'test';
  const { localStore } = await import('../config/db.js');
  const { User } = await import('../models/User.js');
  const { login } = await import('../controllers/authController.js');
  localStore.data.users = [];
  const adminEmail = 'prajwalpatil3007@gmail.com';
  const stored = await User.create({
    _id: '000000000000000000000001', name: 'Verified User', email: adminEmail,
    firebaseUid: 'firebase-existing-user', emailVerified: true, password: 'firebase-managed', roles: ['Student'],
  });
  const previousAdminEmail = process.env.LINKUP_ADMIN_EMAIL;
  process.env.LINKUP_ADMIN_EMAIL = adminEmail;
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  await login({ firebaseUser: { uid: 'firebase-existing-user', email: adminEmail, email_verified: true } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.user.email, stored.email);
  assert.ok(res.body.user.roles.includes('Administrator'));
  assert.equal(res.body.token, undefined);
  assert.equal(res.body.user.firebaseUid, undefined);
  assert.equal(res.body.user.emailCanonical, undefined);
  if (previousAdminEmail === undefined) delete process.env.LINKUP_ADMIN_EMAIL;
  else process.env.LINKUP_ADMIN_EMAIL = previousAdminEmail;
});
