const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const config = require('../server/config/env');
const createApp = require('../server/app');
const Section = require('../server/models/Section');
const { connectTestDB, clearTestDB, disconnectTestDB } = require('./helpers/testDb');
const { createUserWithToken } = require('./helpers/authHelper');

const originalUploadDir = config.uploadDir;
let tempUploadDir;

// Minimal valid image headers
const VALID_JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32, 0)]);
const VALID_PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(32, 0),
]);
const VALID_WEBP = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.from([0x24, 0x00, 0x00, 0x00]),
  Buffer.from('WEBP'),
  Buffer.alloc(24, 0),
]);

const app = createApp();

beforeAll(async () => {
  tempUploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'news-editor-uploads-'));
  config.uploadDir = tempUploadDir;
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

async function createDraftArticle(token, sectionId) {
  const res = await request(app)
    .post('/api/articles')
    .set('Authorization', `Bearer ${token}`)
    .send({ headline: 'Photo Story', body: 'With image', section: sectionId });
  return res.body.article._id;
}

describe('Article Image Uploads & Protected Serving', () => {
  it('accepts JPEG, PNG, and WebP with server-generated UUID filenames and saves revisions', async () => {
    const rep = await createUserWithToken({ role: 'reporter' });
    const section = await Section.create({ name: 'Photo', slug: 'photo' });
    const id = await createDraftArticle(rep.token, section._id.toString());

    const samples = [
      { buf: VALID_JPEG, name: '../../evil.jpg', mime: 'image/jpeg', ext: '.jpg' },
      { buf: VALID_PNG, name: 'photo.png', mime: 'image/png', ext: '.png' },
      { buf: VALID_WEBP, name: 'pic.webp', mime: 'image/webp', ext: '.webp' },
    ];

    for (const sample of samples) {
      const res = await request(app)
        .put(`/api/articles/${id}/image`)
        .set('Authorization', `Bearer ${rep.token}`)
        .attach('image', sample.buf, { filename: sample.name, contentType: sample.mime });

      expect(res.status).toBe(200);
      expect(res.body.article.image.mimeType).toBe(sample.mime);
      expect(res.body.article.image.filename).not.toContain('evil');
      expect(res.body.article.image.filename).not.toContain('..');
      expect(res.body.article.image.filename.endsWith(sample.ext)).toBe(true);
      expect(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/.test(
          res.body.article.image.filename
        )
      ).toBe(true);
    }

    const revs = await request(app)
      .get(`/api/articles/${id}/revisions`)
      .set('Authorization', `Bearer ${rep.token}`);
    expect(revs.body.data).toHaveLength(4); // v1 create + 3 image edits
  });

  it('rejects unsupported MIME types, spoofed content, and files over 2 MB', async () => {
    const rep = await createUserWithToken({ role: 'reporter' });
    const section = await Section.create({ name: 'News', slug: 'news' });
    const id = await createDraftArticle(rep.token, section._id.toString());

    // Unsupported MIME type -> 400
    const gifRes = await request(app)
      .put(`/api/articles/${id}/image`)
      .set('Authorization', `Bearer ${rep.token}`)
      .attach('image', Buffer.from('GIF89a'), {
        filename: 'anim.gif',
        contentType: 'image/gif',
      });
    expect(gifRes.status).toBe(400);

    // Spoofed JPEG (text content) -> 400 and file cleaned up
    const spoofRes = await request(app)
      .put(`/api/articles/${id}/image`)
      .set('Authorization', `Bearer ${rep.token}`)
      .attach('image', Buffer.from('not actually a jpeg image'), {
        filename: 'fake.jpg',
        contentType: 'image/jpeg',
      });
    expect(spoofRes.status).toBe(400);
    expect(fs.readdirSync(tempUploadDir)).toHaveLength(0);

    // Over 2 MB -> 413
    const tooLarge = Buffer.concat([VALID_JPEG, Buffer.alloc(2 * 1024 * 1024 + 100, 0)]);
    const sizeRes = await request(app)
      .put(`/api/articles/${id}/image`)
      .set('Authorization', `Bearer ${rep.token}`)
      .attach('image', tooLarge, {
        filename: 'huge.jpg',
        contentType: 'image/jpeg',
      });
    expect(sizeRes.status).toBe(413);
    expect(fs.readdirSync(tempUploadDir)).toHaveLength(0);
  });

  it('enforces upload ownership/state and image visibility permissions', async () => {
    const editor = await createUserWithToken({ role: 'editor', email: 'ed@example.com' });
    const rep1 = await createUserWithToken({ role: 'reporter', email: 'r1@example.com' });
    const rep2 = await createUserWithToken({ role: 'reporter', email: 'r2@example.com' });
    const reader = await createUserWithToken({ role: 'reader', email: 'rd@example.com' });
    const section = await Section.create({ name: 'World', slug: 'world' });
    const id = await createDraftArticle(rep1.token, section._id.toString());

    // rep2 & reader cannot upload
    for (const actor of [rep2, reader]) {
      const blocked = await request(app)
        .put(`/api/articles/${id}/image`)
        .set('Authorization', `Bearer ${actor.token}`)
        .attach('image', VALID_PNG, { filename: 'x.png', contentType: 'image/png' });
      expect(blocked.status).toBe(403);
    }
    expect(fs.readdirSync(tempUploadDir)).toHaveLength(0);

    // editor CAN upload/replace image on rep1's article
    const edUp = await request(app)
      .put(`/api/articles/${id}/image`)
      .set('Authorization', `Bearer ${editor.token}`)
      .attach('image', VALID_JPEG, { filename: 'ed.jpg', contentType: 'image/jpeg' });
    expect(edUp.status).toBe(200);

    // rep1 uploads image while in draft
    const up = await request(app)
      .put(`/api/articles/${id}/image`)
      .set('Authorization', `Bearer ${rep1.token}`)
      .attach('image', VALID_PNG, { filename: 'ok.png', contentType: 'image/png' });
    expect(up.status).toBe(200);

    // Draft image: guest, reader, rep2 -> 404; rep1 & editor -> 200
    for (const headers of [
      {},
      { Authorization: `Bearer ${reader.token}` },
      { Authorization: `Bearer ${rep2.token}` },
    ]) {
      expect((await request(app).get(`/api/articles/${id}/image`).set(headers)).status).toBe(404);
    }
    for (const actor of [rep1, editor]) {
      const imgRes = await request(app)
        .get(`/api/articles/${id}/image`)
        .set('Authorization', `Bearer ${actor.token}`);
      expect(imgRes.status).toBe(200);
      expect(imgRes.headers['content-type']).toBe('image/png');
    }

    // Submit & publish -> cannot replace image (409), guest/reader can now view image (200)
    await request(app)
      .post(`/api/articles/${id}/submit`)
      .set('Authorization', `Bearer ${rep1.token}`);
    expect(
      (
        await request(app)
          .put(`/api/articles/${id}/image`)
          .set('Authorization', `Bearer ${rep1.token}`)
          .attach('image', VALID_JPEG, { filename: 'new.jpg', contentType: 'image/jpeg' })
      ).status
    ).toBe(409);

    await request(app)
      .post(`/api/articles/${id}/publish`)
      .set('Authorization', `Bearer ${editor.token}`);
    expect(
      (
        await request(app)
          .put(`/api/articles/${id}/image`)
          .set('Authorization', `Bearer ${rep1.token}`)
          .attach('image', VALID_JPEG, { filename: 'new.jpg', contentType: 'image/jpeg' })
      ).status
    ).toBe(409);

    expect((await request(app).get(`/api/articles/${id}/image`)).status).toBe(200);
    expect(
      (
        await request(app)
          .get(`/api/articles/${id}/image`)
          .set('Authorization', `Bearer ${reader.token}`)
      ).status
    ).toBe(200);
  });

  it('creates exactly one new revision on image upload and one more on re-upload', async () => {
    const rep = await createUserWithToken({ role: 'reporter' });
    const section = await Section.create({ name: 'Media', slug: 'media' });
    const id = await createDraftArticle(rep.token, section._id.toString());

    const initialRevs = await request(app)
      .get(`/api/articles/${id}/revisions`)
      .set('Authorization', `Bearer ${rep.token}`);
    expect(initialRevs.status).toBe(200);
    expect(initialRevs.body.data).toHaveLength(1);
    expect(initialRevs.body.data[0].version).toBe(1);

    const firstUpload = await request(app)
      .put(`/api/articles/${id}/image`)
      .set('Authorization', `Bearer ${rep.token}`)
      .attach('image', VALID_PNG, { filename: 'first.png', contentType: 'image/png' });
    expect(firstUpload.status).toBe(200);
    expect(firstUpload.body.article.currentVersion).toBe(2);

    const afterFirstRevs = await request(app)
      .get(`/api/articles/${id}/revisions`)
      .set('Authorization', `Bearer ${rep.token}`);
    expect(afterFirstRevs.status).toBe(200);
    expect(afterFirstRevs.body.data).toHaveLength(2);
    expect(afterFirstRevs.body.data[0].version).toBe(2);
    expect(afterFirstRevs.body.data[0].image.filename).toBe(firstUpload.body.article.image.filename);

    const secondUpload = await request(app)
      .put(`/api/articles/${id}/image`)
      .set('Authorization', `Bearer ${rep.token}`)
      .attach('image', VALID_JPEG, { filename: 'second.jpg', contentType: 'image/jpeg' });
    expect(secondUpload.status).toBe(200);
    expect(secondUpload.body.article.currentVersion).toBe(3);

    const afterSecondRevs = await request(app)
      .get(`/api/articles/${id}/revisions`)
      .set('Authorization', `Bearer ${rep.token}`);
    expect(afterSecondRevs.status).toBe(200);
    expect(afterSecondRevs.body.data).toHaveLength(3);
    expect(afterSecondRevs.body.data[0].version).toBe(3);
    expect(afterSecondRevs.body.data[0].image.filename).toBe(secondUpload.body.article.image.filename);
    expect(afterSecondRevs.body.data[1].image.filename).toBe(firstUpload.body.article.image.filename);
  });
});
