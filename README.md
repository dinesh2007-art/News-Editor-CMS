# LG-10: News Publishing CMS with Editorial Workflow

Full-stack news publishing CMS with a REST API and plain HTML / CSS / vanilla JavaScript frontend served from `/client`.

## Tech Stack

- **Runtime:** Node.js (tested on v24)
- **Backend:** Express 4, MongoDB with Mongoose 8, JWT (`jsonwebtoken`), `bcrypt`, Multer 2, Zod
- **Frontend:** Plain HTML, CSS, and vanilla JavaScript in `/client` (no frameworks, no build step)
- **Tests:** Jest, Supertest, `mongodb-memory-server`

## Project Structure

```text
news-editor/
├── server/
│   ├── config/        # Environment and MongoDB connection
│   ├── controllers/   # Request handlers
│   ├── middleware/    # Auth, upload (Multer), validation, error handling
│   ├── models/        # Mongoose schemas
│   ├── routes/        # Express route definitions
│   ├── seeds/         # Editor seed and RSS feed generator scripts
│   ├── services/      # Workflow rules and streaming RSS feed service
│   ├── utils/         # Regex/XML escaping, pagination, slugify, schemas
│   ├── app.js         # Express app setup
│   └── server.js      # Entry point
├── client/
│   ├── assets/
│   │   └── css/       # styles.css
│   ├── js/
│   │   ├── core/      # api.js, nav.js
│   │   ├── public/    # home.js, article.js, login.js, register.js
│   │   ├── reporter/  # my-articles.js, article-form.js
│   │   └── editor/    # review-queue.js, manage-sections.js, manage-tags.js, manage-users.js
│   └── pages/         # HTML pages served at /
├── tests/             # Jest + Supertest test suites
├── uploads/           # Article images on disk (gitignored)
└── feeds/             # Generated feed.xml (gitignored)
```

## Setup

1. Install dependencies:

   ```bash
   npm ci
   ```

2. Create `.env` from `.env.example` and configure your values (never commit `.env`):

   ```bash
   cp .env.example .env
   ```

   Required environment variables:

   | Variable | Description |
   | --- | --- |
   | `PORT` | HTTP port (default `3000`) |
   | `MONGODB_URI` | MongoDB connection string |
   | `JWT_SECRET` | Secret key used to sign/verify JWTs (required, minimum 32 characters) |
   | `JWT_EXPIRES_IN` | Token lifetime (default `1d`) |
   | `BCRYPT_ROUNDS` | bcrypt salt rounds (default `10`) |
   | `SEED_EDITOR_NAME` | Initial editor display name |
   | `SEED_EDITOR_EMAIL` | Initial editor email |
   | `SEED_EDITOR_PASSWORD` | Initial editor password |
   | `SEED_REPORTER_NAME` | Initial reporter display name (optional seed) |
   | `SEED_REPORTER_EMAIL` | Initial reporter email (optional seed) |
   | `SEED_REPORTER_PASSWORD` | Initial reporter password (optional seed) |
   | `UPLOAD_DIR` | Disk directory for uploaded images (default `uploads`) |
   | `FEED_PATH` | Output path for RSS XML feed file (default `feeds/feed.xml`) |
   | `SITE_URL` | Base URL used in RSS `<link>` and `<guid>` |
   | `SITE_TITLE` | RSS channel title |
   | `SITE_DESCRIPTION` | RSS channel description |

3. Make sure MongoDB is running (local MongoDB, Docker, MongoDB Atlas, or the cached `mongod` binary downloaded by `mongodb-memory-server`).

4. Seed the initial editor account (and optionally a reporter account):

   ```bash
   npm run seed
   npm run seed:reporter
   ```

5. Start the server (serves both the frontend and REST API):

   ```bash
   npm start
   ```

6. Open `http://localhost:3000` in your browser.

7. Optional CLI to regenerate the RSS feed file:

   ```bash
   npm run feed
   ```

## Frontend Pages (`/client`)

All pages use `textContent` / DOM builders to escape user content (never `innerHTML` with user data), send the JWT as an `Authorization: Bearer <token>` header, and show role-appropriate navigation links, loading states, and error/success alerts.

### Public

