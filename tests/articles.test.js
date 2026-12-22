const request = require('supertest');
const createApp = require('../server/app');
const Section = require('../server/models/Section');
const Tag = require('../server/models/Tag');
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

async function seedTaxonomy() {
  const politics = await Section.create({ name: 'Politics', slug: 'politics' });
  const sports = await Section.create({ name: 'Sports', slug: 'sports' });
  const tagElection = await Tag.create({ name: 'Election', slug: 'election' });
  const tagFinals = await Tag.create({ name: 'Finals', slug: 'finals' });
  return { politics, sports, tagElection, tagFinals };
}

describe('Articles Query, Visibility, Revisions & Views', () => {
  it('supports search (regex-escaped), filters, date range, sort, and pagination', async () => {
    const rep1 = await createUserWithToken({ role: 'reporter', email: 'r1@example.com' });
    const rep2 = await createUserWithToken({ role: 'reporter', email: 'r2@example.com' });
    const { politics, sports, tagElection, tagFinals } = await seedTaxonomy();

    await Article.create([
      {
        headline: 'Election 2026 (live)+',
        body: 'Special regex chars like .*+?^${}()|[]\\ inside text',
        section: politics._id,
        tags: [tagElection._id],
        author: rep1.user._id,
        status: 'published',
        publishedAt: new Date('2026-01-10T10:00:00Z'),
        views: 50,
      },
      {
        headline: 'City Finals Preview',
        body: 'Championship match kicks off tonight',
        section: sports._id,
        tags: [tagFinals._id],
        author: rep2.user._id,
        status: 'published',
        publishedAt: new Date('2026-01-20T10:00:00Z'),
        views: 200,
      },
      {
        headline: 'Budget Debate Update',
        body: 'Lawmakers continue budget talks',
        section: politics._id,
        tags: [tagElection._id],
        author: rep1.user._id,
        status: 'published',
        publishedAt: new Date('2026-01-15T10:00:00Z'),
        views: 10,
      },
      {
        headline: 'Unpublished Draft Election Note',
        body: 'Should not appear to guests or readers',
        section: politics._id,
        tags: [tagElection._id],
        author: rep1.user._id,
        status: 'draft',
      },
    ]);

    // Guest sees only 3 published articles
    const allPub = await request(app).get('/api/articles');
    expect(allPub.status).toBe(200);
    expect(allPub.body.data).toHaveLength(3);
    expect(allPub.body.pagination.total).toBe(3);

    // Escaped regex search matches literal special characters safely
    const regexRes = await request(app).get('/api/articles').query({ q: '(live)+' });
    expect(regexRes.status).toBe(200);
    expect(regexRes.body.data).toHaveLength(1);
    expect(regexRes.body.data[0].headline).toBe('Election 2026 (live)+');

    // Invalid regex syntax as query does not crash or match everything
    const specialRes = await request(app).get('/api/articles').query({ q: '.*+?^${}()|[]\\' });
    expect(specialRes.status).toBe(200);
    expect(specialRes.body.data).toHaveLength(1);

    // Filter by section slug
    const secRes = await request(app).get('/api/articles').query({ section: 'sports' });
    expect(secRes.body.data).toHaveLength(1);
    expect(secRes.body.data[0].headline).toBe('City Finals Preview');

    // Filter by tag id
    const tagRes = await request(app)
      .get('/api/articles')
      .query({ tag: tagElection._id.toString() });
    expect(tagRes.body.data).toHaveLength(2);

    // Filter by author
    const authorRes = await request(app)
      .get('/api/articles')
      .query({ author: rep2.user._id.toString() });
    expect(authorRes.body.data).toHaveLength(1);

    // Date range on publishedAt
    const dateRes = await request(app).get('/api/articles').query({
      publishedFrom: '2026-01-12T00:00:00Z',
      publishedTo: '2026-01-25T00:00:00Z',
    });
    expect(dateRes.body.data).toHaveLength(2);

    // Sort by views desc
    const viewsDesc = await request(app)
      .get('/api/articles')
      .query({ sort: 'views', order: 'desc' });
    expect(viewsDesc.body.data.map((a) => a.views)).toEqual([200, 50, 10]);

    // Sort by publishedAt asc + pagination
    const paged = await request(app)
      .get('/api/articles')
      .query({ sort: 'publishedAt', order: 'asc', page: 2, limit: 1 });
    expect(paged.body.data).toHaveLength(1);
    expect(paged.body.data[0].headline).toBe('Budget Debate Update');
    expect(paged.body.pagination).toEqual({
      page: 2,
      limit: 1,
      total: 3,
      totalPages: 3,
    });

    // Invalid query parameters -> 400
    expect((await request(app).get('/api/articles').query({ sort: 'headline' })).status).toBe(400);
    expect((await request(app).get('/api/articles').query({ author: 'bad-id' })).status).toBe(400);
    expect((await request(app).get('/api/articles').query({ page: 0 })).status).toBe(400);
    expect((await request(app).get('/api/articles').query({ limit: 500 })).status).toBe(400);
    expect(
      (
        await request(app).get('/api/articles').query({
          publishedFrom: '2026-02-01',
          publishedTo: '2026-01-01',
        })
      ).status
    ).toBe(400);
    expect(
      (await request(app).get('/api/articles').query({ publishedFrom: 'not-a-date' })).status
    ).toBe(400);
  });

  it('scopes visibility by role on list and single fetch, and increments views only for published', async () => {
    const editor = await createUserWithToken({ role: 'editor' });
    const rep1 = await createUserWithToken({ role: 'reporter', email: 'r1@example.com' });
    const rep2 = await createUserWithToken({ role: 'reporter', email: 'r2@example.com' });
    const reader = await createUserWithToken({ role: 'reader' });
    const { politics } = await seedTaxonomy();

    const draftRes = await request(app)
      .post('/api/articles')
      .set('Authorization', `Bearer ${rep1.token}`)
      .send({
        headline: 'Rep1 Draft',
        body: 'Secret draft body',
        section: politics._id.toString(),
      });
    const draftId = draftRes.body.article._id;

    // Guest, reader, rep2 cannot see draft in list or single fetch
    for (const headers of [
      {},
      { Authorization: `Bearer ${reader.token}` },
      { Authorization: `Bearer ${rep2.token}` },
    ]) {
      const list = await request(app).get('/api/articles').set(headers);
      expect(list.body.data).toHaveLength(0);

      const single = await request(app).get(`/api/articles/${draftId}`).set(headers);
      expect(single.status).toBe(404);
    }

    // rep1 and editor CAN see draft and views stay 0
    for (const actor of [rep1, editor]) {
      const list = await request(app)
        .get('/api/articles')
        .set('Authorization', `Bearer ${actor.token}`);
      expect(list.body.data).toHaveLength(1);

      const single = await request(app)
        .get(`/api/articles/${draftId}`)
        .set('Authorization', `Bearer ${actor.token}`);
      expect(single.status).toBe(200);
      expect(single.body.article.views).toBe(0);
    }

    // Submit & publish -> fetching increments views
    await request(app)
      .post(`/api/articles/${draftId}/submit`)
      .set('Authorization', `Bearer ${rep1.token}`);
    await request(app)
      .post(`/api/articles/${draftId}/publish`)
      .set('Authorization', `Bearer ${editor.token}`);

    const view1 = await request(app).get(`/api/articles/${draftId}`);
    expect(view1.status).toBe(200);
    expect(view1.body.article.views).toBe(1);

    // Same guest fetching again does NOT increment views
    const view1Repeat = await request(app).get(`/api/articles/${draftId}`);
    expect(view1Repeat.body.article.views).toBe(1);

    // Unique logged-in reader increments views to 2
    const view2 = await request(app)
      .get(`/api/articles/${draftId}`)
      .set('Authorization', `Bearer ${reader.token}`);
    expect(view2.body.article.views).toBe(2);

    // Same reader fetching again does NOT increment views
    const view2Repeat = await request(app)
      .get(`/api/articles/${draftId}`)
      .set('Authorization', `Bearer ${reader.token}`);
    expect(view2Repeat.body.article.views).toBe(2);

    // Another unique user increments views to 3
    const view3 = await request(app)
      .get(`/api/articles/${draftId}`)
      .set('Authorization', `Bearer ${rep2.token}`);
    expect(view3.body.article.views).toBe(3);

    // Unpublished article views stay unaffected and unique per article
    const otherDraft = await request(app)
      .post('/api/articles')
      .set('Authorization', `Bearer ${rep1.token}`)
      .send({ headline: 'Second', body: 'Body 2', section: politics._id.toString() });
    const otherId = otherDraft.body.article._id;
    await request(app)
      .post(`/api/articles/${otherId}/submit`)
      .set('Authorization', `Bearer ${rep1.token}`);
    await request(app)
      .post(`/api/articles/${otherId}/publish`)
      .set('Authorization', `Bearer ${editor.token}`);
    const otherView = await request(app)
      .get(`/api/articles/${otherId}`)
      .set('Authorization', `Bearer ${reader.token}`);
    expect(otherView.body.article.views).toBe(1);
  });

  it('saves a revision on create and on every content edit, with strict access control', async () => {
    const editor = await createUserWithToken({ role: 'editor' });
    const rep1 = await createUserWithToken({ role: 'reporter', email: 'r1@example.com' });
    const rep2 = await createUserWithToken({ role: 'reporter', email: 'r2@example.com' });
    const reader = await createUserWithToken({ role: 'reader' });
    const { politics, sports } = await seedTaxonomy();

    const created = await request(app)
      .post('/api/articles')
      .set('Authorization', `Bearer ${rep1.token}`)
      .send({
        headline: 'Headline v1',
        body: 'Body v1',
        section: politics._id.toString(),
      });
    expect(created.status).toBe(201);
    const id = created.body.article._id;

    await request(app)
      .patch(`/api/articles/${id}`)
      .set('Authorization', `Bearer ${rep1.token}`)
      .send({ headline: 'Headline v2', section: sports._id.toString() });

    // Guest -> 401, reader & rep2 -> 403
    expect((await request(app).get(`/api/articles/${id}/revisions`)).status).toBe(401);
    expect(
      (
        await request(app)
          .get(`/api/articles/${id}/revisions`)
          .set('Authorization', `Bearer ${reader.token}`)
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .get(`/api/articles/${id}/revisions`)
          .set('Authorization', `Bearer ${rep2.token}`)
      ).status
    ).toBe(403);

    // Owner reporter & editor -> 200 with both versions
    for (const actor of [rep1, editor]) {
      const revs = await request(app)
        .get(`/api/articles/${id}/revisions`)
        .set('Authorization', `Bearer ${actor.token}`);
      expect(revs.status).toBe(200);
      expect(revs.body.data).toHaveLength(2);
      expect(revs.body.data[0].version).toBe(2);
      expect(revs.body.data[0].headline).toBe('Headline v2');
      expect(revs.body.data[1].version).toBe(1);
      expect(revs.body.data[1].headline).toBe('Headline v1');
    }
  });

  it('does not create a revision on an unchanged PATCH, creates exactly one on a changed PATCH', async () => {
    const rep = await createUserWithToken({ role: 'reporter' });
    const { politics, tagElection, tagFinals } = await seedTaxonomy();

    const created = await request(app)
      .post('/api/articles')
      .set('Authorization', `Bearer ${rep.token}`)
      .send({
        headline: 'Same Headline',
        body: 'Same Body',
        section: politics._id.toString(),
        tags: [tagElection._id.toString(), tagFinals._id.toString()],
      });
    const id = created.body.article._id;
    expect(created.body.article.currentVersion).toBe(1);

    // Unchanged PATCH (including reversed tag order) -> no version bump, no new revision
    const sameRes = await request(app)
      .patch(`/api/articles/${id}`)
      .set('Authorization', `Bearer ${rep.token}`)
      .send({
        headline: 'Same Headline',
        body: 'Same Body',
        section: politics._id.toString(),
        tags: [tagFinals._id.toString(), tagElection._id.toString()],
      });
    expect(sameRes.status).toBe(200);
    expect(sameRes.body.article.currentVersion).toBe(1);

    const revsAfterSame = await request(app)
      .get(`/api/articles/${id}/revisions`)
      .set('Authorization', `Bearer ${rep.token}`);
    expect(revsAfterSame.body.data).toHaveLength(1);

    // Changed PATCH -> bumps to version 2 and saves exactly one new revision
    const changedRes = await request(app)
      .patch(`/api/articles/${id}`)
      .set('Authorization', `Bearer ${rep.token}`)
      .send({ headline: 'Updated Headline' });
    expect(changedRes.status).toBe(200);
    expect(changedRes.body.article.currentVersion).toBe(2);

    const revsAfterChange = await request(app)
      .get(`/api/articles/${id}/revisions`)
      .set('Authorization', `Bearer ${rep.token}`);
    expect(revsAfterChange.body.data).toHaveLength(2);
    expect(revsAfterChange.body.data[0].version).toBe(2);
  });

  it('supports status filter intersected with role visibility and public GET /api/authors', async () => {
    const editor = await createUserWithToken({ role: 'editor', name: 'Editor One', email: 'ed@example.com' });
    const rep1 = await createUserWithToken({ role: 'reporter', name: 'Alice Writer', email: 'a@example.com' });
    const rep2 = await createUserWithToken({ role: 'reporter', name: 'Bob DraftOnly', email: 'b@example.com' });
    const reader = await createUserWithToken({ role: 'reader', name: 'Reader One', email: 'rd@example.com' });
    const { politics } = await seedTaxonomy();

    await Article.create([
      {
        headline: 'Published A',
        body: 'Body A',
        section: politics._id,
        author: rep1.user._id,
        status: 'published',
        publishedAt: new Date('2026-01-10T10:00:00Z'),
      },
      {
        headline: 'Submitted A',
        body: 'Body Sub',
        section: politics._id,
        author: rep1.user._id,
        status: 'submitted',
      },
      {
        headline: 'Draft B',
        body: 'Body Draft',
        section: politics._id,
        author: rep2.user._id,
        status: 'draft',
      },
    ]);

    // Invalid status -> 400
    expect((await request(app).get('/api/articles').query({ status: 'archived' })).status).toBe(400);

    // Guests & readers asking for unpublished statuses still get empty list
    for (const headers of [{}, { Authorization: `Bearer ${reader.token}` }]) {
      const sub = await request(app).get('/api/articles').set(headers).query({ status: 'submitted' });
      expect(sub.status).toBe(200);
      expect(sub.body.data).toHaveLength(0);

      const dr = await request(app).get('/api/articles').set(headers).query({ status: 'draft' });
      expect(dr.status).toBe(200);
      expect(dr.body.data).toHaveLength(0);
    }

    // Editor asking for status=published gets only published; status=submitted gets only submitted
    const edPub = await request(app)
      .get('/api/articles')
      .set('Authorization', `Bearer ${editor.token}`)
      .query({ status: 'published' });
    expect(edPub.body.data.map((a) => a.headline)).toEqual(['Published A']);

    const edSub = await request(app)
      .get('/api/articles')
      .set('Authorization', `Bearer ${editor.token}`)
      .query({ status: 'submitted' });
    expect(edSub.body.data.map((a) => a.headline)).toEqual(['Submitted A']);

    // Reporter asking for status=draft cannot see rep2's draft
    const rep1Draft = await request(app)
      .get('/api/articles')
      .set('Authorization', `Bearer ${rep1.token}`)
      .query({ status: 'draft' });
    expect(rep1Draft.body.data).toHaveLength(0);

    // GET /api/authors lists only authors with published articles and hides email
    const authorsRes = await request(app).get('/api/authors');
    expect(authorsRes.status).toBe(200);
    expect(authorsRes.body.data).toHaveLength(1);
    expect(authorsRes.body.data[0].name).toBe('Alice Writer');
    expect(authorsRes.body.data[0].email).toBeUndefined();
  });

  it('never leaks staff emails to guests or readers, and scopes reporter email to self', async () => {
    const editor = await createUserWithToken({
      role: 'editor',
      name: 'Chief Ed',
      email: 'chief-secret@example.com',
    });
    const rep1 = await createUserWithToken({
      role: 'reporter',
      name: 'Rep One',
      email: 'rep1-secret@example.com',
    });
    const rep2 = await createUserWithToken({
      role: 'reporter',
      name: 'Rep Two',
      email: 'rep2-secret@example.com',
    });
    const reader = await createUserWithToken({
      role: 'reader',
      name: 'Reader One',
      email: 'reader1@example.com',
    });
    const { politics } = await seedTaxonomy();

    const art = await Article.create({
      headline: 'Public Story',
      body: 'Body text',
      section: politics._id,
      author: rep1.user._id,
      reviewedBy: editor.user._id,
      status: 'published',
      publishedAt: new Date('2026-01-10T10:00:00Z'),
    });

    // Guests & readers see NO email anywhere in list or single fetch
    for (const headers of [{}, { Authorization: `Bearer ${reader.token}` }]) {
      const listRes = await request(app).get('/api/articles').set(headers);
      expect(listRes.status).toBe(200);
      expect(listRes.body.data).toHaveLength(1);
      expect(JSON.stringify(listRes.body)).not.toContain('email');
      expect(listRes.body.data[0].author).toEqual({
        _id: rep1.user._id.toString(),
        name: 'Rep One',
      });
      expect(listRes.body.data[0].reviewedBy).toEqual({
        _id: editor.user._id.toString(),
        name: 'Chief Ed',
      });

      const singleRes = await request(app).get(`/api/articles/${art._id}`).set(headers);
      expect(singleRes.status).toBe(200);
      expect(JSON.stringify(singleRes.body)).not.toContain('email');
    }

    // Rep1 sees own email on author, NOT editor's email on reviewedBy
    const rep1Res = await request(app)
      .get(`/api/articles/${art._id}`)
      .set('Authorization', `Bearer ${rep1.token}`);
    expect(rep1Res.body.article.author.email).toBe('rep1-secret@example.com');
    expect(rep1Res.body.article.reviewedBy.email).toBeUndefined();

    // Rep2 sees NO email on rep1's author or editor's reviewedBy
    const rep2Res = await request(app)
      .get(`/api/articles/${art._id}`)
      .set('Authorization', `Bearer ${rep2.token}`);
    expect(rep2Res.body.article.author.email).toBeUndefined();
    expect(rep2Res.body.article.reviewedBy.email).toBeUndefined();

    // Editor sees both emails
    const edRes = await request(app)
      .get(`/api/articles/${art._id}`)
      .set('Authorization', `Bearer ${editor.token}`);
    expect(edRes.body.article.author.email).toBe('rep1-secret@example.com');
    expect(edRes.body.article.reviewedBy.email).toBe('chief-secret@example.com');
  });

  it('treats date-only publishedTo (YYYY-MM-DD) as end of day while preserving full timestamps', async () => {
    const rep = await createUserWithToken({ role: 'reporter', name: 'Date Writer' });
    const { politics } = await seedTaxonomy();

    await Article.create({
      headline: 'Evening Story',
      body: 'Published late in the day',
      section: politics._id,
      author: rep.user._id,
      status: 'published',
      publishedAt: new Date('2026-03-15T18:30:00.000Z'),
    });

    // Date-only publishedTo includes the evening article
    const dateOnlyRes = await request(app)
      .get('/api/articles')
      .query({ publishedTo: '2026-03-15' });
    expect(dateOnlyRes.status).toBe(200);
    expect(dateOnlyRes.body.data.map((a) => a.headline)).toEqual(['Evening Story']);

    // Earlier full timestamp excludes it
    const fullTsRes = await request(app)
      .get('/api/articles')
      .query({ publishedTo: '2026-03-15T12:00:00.000Z' });
    expect(fullTsRes.status).toBe(200);
    expect(fullTsRes.body.data).toHaveLength(0);
  });
});
