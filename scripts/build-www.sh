#!/usr/bin/env bash
# Rebuilds the prebuilt app in amp/www from the source in app/. Run on a machine with Node 22+,
# then commit amp/www. Cloudera AI only serves amp/www and never needs Node.
set -euo pipefail
cd "$(dirname "$0")/../app"
npm ci --no-audit --no-fund
npm test
npm run build
rm -rf ../amp/www
cp -r dist ../amp/www
echo "amp/www rebuilt from app/ ($(du -sh ../amp/www | cut -f1)). Commit it to update the AMP."