- **`/` (`index.html`)** — Published articles grid with search (`q`), section, tag, author, published date range, sort (`publishedAt` / `views`), order, and pagination.
- **`/article.html?id=<id>`** — Full article view (headline, section, author, date, views, image, body, tags, comments list, and comment form for logged-in users). Owners and editors can also preview unpublished articles (images fetched with Bearer auth).
- **`/login.html`** — Login form with password visibility toggle (stores JWT and redirects by role).
- **`/register.html`** — Public registration form (always creates a `reader` account) with password visibility toggles, confirm password field, and live strong-password checklist.
- **`/profile.html`** — Self-service profile page for any logged-in user (profile photo upload/preview, name & email editing, and password change with visibility toggles and strong-password rules).

### Reporter & Editor Authoring

- **`/my-articles.html`** — Lists the logged-in reporter's or editor's own articles with status badges, editor return note on returned articles, and pagination. Reporters get Edit/Submit on `draft`/`returned`; editors get Edit on any status and Publish on their own drafts.
- **`/article-form.html` (`?id=<id>`)** — Create/edit article form with section dropdown, tag checkboxes, JPEG/PNG/WebP image upload (up to 2 MB) with preview, revision history, and role-specific actions:
  - **Reporters:** Submit for Review button (saves unsaved changes first) and return note display; editable only in `draft` or `returned`.
  - **Editors:** Can create drafts, edit any article in any status (shows `"You are editing <author>'s article."` banner for reporter articles), and publish their own drafts directly (no Submit button).

### Editor

- **`/review-queue.html`** — Submitted articles queue with Preview, Edit, Approve & Publish button, Return with Note (required) form, and Regenerate RSS Feed button.
- **`/manage-sections.html`** — Create, rename/update, and delete sections.
- **`/manage-tags.html`** — Create, rename, and delete tags.
- **`/manage-users.html`** — Paginated user list with role assignment (`reader`, `reporter`, `editor`).

## Seed Accounts & Roles

Public registration (`POST /api/auth/register`) **always** creates a `reader` account and ignores any `role` field in the request body.

- **Editor** — seeded via `npm run seed` using `.env` values (`editor@example.com` in `.env.example`; password comes from `SEED_EDITOR_PASSWORD`).
- **Reporter** — seeded via `npm run seed:reporter` using `SEED_REPORTER_*` from `.env`, or promoted from a registered user by an editor via `/manage-users.html` or `PATCH /api/users/:id/role`.
- **Reader** — default role created by public registration.

## Security & Operational Rules

- **Auth rate limiting:** `POST /api/auth/login` and `POST /api/auth/register` are rate-limited to **10 requests per 15 minutes per IP** (disabled when `NODE_ENV=test`).
- **Security headers:** Enabled with `helmet` (CSP allows same-origin scripts/styles and `blob:` images).
- **`JWT_SECRET`:** Must be at least 32 characters; the server refuses to start otherwise.
- **Role lockout protection:** Editors cannot change their own role, and no change may leave zero editors (`409 Conflict`).
- **Taxonomy deletion:** Deleting a section or tag still referenced by any article returns `409 Conflict`.

## Editorial Workflow & Permissions

Allowed status transitions:

