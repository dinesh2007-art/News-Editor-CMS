const request = require('supertest');
const createApp = require('../server/app');
const { Article } = require('../server/models/Article');
const { connectTestDB, clearTestDB, disconnectTestDB } = require('./helpers/testDb');
const { createUserWithToken } = require('./helpers/authHelper');

const app = createApp();

beforeAll(async () => {
  await connectTestDB();
});

afterEach(async () => {
  await clearTestDB();
});

afterAll(async () => {
  await disconnectTestDB();
});

describe('Sections & Tags', () => {
  describe('Sections', () => {
    it('allows only editors to create, update, and delete sections', async () => {
      const editor = await createUserWithToken({ role: 'editor' });
      const reporter = await createUserWithToken({ role: 'reporter' });
      const reader = await createUserWithToken({ role: 'reader' });

      // Guest -> 401
      expect((await request(app).post('/api/sections').send({ name: 'World' })).status).toBe(401);

      // Reader & Reporter -> 403
      for (const actor of [reader, reporter]) {
        expect(
          (
            await request(app)
              .post('/api/sections')
              .set('Authorization', `Bearer ${actor.token}`)
              .send({ name: 'World' })
          ).status
        ).toBe(403);
      }

      // Editor creates -> 201
      const createRes = await request(app)
        .post('/api/sections')
        .set('Authorization', `Bearer ${editor.token}`)
        .send({ name: 'World News', description: 'Global coverage' });
      expect(createRes.status).toBe(201);
      expect(createRes.body.section.slug).toBe('world-news');

      const sectionId = createRes.body.section._id;

      // Duplicate -> 409
      const dupRes = await request(app)
        .post('/api/sections')
        .set('Authorization', `Bearer ${editor.token}`)
        .send({ name: 'World News' });
      expect(dupRes.status).toBe(409);

      // Public read -> 200
      const listRes = await request(app).get('/api/sections');
      expect(listRes.status).toBe(200);
      expect(listRes.body.data).toHaveLength(1);

      const getRes = await request(app).get(`/api/sections/${sectionId}`);
      expect(getRes.status).toBe(200);
      expect(getRes.body.section.name).toBe('World News');

      // Reporter & Reader cannot update or delete -> 403
      for (const actor of [reader, reporter]) {
        expect(
          (
            await request(app)
              .patch(`/api/sections/${sectionId}`)
              .set('Authorization', `Bearer ${actor.token}`)
              .send({ name: 'Hacked' })
          ).status
        ).toBe(403);
        expect(
          (
            await request(app)
              .delete(`/api/sections/${sectionId}`)
              .set('Authorization', `Bearer ${actor.token}`)
          ).status
        ).toBe(403);
      }

      // Editor updates -> 200
      const patchRes = await request(app)
        .patch(`/api/sections/${sectionId}`)
        .set('Authorization', `Bearer ${editor.token}`)
        .send({ name: 'International' });
      expect(patchRes.status).toBe(200);
      expect(patchRes.body.section.slug).toBe('international');

      // Editor deletes -> 204
      const delRes = await request(app)
        .delete(`/api/sections/${sectionId}`)
        .set('Authorization', `Bearer ${editor.token}`);
      expect(delRes.status).toBe(204);

      expect((await request(app).get(`/api/sections/${sectionId}`)).status).toBe(404);
    });

    it('validates section id and empty patch payload', async () => {
      const editor = await createUserWithToken({ role: 'editor' });
      expect((await request(app).get('/api/sections/not-an-id')).status).toBe(400);

      const created = await request(app)
        .post('/api/sections')
        .set('Authorization', `Bearer ${editor.token}`)
        .send({ name: 'Tech' });
      const badPatch = await request(app)
        .patch(`/api/sections/${created.body.section._id}`)
        .set('Authorization', `Bearer ${editor.token}`)
        .send({});
      expect(badPatch.status).toBe(400);
    });
  });

  describe('Tags', () => {
    it('allows only editors to create, update, and delete tags', async () => {
      const editor = await createUserWithToken({ role: 'editor' });
      const reporter = await createUserWithToken({ role: 'reporter' });
      const reader = await createUserWithToken({ role: 'reader' });

      expect((await request(app).post('/api/tags').send({ name: 'Climate' })).status).toBe(401);

      for (const actor of [reader, reporter]) {
        expect(
          (
            await request(app)
              .post('/api/tags')
              .set('Authorization', `Bearer ${actor.token}`)
              .send({ name: 'Climate' })
          ).status
        ).toBe(403);
      }

      const createRes = await request(app)
        .post('/api/tags')
        .set('Authorization', `Bearer ${editor.token}`)
        .send({ name: 'Breaking News' });
      expect(createRes.status).toBe(201);
      expect(createRes.body.tag.slug).toBe('breaking-news');

      const tagId = createRes.body.tag._id;

      // Duplicate -> 409
      const dupRes = await request(app)
        .post('/api/tags')
        .set('Authorization', `Bearer ${editor.token}`)
        .send({ name: 'Breaking News' });
      expect(dupRes.status).toBe(409);

      // Public read -> 200
      const listRes = await request(app).get('/api/tags');
      expect(listRes.status).toBe(200);
      expect(listRes.body.data).toHaveLength(1);

      const getRes = await request(app).get(`/api/tags/${tagId}`);
      expect(getRes.status).toBe(200);

      // Editor update & delete
      const patchRes = await request(app)
        .patch(`/api/tags/${tagId}`)
        .set('Authorization', `Bearer ${editor.token}`)
        .send({ name: 'Urgent' });
      expect(patchRes.status).toBe(200);
      expect(patchRes.body.tag.slug).toBe('urgent');

      const delRes = await request(app)
        .delete(`/api/tags/${tagId}`)
        .set('Authorization', `Bearer ${editor.token}`);
      expect(delRes.status).toBe(204);

      expect((await request(app).get(`/api/tags/${tagId}`)).status).toBe(404);
    });

    it('blocks deleting sections and tags referenced by articles (409), allows once unreferenced (204)', async () => {
      const editor = await createUserWithToken({ role: 'editor' });
      const rep = await createUserWithToken({ role: 'reporter' });

      const secRes = await request(app)
        .post('/api/sections')
        .set('Authorization', `Bearer ${editor.token}`)
        .send({ name: 'Business' });
      const tagRes = await request(app)
        .post('/api/tags')
        .set('Authorization', `Bearer ${editor.token}`)
        .send({ name: 'Markets' });

      const sectionId = secRes.body.section._id;
      const tagId = tagRes.body.tag._id;

      const article = await Article.create({
        headline: 'Market Update',
        body: 'Stocks rose today.',
        section: sectionId,
        tags: [tagId],
        author: rep.user._id,
        status: 'draft',
      });

      // Blocked while referenced -> 409
      expect(
        (
          await request(app)
            .delete(`/api/sections/${sectionId}`)
            .set('Authorization', `Bearer ${editor.token}`)
        ).status
      ).toBe(409);
      expect(
        (
          await request(app)
            .delete(`/api/tags/${tagId}`)
            .set('Authorization', `Bearer ${editor.token}`)
        ).status
      ).toBe(409);

      // Remove article -> now deletes succeed with 204
      await Article.findByIdAndDelete(article._id);

      expect(
        (
          await request(app)
            .delete(`/api/sections/${sectionId}`)
            .set('Authorization', `Bearer ${editor.token}`)
        ).status
      ).toBe(204);
      expect(
        (
          await request(app)
            .delete(`/api/tags/${tagId}`)
            .set('Authorization', `Bearer ${editor.token}`)
        ).status
      ).toBe(204);
    });
  });
});
