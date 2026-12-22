const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { Transform } = require('stream');
const { pipeline } = require('stream/promises');
const config = require('../config/env');
const { Article } = require('../models/Article');
const escapeXml = require('../utils/escapeXml');

class RssItemTransform extends Transform {
  constructor({ siteUrl, siteTitle, siteDescription }) {
    super({ writableObjectMode: true });
    this.siteUrl = siteUrl.replace(/\/$/, '');
    this.siteTitle = siteTitle;
    this.siteDescription = siteDescription;
    this.headerWritten = false;
    this.itemCount = 0;
  }

  _buildHeader() {
    return (
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<rss version="2.0">\n' +
      '  <channel>\n' +
      `    <title>${escapeXml(this.siteTitle)}</title>\n` +
      `    <link>${escapeXml(this.siteUrl)}</link>\n` +
      `    <description>${escapeXml(this.siteDescription)}</description>\n` +
      `    <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>\n`
    );
  }

  _buildItem(article) {
    const id = article._id.toString();
    const link = `${this.siteUrl}/article.html?id=${id}`;
    const pubDate = article.publishedAt
      ? new Date(article.publishedAt).toUTCString()
      : new Date().toUTCString();
    const authorName = article.author && article.author.name ? article.author.name : '';
    const sectionName = article.section && article.section.name ? article.section.name : '';

    return (
      '    <item>\n' +
      `      <title>${escapeXml(article.headline)}</title>\n` +
      `      <link>${escapeXml(link)}</link>\n` +
      `      <guid isPermaLink="true">${escapeXml(link)}</guid>\n` +
      `      <description>${escapeXml(article.body)}</description>\n` +
      (sectionName ? `      <category>${escapeXml(sectionName)}</category>\n` : '') +
      (authorName ? `      <author>${escapeXml(authorName)}</author>\n` : '') +
      `      <pubDate>${escapeXml(pubDate)}</pubDate>\n` +
      '    </item>\n'
    );
  }

  _transform(article, _encoding, callback) {
    try {
      let chunk = '';
      if (!this.headerWritten) {
        chunk += this._buildHeader();
        this.headerWritten = true;
      }
      chunk += this._buildItem(article);
      this.itemCount += 1;
      callback(null, chunk);
    } catch (err) {
      callback(err);
    }
  }

  _flush(callback) {
    try {
      let footer = '';
      if (!this.headerWritten) {
        footer += this._buildHeader();
        this.headerWritten = true;
      }
      footer += '  </channel>\n</rss>\n';
      callback(null, footer);
    } catch (err) {
      callback(err);
    }
  }
}

async function generateFeedFile(outputPath = config.feedPath) {
  const dir = path.dirname(outputPath);
  fs.mkdirSync(dir, { recursive: true });
  const tempPath = `${outputPath}.${process.pid}.${Date.now()}.${crypto.randomUUID()}.tmp`;

  const cursor = Article.find({ status: 'published' })
    .sort({ publishedAt: -1 })
    .populate({ path: 'author', select: 'name' })
    .populate({ path: 'section', select: 'name slug' })
    .lean()
    .cursor();

  const rssTransform = new RssItemTransform({
    siteUrl: config.siteUrl,
    siteTitle: config.siteTitle,
    siteDescription: config.siteDescription,
  });

  const writeStream = fs.createWriteStream(tempPath, { encoding: 'utf8' });

  try {
    await pipeline(cursor, rssTransform, writeStream);
    fs.renameSync(tempPath, outputPath);
    return { outputPath, itemCount: rssTransform.itemCount };
  } catch (err) {
    try {
      if (fs.existsSync(tempPath)) {
        fs.unlinkSync(tempPath);
      }
    } catch (_) {
      // Ignore cleanup error to preserve original pipeline error.
    }
    throw err;
  }
}

module.exports = { RssItemTransform, generateFeedFile };