- `draft` → `submitted` (owner reporter)
- `draft` → `published` (editor, **only** when the article's author is an editor) — sets `publishedAt` and regenerates `feed.xml`
- `submitted` → `published` (editor) — sets `publishedAt` and regenerates `feed.xml`
- `submitted` → `returned` (editor, requires non-empty `note`)
- `returned` → `submitted` (owner reporter)

Rules:

- Hiding buttons in the UI is for usability only; the server enforces every role, ownership, and transition rule.
- Reporters can only create, edit, upload images to, and submit **their own** articles, and only edit in `draft` or `returned` status (`409` otherwise).
- Editors can create drafts (becoming the author), publish their own drafts directly, and rewrite any article (content or image) in any status without changing its `status` or `author`. Rewriting a `published` article regenerates the RSS feed and includes `feedUpdated` in the response.
- Reporter-authored drafts must still go through submit and review (`409` if an editor tries to publish a reporter's draft directly).
- Creating an article saves revision `v1`; every real content or image edit saves a new `ArticleRevision` with `editedBy` set to the acting user. Unchanged `PATCH` requests do not bump `currentVersion` or create a revision.
- Invalid workflow transitions return `409 Conflict`.
- Guests and readers only see `published` articles in search/list, single fetch, images, comments, and the RSS feed (`404` for unpublished items so existence isn't leaked).
- Reporters also see their own unpublished articles. Editors see all articles.
- Fetching a published article increments its `views` count once per unique viewer (tracked in `ArticleView` by user ID for logged-in users, or SHA-256 hash of IP + User-Agent for guests).

## API Endpoints

### Health

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| `GET` | `/health` | Public | Health check |

### Auth & Users

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| `POST` | `/api/auth/register` | Public | Register a new `reader` account |
| `POST` | `/api/auth/login` | Public | Authenticate and receive JWT |
| `GET` | `/api/auth/me` | Authenticated | Current user profile |
| `PATCH` | `/api/users/me` | Authenticated | Update own name or email |
| `PATCH` | `/api/users/me/password` | Authenticated | Change own password (requires current + strong + confirm) |
| `PUT` | `/api/users/me/avatar` | Authenticated | Upload/replace own profile photo (JPEG/PNG/WebP, max 2 MB) |
| `GET` | `/api/users/me/avatar` | Authenticated | Stream own profile photo |
| `GET` | `/api/users` | Editor | List/search users (`?q=`, paginated) |
| `PATCH` | `/api/users/:id/role` | Editor | Assign role (`editor`, `reporter`, `reader`) |

### Sections, Tags & Authors

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| `GET` | `/api/sections` | Public | List all sections |
| `GET` | `/api/sections/:id` | Public | Get a section |
| `POST` | `/api/sections` | Editor | Create a section |
| `PATCH` | `/api/sections/:id` | Editor | Update a section |
| `DELETE` | `/api/sections/:id` | Editor | Delete a section |
| `GET` | `/api/tags` | Public | List all tags |
| `GET` | `/api/tags/:id` | Public | Get a tag |
| `POST` | `/api/tags` | Editor | Create a tag |
| `PATCH` | `/api/tags/:id` | Editor | Update a tag |
| `DELETE` | `/api/tags/:id` | Editor | Delete a tag |
| `GET` | `/api/authors` | Public | List authors (`_id`, `name`) who have at least one published article |

### Articles, Revisions & Workflow

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| `GET` | `/api/articles` | Public / Auth | List/search articles (role-scoped). Query params: `q`, `section` (id or slug), `tag` (id or slug), `author` (id), `status` (`draft` \| `submitted` \| `returned` \| `published`, intersected with role visibility), `publishedFrom`, `publishedTo`, `sort` (`publishedAt` \| `views`), `order` (`asc` \| `desc`), `page`, `limit` |
| `GET` | `/api/articles/:id` | Public / Auth | Fetch one article (role-scoped). Counts views once per unique viewer on published articles |
| `POST` | `/api/articles` | Reporter / Editor | Create a `draft` article (saves revision v1) |
| `PATCH` | `/api/articles/:id` | Owner Reporter / Editor | Reporters edit own `draft`/`returned`; editors rewrite any article in any status without changing status or author (returns `feedUpdated` when editing a published article). Saves a revision only when content changes |
| `POST` | `/api/articles/:id/submit` | Owner Reporter | Transition `draft`/`returned` → `submitted` |
| `POST` | `/api/articles/:id/publish` | Editor | Transition `submitted` → `published`, or `draft` → `published` for editor-authored drafts (returns `feedUpdated`) |
| `POST` | `/api/articles/:id/return` | Editor | Transition `submitted` → `returned` (body: `{ "note": "..." }`) |
| `GET` | `/api/articles/:id/revisions` | Owner Reporter / Editor | List article revision history |

### Images

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| `PUT` | `/api/articles/:id/image` | Owner Reporter / Editor | Upload JPEG/PNG/WebP image up to 2 MB (`multipart/form-data`, field `image`, UUID filename, magic-byte verified). Reporters only in `draft`/`returned`; editors in any status (returns `feedUpdated` when published) |
| `GET` | `/api/articles/:id/image` | Public / Auth | Stream article image from disk (enforces same visibility rules as `GET /api/articles/:id`; uploads dir is not publicly mounted) |

### Comments

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| `GET` | `/api/articles/:id/comments` | Public / Auth | List comments for a published article (paginated) |
| `POST` | `/api/articles/:id/comments` | Authenticated | Add a comment to a published article |

### RSS XML Feed

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| `POST` | `/api/feed/generate` | Editor | Regenerate `feed.xml` via Mongoose cursor → custom `Transform` stream → `fs.createWriteStream` joined with `stream.pipeline` (atomic rename) |
| `GET` | `/api/feed.xml` | Public | Stream the generated RSS 2.0 XML feed (`application/rss+xml`) of published articles with XML-escaped content |

## Running Tests

```bash
npm test
```

Tests use `mongodb-memory-server` by default (or `MONGODB_TEST_URI` if set).  
On the first run without a cached binary, `mongodb-memory-server` downloads MongoDB (~600 MB) to your user cache directory; subsequent runs work offline.
