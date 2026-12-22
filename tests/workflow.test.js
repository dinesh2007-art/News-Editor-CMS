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

async function setupFixtures() {
  const editor = await createUserWithToken({ role: 'editor', email: 'ed@example.com' });
  const rep1 = await createUserWithToken({ role: 'reporter', email: 'r1@example.com' });
  const rep2 = await createUserWithToken({ role: 'reporter', email: 'r2@example.com' });
  const reader = await createUserWithToken({ role: 'reader', email: 'rd@example.com' });
  const section = await Section.create({ name: 'Local', slug: 'local' });
  return { editor, rep1, rep2, reader, section };
}

describe('Editorial Workflow & Role Matrix', () => {
  it('completes draft -> submitted -> returned -> submitted -> published with revisions', async () => {
    const { editor, rep1, section } = await setupFixtures();

    const created = await request(app)
      .post('/api/articles')
      .set('Authorization', `Bearer ${rep1.token}`)
      .send({ headline: 'First Draft', body: 'Initial body', section: section._id.toString() });
    expect(created.status).toBe(201);
    expect(created.body.article.status).toBe('draft');
    const id = created.body.article._id;

    // Submit
    const sub1 = await request(app)
      .post(`/api/articles/${id}/submit`)
      .set('Authorization', `Bearer ${rep1.token}`);
    expect(sub1.status).toBe(200);
    expect(sub1.body.article.status).toBe('submitted');

    // Editor returns WITHOUT note -> 400
    const badReturn = await request(app)
      .post(`/api/articles/${id}/return`)
      .set('Authorization', `Bearer ${editor.token}`)
      .send({ note: '   ' });
    expect(badReturn.status).toBe(400);

    // Editor returns WITH note -> 200
    const ret = await request(app)
      .post(`/api/articles/${id}/return`)
      .set('Authorization', `Bearer ${editor.token}`)
      .send({ note: 'Add source quotes' });
    expect(ret.status).toBe(200);
    expect(ret.body.article.status).toBe('returned');
    expect(ret.body.article.returnNote).toBe('Add source quotes');

    // Reporter edits in returned state -> 200 and saves revision v2
    const edit = await request(app)
      .patch(`/api/articles/${id}`)
      .set('Authorization', `Bearer ${rep1.token}`)
      .send({ body: 'Updated body with quotes' });
    expect(edit.status).toBe(200);
    expect(edit.body.article.currentVersion).toBe(2);

    // Re-submit
    const sub2 = await request(app)
      .post(`/api/articles/${id}/submit`)
      .set('Authorization', `Bearer ${rep1.token}`);
    expect(sub2.status).toBe(200);
    expect(sub2.body.article.status).toBe('submitted');

    // Publish
    const pub = await request(app)
      .post(`/api/articles/${id}/publish`)
      .set('Authorization', `Bearer ${editor.token}`);
    expect(pub.status).toBe(200);
    expect(pub.body.article.status).toBe('published');
    expect(pub.body.article.publishedAt).toBeTruthy();
    expect(pub.body.article.returnNote).toBeNull();
  });

  it('rejects all invalid workflow transitions with 409', async () => {
    const { editor, rep1, section } = await setupFixtures();

    const created = await request(app)
      .post('/api/articles')
      .set('Authorization', `Bearer ${rep1.token}`)
      .send({ headline: 'Test', body: 'Body', section: section._id.toString() });
    const id = created.body.article._id;

    // From DRAFT: cannot publish or return
    expect(
      (
        await request(app)
          .post(`/api/articles/${id}/publish`)
          .set('Authorization', `Bearer ${editor.token}`)
      ).status
    ).toBe(409);
    expect(
      (
        await request(app)
          .post(`/api/articles/${id}/return`)
          .set('Authorization', `Bearer ${editor.token}`)
          .send({ note: 'Cannot return draft' })
      ).status
    ).toBe(409);

    // Move to SUBMITTED
    await request(app)
      .post(`/api/articles/${id}/submit`)
      .set('Authorization', `Bearer ${rep1.token}`);

    // From SUBMITTED: cannot edit or submit again
    expect(
      (
        await request(app)
          .patch(`/api/articles/${id}`)
          .set('Authorization', `Bearer ${rep1.token}`)
          .send({ headline: 'Blocked edit' })
      ).status
    ).toBe(409);
    expect(
      (
        await request(app)
          .post(`/api/articles/${id}/submit`)
          .set('Authorization', `Bearer ${rep1.token}`)
      ).status
    ).toBe(409);

    // Move to RETURNED
    await request(app)
      .post(`/api/articles/${id}/return`)
      .set('Authorization', `Bearer ${editor.token}`)
      .send({ note: 'Fix intro' });

    // From RETURNED: cannot publish or return again
    expect(
      (
        await request(app)
          .post(`/api/articles/${id}/publish`)
          .set('Authorization', `Bearer ${editor.token}`)
      ).status
    ).toBe(409);
    expect(
      (
        await request(app)
          .post(`/api/articles/${id}/return`)
          .set('Authorization', `Bearer ${editor.token}`)
          .send({ note: 'Return again' })
      ).status
    ).toBe(409);

    // Move RETURNED -> SUBMITTED -> PUBLISHED
    await request(app)
      .post(`/api/articles/${id}/submit`)
      .set('Authorization', `Bearer ${rep1.token}`);
    await request(app)
      .post(`/api/articles/${id}/publish`)
      .set('Authorization', `Bearer ${editor.token}`);

    // From PUBLISHED: cannot edit, submit, publish, or return
    expect(
      (
        await request(app)
          .patch(`/api/articles/${id}`)
          .set('Authorization', `Bearer ${rep1.token}`)
          .send({ headline: 'Direct edit on published' })
      ).status
    ).toBe(409);
    expect(
      (
        await request(app)
          .post(`/api/articles/${id}/submit`)
          .set('Authorization', `Bearer ${rep1.token}`)
      ).status
    ).toBe(409);
    expect(
      (
        await request(app)
          .post(`/api/articles/${id}/publish`)
          .set('Authorization', `Bearer ${editor.token}`)
      ).status
    ).toBe(409);
    expect(
      (
        await request(app)
          .post(`/api/articles/${id}/return`)
          .set('Authorization', `Bearer ${editor.token}`)
          .send({ note: 'Unpublish' })
      ).status
    ).toBe(409);
  });

  it('enforces role and ownership permissions on every workflow endpoint', async () => {
    const { editor, rep1, rep2, reader, section } = await setupFixtures();

    // Only reporters can create articles
    expect(
      (await request(app).post('/api/articles').send({ headline: 'X', body: 'Y', section: section._id })).status
    ).toBe(401);
    for (const actor of [reader, editor]) {
      expect(
        (
          await request(app)
            .post('/api/articles')
            .set('Authorization', `Bearer ${actor.token}`)
            .send({ headline: 'X', body: 'Y', section: section._id.toString() })
        ).status
      ).toBe(403);
    }

    // rep1 creates article
    const created = await request(app)
      .post('/api/articles')
      .set('Authorization', `Bearer ${rep1.token}`)
      .send({ headline: 'Owned by rep1', body: 'Body', section: section._id.toString() });
    const id = created.body.article._id;

    // rep2, reader, editor cannot edit or submit rep1's article
    for (const actor of [rep2, reader, editor]) {
      expect(
        (
          await request(app)
            .patch(`/api/articles/${id}`)
            .set('Authorization', `Bearer ${actor.token}`)
            .send({ headline: 'Tampered' })
        ).status
      ).toBe(403);
      expect(
        (
          await request(app)
            .post(`/api/articles/${id}/submit`)
            .set('Authorization', `Bearer ${actor.token}`)
        ).status
      ).toBe(403);
    }

    // rep1 submits
    await request(app)
      .post(`/api/articles/${id}/submit`)
      .set('Authorization', `Bearer ${rep1.token}`);

    // Guest -> 401 on publish/return; reporters & reader -> 403
    expect((await request(app).post(`/api/articles/${id}/publish`)).status).toBe(401);
    expect(
      (await request(app).post(`/api/articles/${id}/return`).send({ note: 'Note' })).status
    ).toBe(401);

    for (const actor of [rep1, rep2, reader]) {
      expect(
        (
          await request(app)
            .post(`/api/articles/${id}/publish`)
            .set('Authorization', `Bearer ${actor.token}`)
        ).status
      ).toBe(403);
      expect(
        (
          await request(app)
            .post(`/api/articles/${id}/return`)
            .set('Authorization', `Bearer ${actor.token}`)
            .send({ note: 'Not allowed' })
        ).status
      ).toBe(403);
    }
  });

  it('handles concurrent publish requests atomically so only one editor succeeds', async () => {
    const { editor, rep1, section } = await setupFixtures();
    const editor2 = await createUserWithToken({ role: 'editor', email: 'ed2@example.com' });

    const created = await request(app)
      .post('/api/articles')
      .set('Authorization', `Bearer ${rep1.token}`)
      .send({ headline: 'Race Story', body: 'Body', section: section._id.toString() });
    const id = created.body.article._id;

    await request(app)
      .post(`/api/articles/${id}/submit`)
      .set('Authorization', `Bearer ${rep1.token}`);

    const [res1, res2] = await Promise.all([
      request(app)
        .post(`/api/articles/${id}/publish`)
        .set('Authorization', `Bearer ${editor.token}`),
      request(app)
        .post(`/api/articles/${id}/publish`)
        .set('Authorization', `Bearer ${editor2.token}`),
    ]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([200, 409]);
  });
});
