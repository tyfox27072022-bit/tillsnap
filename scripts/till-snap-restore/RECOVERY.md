# Recover `src/components/till-snap.tsx`

The file was truncated on this branch. A known-good copy (44712 bytes) with `voidSale({ data: { saleId } })` is available from the agent workspace as:

- `/home/workdir/artifacts/till-snap.tsx`
- `/tmp/good-patched.tsx`

## Restore (local)

```bash
git checkout security/auth-hardening-2026-12
# paste the known-good file over src/components/till-snap.tsx
npm run typecheck
DEPLOY_TARGET=cloudflare npx vite build
git add src/components/till-snap.tsx
git commit -m "restore: complete till-snap.tsx with saleId void"
git push origin security/auth-hardening-2026-12
```

## Required void behaviour

```ts
onVoid={async () => {
  const recent = await listSales();
  const target = (recent?.rows || []).find((s) => !s.voided);
  if (!target) throw new Error("No sale to void.");
  await voidSale({ data: { saleId: target.id } });
  await load();
}}
```

Do not use `voidLastSale()` without a saleId.
