const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const config = require('../server/config/env');
const createApp = require('../server/app');
const Section = require('../server/models/Section');
const { Article } = require('../server/models/Article');
const { generateFeedFile } = require('../server/services/feedService');
const { connectTestDB, clearTestDB, disconnectTestDB } = require('./helpers/testDb');
const { createUserWithToken } = require('./helpers/authHelper');

const originalFeedPath = config.feedPath;
let tempFeedDir;
let tempFeedPath;

const app = createApp();

beforeAll(async () => {
  tempFeedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'news-editor-feed-'));
  tempFeedPath = path.join(tempFeedDir, 'feed.xml');
  config.feedPath = tempFeedPath;
  await connectTestDB();
});

afterEach(async () => {
  await clearTestDB();
  if (fs.existsSync(tempFeedPath)) {
    fs.unlinkSync(tempFeedPath);
  }
});

afterAll(async () => {
  config.feedPath = originalFeedPath;
  fs.rmSync(tempFeedDir, { recursive: true, force: true });
  await disconnectTestDB();
});

describe('Streaming RSS XML Feed', () => {
  it('generates valid empty RSS XML when no articles are published', async () => {
    const res = await request(app).get('/api/feed.xml');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('application/rss+xml');
    expect(res.text).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(res.text).toContain('<rss version="2.0">');
    expect(res.text).not.toContain('<item>');
  });

  it('streams only published articles, escapes XML entities, and auto-regenerates on publish', async () => {
    const editor = await createUserWithToken({ role: 'editor', name: 'Ed & Co' });
    const rep = await createUserWithToken({ role: 'reporter', name: 'Alice <Reporter>' });
    const reader = await createUserWithToken({ role: 'reader' });
    const section = await Section.create({ name: 'Tech & Science', slug: 'tech-science' });

    // Create a draft article (must NOT appear in feed)
    await Article.create({
      headline: 'Secret Unpublished Draft',
      body: 'Do not leak this',
      section: section._id,
      author: rep.user._id,
      status: 'draft',
    });

    // Create a submitted article with XML special characters, then publish via API
    const created = await request(app)
      .post('/api/articles')
      .set('Authorization', `Bearer ${rep.token}`)
      .send({
        headline: 'R&D <Breakthrough> "2026" \'Live\'',
        body: 'Compare 1 < 2 & 3 > 2 "quoted" \'single\'',
        section: section._id.toString(),
      });
    const id = created.body.article._id;

    await request(app)
      .post(`/api/articles/${id}/submit`)
      .set('Authorization', `Bearer ${rep.token}`);
    const pub = await request(app)
      .post(`/api/articles/${id}/publish`)
      .set('Authorization', `Bearer ${editor.token}`);
    expect(pub.status).toBe(200);

    // Feed file must have been written to disk
    expect(fs.existsSync(tempFeedPath)).toBe(true);

    const res = await request(app).get('/api/feed.xml');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('application/rss+xml');
    expect(res.text).not.toContain('Secret Unpublished Draft');
    expect(res.text).toContain(
      '<title>R&amp;D &lt;Breakthrough&gt; &quot;2026&quot; &apos;Live&apos;</title>'
    );
    expect(res.text).toContain(
      '<description>Compare 1 &lt; 2 &amp; 3 &gt; 2 &quot;quoted&quot; &apos;single&apos;</description>'
    );
    expect(res.text).toContain('<category>Tech &amp; Science</category>');
    expect(res.text).toContain('<author>Alice &lt;Reporter&gt;</author>');

    // Only editors can manually trigger feed generation
    expect((await request(app).post('/api/feed/generate')).status).toBe(401);
    expect(
      (
        await request(app)
          .post('/api/feed/generate')
          .set('Authorization', `Bearer ${reader.token}`)
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .post('/api/feed/generate')
          .set('Authorization', `Bearer ${rep.token}`)
      ).status
    ).toBe(403);

    const genRes = await request(app)
      .post('/api/feed/generate')
      .set('Authorization', `Bearer ${editor.token}`);
    expect(genRes.status).toBe(200);
    expect(genRes.body.itemCount).toBe(1);
  });

  it('uses cursor streaming directly for multiple published articles', async () => {
    const rep = await createUserWithToken({ role: 'reporter', name: 'Bulk Writer' });
    const section = await Section.create({ name: 'World', slug: 'world' });

    const docs = Array.from({ length: 25 }, (_, i) => ({
      headline: `Story #${i + 1}`,
      body: `Body of story ${i + 1}`,
      section: section._id,
      author: rep.user._id,
      status: i % 5 === 0 ? 'draft' : 'published',
      publishedAt: i % 5 === 0 ? null : new Date(Date.now() - i * 60000),
    }));
    await Article.insertMany(docs);

    const result = await generateFeedFile(tempFeedPath);
    expect(result.itemCount).toBe(20);

    const xml = fs.readFileSync(tempFeedPath, 'utf8');
    expect((xml.match(/<item>/g) || []).length).toBe(20);
  });
});
