# Contributing to `ShogiCast-Runner`

Thank you for contributing! Please preserve these OSS license and security rules:

1. **Clean MIT Licensing & BYO Boundary**:
   - All runtime code and dependencies must remain MIT / Apache-2.0 / BSD compatible.
   - **Never** copy GPL code, submit third-party engine binaries (`engines/`, `*.exe`, etc.), NNUE evaluation weights (`*.bin`), LLM weights, or personal `models.json` configs containing local paths or credentials.
2. **Loopback & Subprocess Security**:
   - Keep the HTTP server bound strictly to `127.0.0.1` with `Host` and `Origin` allowlist checks (`Origin: null` disabled by default).
   - Never execute child processes with `shell: true` and always reject `\r`, `\n`, and `\0` in USI inputs.
3. **Verification**:

```sh
npm ci
npm run check
npm run bench
npm audit --audit-level=high
```

## 日本語ガイド

- 作業ブランチを作成し、`npm run format` → `npm run check` → `npm run bench` がすべて通ることを確認してから PR を作成してください。
- 不具合や脆弱性の報告は [SECURITY.md](./SECURITY.md) および [行動規範](./CODE_OF_CONDUCT.md) に従ってください。
- リリースを切る場合は `package.json`・`CHANGELOG.md`・`src/server.ts` のバージョンを揃えて `main` へプッシュ後、`git tag -a vX.Y.Z -m "ShogiCast-Runner vX.Y.Z" && git push origin vX.Y.Z` を実行すると `.github/workflows/release.yml` が自動でリリースを公開します。
