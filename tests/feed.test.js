const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const config = require('../server/config/env');
const createApp = require('../server/app');
const Section = require('../server/models/Section');
const { Article } = require('../server/models/Article');
const { generateFeedFile } = require('../server/services/feedService');
const { setOnPublishHook } = require('../server/controllers/articleController');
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
    expect(pub.body.feedUpdated).toBe(true);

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
    expect(res.text).toContain(`<link>${config.siteUrl.replace(/\/$/, '')}/article.html?id=${id}</link>`);
    expect(res.text).toContain(`<guid isPermaLink="true">${config.siteUrl.replace(/\/$/, '')}/article.html?id=${id}</guid>`);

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

  it('strips illegal XML 1.0 control characters and outputs well-formed XML', async () => {
    const rep = await createUserWithToken({ role: 'reporter', name: 'Clean Writer' });
    const section = await Section.create({ name: 'General', slug: 'general' });

    await Article.create({
      headline: 'Clean\u0000Title\u0008Here',
      body: 'Start\u0000Middle\u0008End & <ok>',
      section: section._id,
      author: rep.user._id,
      status: 'published',
      publishedAt: new Date(),
    });

    await generateFeedFile(tempFeedPath);
    const xml = fs.readFileSync(tempFeedPath, 'utf8');

    expect(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/.test(xml)).toBe(false);
    expect(xml).toContain('<title>CleanTitleHere</title>');
    expect(xml).toContain('<description>StartMiddleEnd &amp; &lt;ok&gt;</description>');

    // Verify well-formed XML tag nesting
    const withoutProlog = xml.replace(/<\?xml[^>]*\?>/, '').trim();
    const tagRegex = /<\/?([a-zA-Z0-9:_-]+)(?:\s+[^>]*)?>/g;
    const stack = [];
    let match;
    while ((match = tagRegex.exec(withoutProlog)) !== null) {
      const [full, tagName] = match;
      if (full.startsWith('</')) {
        expect(stack.pop()).toBe(tagName);
      } else if (!full.endsWith('/>')) {
        stack.push(tagName);
      }
    }
    expect(stack).toEqual([]);
  });

  it('handles concurrent feed generations safely with unique temp files', async () => {
    const rep = await createUserWithToken({ role: 'reporter', name: 'Concurrent Writer' });
    const section = await Section.create({ name: 'World', slug: 'world' });

    await Article.insertMany(
      Array.from({ length: 10 }, (_, i) => ({
        headline: `Concurrent Story ${i + 1}`,
        body: `Body ${i + 1}`,
        section: section._id,
        author: rep.user._id,
        status: 'published',
        publishedAt: new Date(Date.now() - i * 1000),
      }))
    );

    const [r1, r2] = await Promise.all([
      generateFeedFile(tempFeedPath),
      generateFeedFile(tempFeedPath),
    ]);
    expect(r1.itemCount).toBe(10);
    expect(r2.itemCount).toBe(10);

    const files = fs.readdirSync(tempFeedDir);
    expect(files.filter((f) => f.endsWith('.tmp'))).toHaveLength(0);

    const xml = fs.readFileSync(tempFeedPath, 'utf8');
    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain('</rss>');
    expect((xml.match(/<item>/g) || []).length).toBe(10);
  });

  it('still returns 200 when publish succeeds even if feed generation fails', async () => {
    const editor = await createUserWithToken({ role: 'editor' });
    const rep = await createUserWithToken({ role: 'reporter' });
    const section = await Section.create({ name: 'News', slug: 'news' });

    const created = await request(app)
      .post('/api/articles')
      .set('Authorization', `Bearer ${rep.token}`)
      .send({ headline: 'Resilient Publish', body: 'Body', section: section._id.toString() });
    const id = created.body.article._id;

    await request(app)
      .post(`/api/articles/${id}/submit`)
      .set('Authorization', `Bearer ${rep.token}`);

    const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    setOnPublishHook(async () => {
      throw new Error('Simulated disk error');
    });

    try {
      const pubRes = await request(app)
        .post(`/api/articles/${id}/publish`)
        .set('Authorization', `Bearer ${editor.token}`);
      expect(pubRes.status).toBe(200);
      expect(pubRes.body.article.status).toBe('published');
      expect(pubRes.body.feedUpdated).toBe(false);
      expect(consoleErrorSpy).toHaveBeenCalled();
    } finally {
      setOnPublishHook(() => generateFeedFile());
      consoleErrorSpy.mockRestore();
    }
  });

  it('regenerates the RSS feed when an editor rewrites a published article', async () => {
    const editor = await createUserWithToken({ role: 'editor', name: 'Lead Editor' });
    const section = await Section.create({ name: 'World', slug: 'world' });

    const created = await request(app)
      .post('/api/articles')
      .set('Authorization', `Bearer ${editor.token}`)
      .send({ headline: 'Initial Headline', body: 'Initial body', section: section._id.toString() });
    const id = created.body.article._id;

    const pubRes = await request(app)
      .post(`/api/articles/${id}/publish`)
      .set('Authorization', `Bearer ${editor.token}`);
    expect(pubRes.status).toBe(200);
    expect(fs.readFileSync(tempFeedPath, 'utf8')).toContain('<title>Initial Headline</title>');

    const rewriteRes = await request(app)
      .patch(`/api/articles/${id}`)
      .set('Authorization', `Bearer ${editor.token}`)
      .send({ headline: 'Rewritten Headline', body: 'Rewritten body' });
    expect(rewriteRes.status).toBe(200);
    expect(rewriteRes.body.feedUpdated).toBe(true);

    const xml = fs.readFileSync(tempFeedPath, 'utf8');
    expect(xml).toContain('<title>Rewritten Headline</title>');
    expect(xml).toContain('<description>Rewritten body</description>');
    expect(xml).not.toContain('<title>Initial Headline</title>');
  });
});
