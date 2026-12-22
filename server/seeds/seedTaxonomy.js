const { connectDB, disconnectDB } = require('../config/db');
const Section = require('../models/Section');
const Tag = require('../models/Tag');
const slugify = require('../utils/slugify');

const NEWSPAPER_SECTIONS = [
  { name: 'National', description: 'Major news and developments across the country' },
  { name: 'World', description: 'International affairs, diplomacy, and global events' },
  { name: 'Local', description: 'City, regional, and community reporting' },
  { name: 'Politics', description: 'Government, legislation, parties, and elections' },
  { name: 'Business', description: 'Companies, markets, trade, and corporate news' },
  { name: 'Economy', description: 'Fiscal policy, jobs, inflation, and macroeconomics' },
  { name: 'Technology', description: 'Software, hardware, AI, internet, and digital policy' },
  { name: 'Science', description: 'Research, discoveries, space, and innovation' },
  { name: 'Health', description: 'Medicine, public health, wellness, and healthcare policy' },
  { name: 'Sports', description: 'Scores, tournaments, athletes, and match coverage' },
  { name: 'Entertainment', description: 'Film, television, music, and celebrity news' },
  { name: 'Arts & Culture', description: 'Literature, theater, visual arts, and cultural trends' },
  { name: 'Opinion', description: 'Columns, guest essays, and commentary' },
  { name: 'Editorial', description: 'Official editorial board perspectives' },
  { name: 'Lifestyle', description: 'Fashion, home, relationships, and everyday living' },
  { name: 'Food & Drink', description: 'Recipes, restaurants, dining, and culinary news' },
  { name: 'Travel', description: 'Destinations, guides, aviation, and tourism' },
  { name: 'Education', description: 'Schools, universities, exams, and education policy' },
  { name: 'Environment', description: 'Climate, conservation, wildlife, and sustainability' },
  { name: 'Crime & Law', description: 'Courts, legal rulings, policing, and justice' },
  { name: 'Real Estate', description: 'Housing market, urban planning, and property news' },
  { name: 'Weather', description: 'Forecasts, storms, and extreme weather alerts' },
];

const NEWSPAPER_TAGS = [
  'Breaking News',
  'Exclusive',
  'Investigation',
  'Analysis',
  'Feature',
  'Interview',
  'Explainer',
  'Developing Story',
  'Fact Check',
  'Elections',
  'Budget',
  'Inflation',
  'Stock Market',
  'Startups',
  'AI',
  'Cybersecurity',
  'Climate Change',
  'Energy',
  'Public Health',
  'Medicine',
  'Space',
  'Education Policy',
  'Court Ruling',
  'Infrastructure',
  'Housing',
  'Cricket',
  'Football',
  'Olympics',
  'Cinema',
  'Books',
];

async function seedTaxonomy() {
  let sectionsCreated = 0;
  for (const item of NEWSPAPER_SECTIONS) {
    const slug = slugify(item.name);
    const res = await Section.updateOne(
      { $or: [{ slug }, { name: item.name }] },
      { $setOnInsert: { name: item.name, slug, description: item.description } },
      { upsert: true }
    );
    if (res.upsertedCount > 0) sectionsCreated += 1;
  }

  let tagsCreated = 0;
  for (const name of NEWSPAPER_TAGS) {
    const slug = slugify(name);
    const res = await Tag.updateOne(
      { $or: [{ slug }, { name }] },
      { $setOnInsert: { name, slug } },
      { upsert: true }
    );
    if (res.upsertedCount > 0) tagsCreated += 1;
  }

  return {
    sectionsCreated,
    sectionsTotal: await Section.countDocuments(),
    tagsCreated,
    tagsTotal: await Tag.countDocuments(),
  };
}

if (require.main === module) {
  connectDB()
    .then(() => seedTaxonomy())
    .then((result) => {
      console.log(
        `Seeded taxonomy: +${result.sectionsCreated} sections (${result.sectionsTotal} total), +${result.tagsCreated} tags (${result.tagsTotal} total)`
      );
      return disconnectDB();
    })
    .catch((err) => {
      console.error('Taxonomy seed failed:', err.message);
      disconnectDB().finally(() => process.exit(1));
    });
}

module.exports = { seedTaxonomy, NEWSPAPER_SECTIONS, NEWSPAPER_TAGS };
