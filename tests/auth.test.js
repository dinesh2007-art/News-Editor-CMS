const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const config = require('../server/config/env');
const createApp = require('../server/app');
const { User } = require('../server/models/User');
const { seedEditor } = require('../server/seeds/seedEditor');
const { seedReporter } = require('../server/seeds/seedReporter');
const { assignRole } = require('../server/controllers/userController');
const { connectTestDB, clearTestDB, disconnectTestDB } = require('./helpers/testDb');
const { createUserWithToken } = require('./helpers/authHelper');

const originalUploadDir = config.uploadDir;
let tempUploadDir;

const VALID_PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(24, 0),
]);
const VALID_JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(24, 0)]);

const app = createApp();

beforeAll(async () => {
  tempUploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'news-editor-avatars-'));
  config.uploadDir = tempUploadDir;
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-key';
  await connectTestDB();
});

afterEach(async () => {
  await clearTestDB();
  for (const entry of fs.readdirSync(tempUploadDir)) {
    fs.unlinkSync(path.join(tempUploadDir, entry));
  }
});

afterAll(async () => {
  config.uploadDir = originalUploadDir;
  fs.rmSync(tempUploadDir, { recursive: true, force: true });
  await disconnectTestDB();
});

describe('Auth & Users', () => {
  describe('POST /api/auth/register', () => {
    it('creates a reader account and ignores any supplied role', async () => {
      const res = await request(app).post('/api/auth/register').send({
        name: 'Alice',
        email: 'Alice@Example.com',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        role: 'editor',
      });

      expect(res.status).toBe(201);
      expect(res.body.user.email).toBe('alice@example.com');
      expect(res.body.user.role).toBe('reader');
      expect(res.body.user.passwordHash).toBeUndefined();
      expect(res.body.token).toBeTruthy();

      const saved = await User.findById(res.body.user._id);
      expect(saved.role).toBe('reader');
    });

    it('rejects duplicate email with 409', async () => {
      await request(app).post('/api/auth/register').send({
        name: 'Alice',
        email: 'alice@example.com',
        password: 'Password123!',
        confirmPassword: 'Password123!',
      });

      const res = await request(app).post('/api/auth/register').send({
        name: 'Alice 2',
        email: 'alice@example.com',
        password: 'Password123!',
        confirmPassword: 'Password123!',
      });

      expect(res.status).toBe(409);
    });

    it('rejects weak passwords and mismatched confirmPassword with 400', async () => {
      for (const weak of ['alllowercase1!', 'ALLUPPERCASE1!', 'NoNumbersHere!', 'NoSpecial123', 'Ab1!']) {
        const res = await request(app).post('/api/auth/register').send({
          name: 'Alice',
          email: 'weak@example.com',
          password: weak,
          confirmPassword: weak,
        });
        expect(res.status).toBe(400);
      }

      const mismatch = await request(app).post('/api/auth/register').send({
        name: 'Alice',
        email: 'mismatch@example.com',
        password: 'Password123!',
        confirmPassword: 'Password456!',
      });
      expect(mismatch.status).toBe(400);
    });

    it('validates input and returns 400', async () => {
      const res = await request(app).post('/api/auth/register').send({
        name: '',
        email: 'not-an-email',
        password: 'short',
        confirmPassword: 'short',
      });

      expect(res.status).toBe(400);
      expect(res.body.details.length).toBeGreaterThanOrEqual(3);
    });
  });

  describe('POST /api/auth/login & GET /api/auth/me', () => {
    it('logs in with valid credentials and returns user on /me', async () => {
      const { user, password } = await createUserWithToken({
        email: 'reader@example.com',
        role: 'reader',
      });

      const loginRes = await request(app).post('/api/auth/login').send({
        email: user.email,
        password,
      });

      expect(loginRes.status).toBe(200);
      expect(loginRes.body.token).toBeTruthy();
      expect(loginRes.body.user.passwordHash).toBeUndefined();

      const meRes = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${loginRes.body.token}`);

      expect(meRes.status).toBe(200);
      expect(meRes.body.user._id).toBe(user._id.toString());
    });

    it('rejects wrong password with 401', async () => {
      const { user } = await createUserWithToken({ email: 'bob@example.com' });
      const res = await request(app).post('/api/auth/login').send({
        email: user.email,
        password: 'WrongPassword!',
      });
      expect(res.status).toBe(401);
    });

    it('rejects missing or invalid token on /me with 401', async () => {
      const missing = await request(app).get('/api/auth/me');
      expect(missing.status).toBe(401);

      const bad = await request(app)
        .get('/api/auth/me')
        .set('Authorization', 'Bearer invalid.jwt.token');
      expect(bad.status).toBe(401);
    });
  });

  describe('Editor seed & role assignment', () => {
    it('seeds an editor idempotently', async () => {
      const first = await seedEditor({
        name: 'Lead Editor',
        email: 'lead@example.com',
        password: 'StrongPassword123!',
      });
      expect(first.created).toBe(true);
      expect(first.user.role).toBe('editor');

      const second = await seedEditor({
        name: 'Lead Editor',
        email: 'lead@example.com',
        password: 'StrongPassword123!',
      });
      expect(second.created).toBe(false);
    });

    it('seeds a reporter idempotently', async () => {
      const first = await seedReporter({
        name: 'Staff Reporter',
        email: 'staff@example.com',
        password: 'StrongPassword123!',
      });
      expect(first.created).toBe(true);
      expect(first.user.role).toBe('reporter');

      const second = await seedReporter({
        name: 'Staff Reporter',
        email: 'staff@example.com',
        password: 'StrongPassword123!',
      });
      expect(second.created).toBe(false);
    });

    it('allows only editors to list users and assign roles', async () => {
      const editor = await createUserWithToken({ role: 'editor' });
      const reporter = await createUserWithToken({ role: 'reporter' });
      const reader = await createUserWithToken({ role: 'reader' });

      // Guest -> 401
      expect((await request(app).get('/api/users')).status).toBe(401);
      expect(
        (
          await request(app)
            .patch(`/api/users/${reader.user._id}/role`)
            .send({ role: 'reporter' })
        ).status
      ).toBe(401);

      // Reader & Reporter -> 403
      for (const actor of [reader, reporter]) {
        expect(
          (
            await request(app)
              .get('/api/users')
              .set('Authorization', `Bearer ${actor.token}`)
          ).status
        ).toBe(403);

        expect(
          (
            await request(app)
              .patch(`/api/users/${reader.user._id}/role`)
              .set('Authorization', `Bearer ${actor.token}`)
              .send({ role: 'reporter' })
          ).status
        ).toBe(403);
      }

      // Editor -> 200
      const listRes = await request(app)
        .get('/api/users')
        .set('Authorization', `Bearer ${editor.token}`);
      expect(listRes.status).toBe(200);
      expect(listRes.body.data).toHaveLength(3);

      const assignRes = await request(app)
        .patch(`/api/users/${reader.user._id}/role`)
        .set('Authorization', `Bearer ${editor.token}`)
        .send({ role: 'reporter' });
      expect(assignRes.status).toBe(200);
      expect(assignRes.body.user.role).toBe('reporter');

      // Invalid role -> 400
      const badRole = await request(app)
        .patch(`/api/users/${reader.user._id}/role`)
        .set('Authorization', `Bearer ${editor.token}`)
        .send({ role: 'admin' });
      expect(badRole.status).toBe(400);

      // Non-existent user -> 404
      const notFound = await request(app)
        .patch('/api/users/000000000000000000000000/role')
        .set('Authorization', `Bearer ${editor.token}`)
        .send({ role: 'reporter' });
      expect(notFound.status).toBe(404);
    });

    it('supports editor searching users by name or email with escaped regex', async () => {
      const editor = await createUserWithToken({
        name: 'Chief Editor',
        email: 'chief@example.com',
        role: 'editor',
      });
      await createUserWithToken({
        name: 'Alice (News)+',
        email: 'alice.writer@example.com',
        role: 'reporter',
      });
      await createUserWithToken({
        name: 'Bob Reader',
        email: 'bob@example.com',
        role: 'reader',
      });

      const byEmail = await request(app)
        .get('/api/users')
        .set('Authorization', `Bearer ${editor.token}`)
        .query({ q: 'bob@example.com' });
      expect(byEmail.status).toBe(200);
      expect(byEmail.body.data).toHaveLength(1);
      expect(byEmail.body.data[0].name).toBe('Bob Reader');

      const bySpecial = await request(app)
        .get('/api/users')
        .set('Authorization', `Bearer ${editor.token}`)
        .query({ q: '(News)+' });
      expect(bySpecial.status).toBe(200);
      expect(bySpecial.body.data).toHaveLength(1);
      expect(bySpecial.body.data[0].email).toBe('alice.writer@example.com');
    });

    it('prevents an editor from changing their own role or leaving zero editors', async () => {
      const editor = await createUserWithToken({
        name: 'Sole Editor',
        email: 'sole@example.com',
        role: 'editor',
      });

      // Self-change blocked -> 409
      const selfRes = await request(app)
        .patch(`/api/users/${editor.user._id}/role`)
        .set('Authorization', `Bearer ${editor.token}`)
        .send({ role: 'reporter' });
      expect(selfRes.status).toBe(409);

      // Even if triggered by a different actor ID, removing the last editor is blocked -> 409
      const fakeReq = {
        params: { id: editor.user._id.toString() },
        body: { role: 'reader' },
        user: { _id: '000000000000000000000001', role: 'editor' },
      };
      const fakeRes = { status: jest.fn().mockReturnThis(), json: jest.fn() };
      const err = await new Promise((resolve) => assignRole(fakeReq, fakeRes, resolve));
      expect(err).toBeTruthy();
      expect(err.statusCode).toBe(409);

      // With two editors, one editor CAN demote the other -> 200
      const editor2 = await createUserWithToken({
        name: 'Second Editor',
        email: 'second@example.com',
        role: 'editor',
      });
      const demoteRes = await request(app)
        .patch(`/api/users/${editor2.user._id}/role`)
        .set('Authorization', `Bearer ${editor.token}`)
        .send({ role: 'reporter' });
      expect(demoteRes.status).toBe(200);
      expect(demoteRes.body.user.role).toBe('reporter');
    });
  });

  describe('Self-service profile management', () => {
    it('allows any user to update name/email without changing role, and rejects duplicate email', async () => {
      const reader = await createUserWithToken({
        name: 'Old Name',
        email: 'old@example.com',
        role: 'reader',
      });
      await createUserWithToken({
        name: 'Other User',
        email: 'taken@example.com',
        role: 'reporter',
      });

      expect(
        (await request(app).patch('/api/users/me').send({ name: 'Anon' })).status
      ).toBe(401);

      const dup = await request(app)
        .patch('/api/users/me')
        .set('Authorization', `Bearer ${reader.token}`)
        .send({ email: 'taken@example.com' });
      expect(dup.status).toBe(409);

      const updated = await request(app)
        .patch('/api/users/me')
        .set('Authorization', `Bearer ${reader.token}`)
        .send({ name: 'New Name', email: 'new@example.com', role: 'editor' });
      expect(updated.status).toBe(200);
      expect(updated.body.user.name).toBe('New Name');
      expect(updated.body.user.email).toBe('new@example.com');
      expect(updated.body.user.role).toBe('reader');
    });

    it('updates password with current password check, strong policy, and confirmation', async () => {
      const { user, token, password } = await createUserWithToken({
        email: 'pw@example.com',
        password: 'OldPassword1!',
        role: 'reader',
      });

      // Wrong current password -> 401
      expect(
        (
          await request(app)
            .patch('/api/users/me/password')
            .set('Authorization', `Bearer ${token}`)
            .send({
              currentPassword: 'WrongPassword1!',
              newPassword: 'NewPassword2@',
              confirmPassword: 'NewPassword2@',
            })
        ).status
      ).toBe(401);

      // Weak new password -> 400
      expect(
        (
          await request(app)
            .patch('/api/users/me/password')
            .set('Authorization', `Bearer ${token}`)
            .send({
              currentPassword: password,
              newPassword: 'weak',
              confirmPassword: 'weak',
            })
        ).status
      ).toBe(400);

      // Mismatched confirm -> 400
      expect(
        (
          await request(app)
            .patch('/api/users/me/password')
            .set('Authorization', `Bearer ${token}`)
            .send({
              currentPassword: password,
              newPassword: 'NewPassword2@',
              confirmPassword: 'DifferentPassword2@',
            })
        ).status
      ).toBe(400);

      // Same as old password -> 400
      expect(
        (
          await request(app)
            .patch('/api/users/me/password')
            .set('Authorization', `Bearer ${token}`)
            .send({
              currentPassword: password,
              newPassword: password,
              confirmPassword: password,
            })
        ).status
      ).toBe(400);

      // Success -> 200 and login works only with new password
      const ok = await request(app)
        .patch('/api/users/me/password')
        .set('Authorization', `Bearer ${token}`)
        .send({
          currentPassword: password,
          newPassword: 'NewPassword2@',
          confirmPassword: 'NewPassword2@',
        });
      expect(ok.status).toBe(200);

      expect(
        (
          await request(app)
            .post('/api/auth/login')
            .send({ email: user.email, password })
        ).status
      ).toBe(401);
      expect(
        (
          await request(app)
            .post('/api/auth/login')
            .send({ email: user.email, password: 'NewPassword2@' })
        ).status
      ).toBe(200);
    });

    it('uploads, serves, validates, and replaces profile avatar', async () => {
      const { token } = await createUserWithToken({ role: 'reader' });

      expect((await request(app).get('/api/users/me/avatar')).status).toBe(401);
      expect(
        (
          await request(app)
            .get('/api/users/me/avatar')
            .set('Authorization', `Bearer ${token}`)
        ).status
      ).toBe(404);

      // Spoofed file -> 400 and cleaned up
      const spoof = await request(app)
        .put('/api/users/me/avatar')
        .set('Authorization', `Bearer ${token}`)
        .attach('avatar', Buffer.from('fake image text'), {
          filename: 'fake.png',
          contentType: 'image/png',
        });
      expect(spoof.status).toBe(400);
      expect(fs.readdirSync(tempUploadDir)).toHaveLength(0);

      // Valid PNG upload -> 200
      const up1 = await request(app)
        .put('/api/users/me/avatar')
        .set('Authorization', `Bearer ${token}`)
        .attach('avatar', VALID_PNG, { filename: 'me.png', contentType: 'image/png' });
      expect(up1.status).toBe(200);
      const firstFile = up1.body.user.avatar.filename;
      expect(firstFile.endsWith('.png')).toBe(true);

      const getRes = await request(app)
        .get('/api/users/me/avatar')
        .set('Authorization', `Bearer ${token}`);
      expect(getRes.status).toBe(200);
      expect(getRes.headers['content-type']).toBe('image/png');

      // Replace with JPEG -> old file removed
      const up2 = await request(app)
        .put('/api/users/me/avatar')
        .set('Authorization', `Bearer ${token}`)
        .attach('avatar', VALID_JPEG, { filename: 'me2.jpg', contentType: 'image/jpeg' });
      expect(up2.status).toBe(200);
      expect(fs.readdirSync(tempUploadDir)).toEqual([up2.body.user.avatar.filename]);
    });
  });
});
