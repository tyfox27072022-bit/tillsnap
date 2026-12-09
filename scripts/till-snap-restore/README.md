# TillSnap UI restore

Run from repo root after checkout of this branch:

```bash
node scripts/till-snap-restore/assemble.mjs
```

This writes `src/components/till-snap.tsx` (complete UI + saleId void).
Then commit the restored file.
