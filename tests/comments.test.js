const request = require('supertest');
const createApp = require('../server/app');
const Section = require('../server/models/Section');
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

describe('Article Comments', () => {
  it('blocks comments on unpublished articles and allows logged-in users to comment on published ones', async () => {
    const editor = await createUserWithToken({ role: 'editor', email: 'ed@example.com' });
    const rep1 = await createUserWithToken({ role: 'reporter', email: 'r1@example.com' });
    const rep2 = await createUserWithToken({ role: 'reporter', email: 'r2@example.com' });
    const reader = await createUserWithToken({ role: 'reader', email: 'rd@example.com' });
    const section = await Section.create({ name: 'Opinion', slug: 'opinion' });

    const created = await request(app)
      .post('/api/articles')
      .set('Authorization', `Bearer ${rep1.token}`)
      .send({ headline: 'Draft Story', body: 'Content', section: section._id.toString() });
    const id = created.body.article._id;

    // Guest cannot comment -> 401
    expect(
      (await request(app).post(`/api/articles/${id}/comments`).send({ body: 'Hi' })).status
    ).toBe(401);

    // Unpublished article: guest/reader/rep2 get 404 on GET & POST comments
    for (const headers of [
      {},
      { Authorization: `Bearer ${reader.token}` },
      { Authorization: `Bearer ${rep2.token}` },
    ]) {
      expect((await request(app).get(`/api/articles/${id}/comments`).set(headers)).status).toBe(404);
    }
    for (const actor of [reader, rep2]) {
      expect(
        (
          await request(app)
            .post(`/api/articles/${id}/comments`)
            .set('Authorization', `Bearer ${actor.token}`)
            .send({ body: 'Should fail' })
        ).status
      ).toBe(404);
    }

    // Owner reporter & editor get 409 on unpublished article comments
    for (const actor of [rep1, editor]) {
      expect(
        (
          await request(app)
            .post(`/api/articles/${id}/comments`)
            .set('Authorization', `Bearer ${actor.token}`)
            .send({ body: 'Too early' })
        ).status
      ).toBe(409);
      expect(
        (
          await request(app)
            .get(`/api/articles/${id}/comments`)
            .set('Authorization', `Bearer ${actor.token}`)
        ).status
      ).toBe(409);
    }

    // Publish article
    await request(app)
      .post(`/api/articles/${id}/submit`)
      .set('Authorization', `Bearer ${rep1.token}`);
    await request(app)
      .post(`/api/articles/${id}/publish`)
      .set('Authorization', `Bearer ${editor.token}`);

    // Validation -> 400
    expect(
      (
        await request(app)
          .post(`/api/articles/${id}/comments`)
          .set('Authorization', `Bearer ${reader.token}`)
          .send({ body: '   ' })
      ).status
    ).toBe(400);

    // Guest still cannot post -> 401
    expect(
      (await request(app).post(`/api/articles/${id}/comments`).send({ body: 'Anon' })).status
    ).toBe(401);

    // All logged-in roles can comment on published article -> 201
    for (const [idx, actor] of [reader, rep2, editor].entries()) {
      const postRes = await request(app)
        .post(`/api/articles/${id}/comments`)
        .set('Authorization', `Bearer ${actor.token}`)
        .send({ body: `Comment #${idx + 1}` });
      expect(postRes.status).toBe(201);
      expect(postRes.body.comment.author.role).toBe(actor.user.role);
    }

    // Guest can read published comments with pagination
    const listRes = await request(app).get(`/api/articles/${id}/comments`).query({ page: 1, limit: 2 });
    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(2);
    expect(listRes.body.pagination).toEqual({
      page: 1,
      limit: 2,
      total: 3,
      totalPages: 2,
    });
  });
});
