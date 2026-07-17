#!/bin/sh
set -e
echo "Applying Prisma schema..."
npx prisma db push --skip-generate
echo "Seeding..."
npx tsx prisma/seed.ts
echo "Starting API..."
exec node dist/index.js
