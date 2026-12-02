# KnowBase AI – AI-powered Enterprise Knowledge Assistant

## Project Structure

```
knowbase-ai/
├── client/                 # Frontend (React + Vite + TypeScript)
├── server/                 # Backend (Express + TypeScript + Prisma)
├── docker-compose.yml      # PostgreSQL 16 + pgvector + Redis
├── README.md
└── .gitignore
```

## Quick Start

### Prerequisites

- Node.js 20+
- Docker & Docker Compose
- pnpm (recommended) or npm

### Installation

```bash
# Install dependencies for both client and server
cd client && pnpm install
cd ../server && pnpm install

# Start database services
docker-compose up -d

# Run database migrations
cd server && pnpm prisma migrate dev

# Start development servers
# Terminal 1 - Backend
cd server && pnpm dev

# Terminal 2 - Frontend
cd client && pnpm dev
```

### Environment Variables

#### Server (.env)

```env
# Database
DATABASE_URL="postgresql://knowbase:knowbase@localhost:5432/knowbase?schema=public"

# JWT
JWT_ACCESS_SECRET="your-access-secret-min-32-chars"
JWT_REFRESH_SECRET="your-refresh-secret-min-32-chars"
JWT_ACCESS_EXPIRES_IN="15m"
JWT_REFRESH_EXPIRES_IN="7d"

# Server
PORT=3000
NODE_ENV=development
CLIENT_URL="http://localhost:5173"

# Redis (for refresh token storage)
REDIS_URL="redis://localhost:6379"

# Rate limiting
RATE_LIMIT_WINDOW_MS=900000
RATE_LIMIT_MAX_REQUESTS=100

# Gemini embeddings (Phase 6)
GEMINI_API_KEY="your-gemini-api-key"
GEMINI_EMBEDDING_MODEL="gemini-embedding-001"
# Must match the static pgvector column in the Phase 7 migration.
GEMINI_EMBEDDING_DIMENSIONS=1536
EMBEDDING_BATCH_SIZE=50
EMBEDDING_MAX_RETRIES=3
EMBEDDING_RETRY_BASE_MS=500
EMBEDDING_TIMEOUT_MS=120000

# pgvector persistence (Phase 7)
VECTOR_STORE_BATCH_SIZE=50
VECTOR_STORE_TIMEOUT_MS=120000
```

The database must have the PostgreSQL `vector` extension available. `docker-compose.yml`
uses the `pgvector/pgvector:pg16` image for this reason. In managed PostgreSQL,
enable the `vector` extension through your provider before running migrations, or
run the migration with an account that can execute `CREATE EXTENSION vector`.
Embedding dimensions are fixed at `1536` by the migration; changing
`GEMINI_EMBEDDING_DIMENSIONS` requires a new `ALTER TABLE ... vector(N)` migration.

#### Client (.env)

```env
VITE_API_URL="http://localhost:3000"
```

## Available Scripts

### Server

| Command | Description |
|---------|-------------|
| `pnpm dev` | Start development server with hot reload |
| `pnpm build` | Build for production |
| `pnpm start` | Start production server |
| `pnpm lint` | Run ESLint |
| `pnpm format` | Format with Prettier |
| `pnpm test` | Run unit tests |
| `pnpm test:watch` | Run tests in watch mode |
| `pnpm test:integration` | Run real PostgreSQL + pgvector integration tests |
| `pnpm prisma:generate` | Generate Prisma Client |
| `pnpm prisma:migrate` | Run migrations |
| `pnpm prisma:studio` | Open Prisma Studio |

### Client

| Command | Description |
|---------|-------------|
| `pnpm dev` | Start development server |
| `pnpm build` | Build for production |
| `pnpm preview` | Preview production build |
| `pnpm lint` | Run ESLint |
| `pnpm format` | Format with Prettier |
| `pnpm test` | Run tests |

## API Documentation

Swagger UI available at: `http://localhost:3000/api-docs`

## Vector Storage (Phase 7)

Phase 6 generates Gemini `gemini-embedding-001` vectors at 1536 dimensions. Phase 7
persists the validated vectors in PostgreSQL with pgvector (`vector(1536)`) in the
`document_embeddings` table. Vector arrays are never returned by the API.

### Endpoints

All endpoints require a Bearer access token. Organization and document access are
derived from the authenticated user's memberships; an organization ID is never read
from the request body.

| Method | Endpoint | Purpose |
|--------|----------|---------|
| `POST` | `/api/vector-store/documents/:documentId/sync?force=false` | Generate missing embeddings and store vectors. Already stored chunks are skipped unless `force=true`. |
| `GET` | `/api/vector-store/documents/:documentId/status` | Persistence progress and counts. |
| `GET` | `/api/vector-store/documents/:documentId/stats` | Counts grouped by embedding model and dimensions. |
| `DELETE` | `/api/vector-store/documents/:documentId/chunks/:chunkId` | Delete one chunk's vector. |
| `DELETE` | `/api/vector-store/documents/:documentId` | Delete all vectors and reset the document to `PENDING`. |

The existing `POST /api/embeddings/documents/:documentId/generate` endpoint now
persists vectors as part of the Phase 6 pipeline. Both paths reuse the same Gemini
service and validation logic. Destructive vector operations require `OWNER`, `ADMIN`,
or the document uploader; other organization members may read status/statistics.

Example status response:

```json
{
  "success": true,
  "data": {
    "documentId": "clx...",
    "vectorStatus": "COMPLETED",
    "totalChunks": 42,
    "embeddedChunkCount": 42,
    "vectorStoredCount": 42,
    "vectorFailedCount": 0,
    "embeddingModel": "gemini-embedding-001",
    "embeddingDimensions": 1536,
    "vectorStartedAt": "2026-12-02T12:00:00.000Z",
    "vectorCompletedAt": "2026-12-02T12:00:03.000Z",
    "vectorError": null
  },
  "meta": {
    "timestamp": "2026-12-02T12:00:04.000Z",
    "requestId": "..."
  }
}
```

`vectorStatus` is one of `PENDING`, `PROCESSING`, `COMPLETED`,
`PARTIALLY_COMPLETED`, or `FAILED`. Each batch is written atomically; after a
provider or database failure, calling sync again resumes the missing chunks without
duplicating existing rows. A unique `(chunkId, embeddingModel)` constraint and an
HNSW cosine index (`vector_cosine_ops`) support Phase 8 similarity search.

### Integration tests

```bash
# Start an isolated pgvector database (port 5433)
docker compose --profile test up -d postgres-test

cd server
# Apply all migrations to the test database
$env:DATABASE_URL="postgresql://knowbase:knowbase@localhost:5433/knowbase_test?schema=public"
npx prisma migrate deploy
$env:PGVECTOR_TEST_DATABASE_URL=$env:DATABASE_URL
npm run test:integration
```

The integration suite is skipped when `PGVECTOR_TEST_DATABASE_URL` is not set. It
requires a real PostgreSQL server with pgvector installed; Prisma is intentionally
not mocked for these tests.

## Tech Stack

### Frontend
- React 18 + TypeScript
- Vite
- Tailwind CSS + shadcn/ui
- React Router v6
- TanStack Query v5
- Axios
- React Hook Form + Zod

### Backend
- Node.js 20 + Express + TypeScript
- Prisma ORM + PostgreSQL
- JWT (access + refresh tokens)
- bcrypt
- Zod validation
- Swagger/OpenAPI
- Helmet, CORS, Rate Limiting

### Testing
- Vitest
- Supertest

## License

MIT