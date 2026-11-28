# Open source

Irsal's code is licensed under the [GNU Affero General Public License v3.0](../LICENSE). Anyone who runs a modified Irsal as a network service must offer its users the modified source. This document records what stays private and why, and how the public repository is published from the private one.

The public repository starts from a fresh first commit of a clean tree. The private repository's history stays private.

## What stays private

### The poster reference library

The code that selects reference posters and sends them to the image model is public. The library itself isn't. It's private data that the server loads from private storage at run time, using the release named in `POSTER_TASTE_RELEASE`.

It stays closed to protect quality. Each new poster is conditioned on up to three library posters, so one weak image lowers the quality of every poster it's matched with. Curation is the quality control, so the library accepts no outside images. With `POSTER_TASTE_RELEASE` empty, posters generate without references. See [why the reference library is private](POSTER-QUALITY.md#why-the-reference-library-is-private).

### Secrets, data and accounts

- **Secrets.** Worker secrets and `.env.local` never enter the repository. `.env.example` lists every secret with an empty value. CI scans each change with gitleaks (`.gitleaks.toml`).
- **Data.** Databases, R2 objects, uploaded images, cookies, logs and browser evidence stay out of the repository. `work/` is ignored.
- **Approved accounts.** The hosted service is invite-only. The approved accounts are `studio_users` rows in the production database. No migration, file or environment variable in the repository lists them.

### Files left out of the public tree

`scripts/public-tree.mjs` lists the paths that stay in the private repository and are left out of the public export:

- `.agents/` and `skills-lock.json`: the owner's personal agent skills. Most come from other projects, and the repository records no licence that lets us redistribute them.
- `linear.app/DESIGN.md`: a third-party analysis of Linear's design, with no recorded licence. Studio's own adaptation stays public in [DESIGN.md](../DESIGN.md).

The export turns links to these paths into plain text.

## Hosted-service access

`lib/auth.ts` admits a WorkOS user only when an enabled `studio_users` row has their exact verified email and, once bound, their WorkOS ID. With no matching row, sign-in fails with 403 and no row is created. `tests/account-access.test.mjs` proves this, and it runs in `npm run test:security`.

No migration seeds accounts. The production access list is data in the production database, not code or configuration, so deploying a new version never needs an access setting first. Deleting or disabling a `studio_users` row removes that account's access immediately.

The legacy D1 migration `drizzle/0002_lowly_brother_voodoo.sql` adds ownership columns but creates no accounts. A legacy D1 database upgraded through it therefore assigns existing designs to `irsal-owner` without a matching account, and `scripts/import-d1-postgres.mjs` stops at the PostgreSQL foreign key without importing anything. Before importing such a database, add the owner row to it:

```sh
npx wrangler d1 execute DB --local --config wrangler.d1-legacy.jsonc --command "INSERT INTO studio_users(id,email) VALUES('irsal-owner','you@example.com')"
```

To approve an account on a self-hosted copy, insert a row with the migration role. Pick any stable internal ID, because it owns that account's data:

```sql
INSERT INTO studio_users (id, email) VALUES ('owner', 'you@example.com');
```

The API test suites (`npm run test:api`) read the owner account's email from `IRSAL_TEST_OWNER_EMAIL`. See [ARCHITECTURE.md](ARCHITECTURE.md#verification).

## Checks

- `npm run check:publish-safety` runs in CI. It fails when `LICENSE` isn't the verbatim AGPL-3.0 text, when a community file is missing, when blank issues are enabled, when a workflow uses `pull_request_target`, reads secrets on pull requests, lacks top-level permissions or uses an unpinned action, when a tracked text file contains a home-directory path or an email address outside `irsal.ai` and reserved example domains, or when a tracked image isn't listed in [PROVENANCE.md](PROVENANCE.md).
- `tests/publish-safety.test.mjs` breaks each of these rules and confirms the check fails.
- The CI secret scan checks the current tree and every commit a push or pull request adds.
- On 30 October 2026, a gitleaks scan of the full private history (841 commits) found no secrets. Without the allowlists it reports 1,764 matches, all false positives: SHA-256 file hashes in evidence manifests, browser storage key names and placeholder test credentials.

## Publish checklist

The owner runs these steps from the private repository.

1. Settle the publish-time decisions below, then delete that section. The export check fails while it remains.
2. Confirm that no public file in [PROVENANCE.md](PROVENANCE.md) is still marked "confirm before publishing" or "unknown".
3. On the private `main`, run `npm run check:publish-safety`, and scan the full history with `gitleaks git --redact --config .gitleaks.toml .`.
4. Export the clean tree into an empty directory outside this checkout. The export runs the public checks itself:

   ```sh
   node scripts/export-public-tree.mjs ../irsal-public
   ```

5. Read the export's diff against the private tree. Then make the fresh first commit and scan it:

   ```sh
   cd ../irsal-public
   git init -b main
   git add -A
   git commit -m "Initial public release"
   gitleaks git --redact --config .gitleaks.toml .
   ```

6. Create the public repository, apply the settings below, then push the first commit.
7. If the repository isn't `simplythatguy/Irsal`, update the security link in `.github/ISSUE_TEMPLATE/config.yml`.
8. Open a test pull request from a fork. Confirm the checks run without secrets and wait for approval.

### Repository settings

- **General.** Turn on Issues and turn off Wiki and Projects. Turn on Discussions only if you'll answer them. Set the description and the website `https://irsal.ai`.
- **Labels.** Create `bug`, `enhancement` and `needs-triage`. The issue forms use them.
- **Security.** Turn on private vulnerability reporting, Dependabot alerts and security updates, secret scanning and push protection. Optionally turn on CodeQL default setup.
- **Actions.** Require approval for workflows from all outside contributors. Set the default `GITHUB_TOKEN` to read-only, and don't let Actions create or approve pull requests. Allow only GitHub's actions and the pinned `oven-sh/setup-bun`.
- **Secrets and deploys.** Add no repository secrets or environments. Until the repository-sync decision is made, don't connect the public repository to Cloudflare Builds. Today, a push to the private `main` deploys irsal.ai.
- **Rules for `main`.** Require a pull request and the `Secret scan`, `Lint, types, tests, and build` and `Poster data and training mechanics` checks. Block force pushes and deletion.

## Decisions made at publishing

The owner settled these on 27 November 2026, taking each recommended default. They are one-way.

1. **Server-side poster prompts are public as they are.** Poster quality depends on the curated reference library, which stays private, so the prompts alone don't reproduce it.
2. **Contributions are licensed under AGPL-3.0, with no contributor licence agreement.** Revisit this only before merging the first outside contribution, if an edition under another licence is planned.
3. **The public repository becomes the only one after the first release.** Until `.agents/`, `skills-lock.json` and `linear.app/` move to a separate private repository and Cloudflare Builds is connected to the public `main`, the private repository (renamed `simplythatguy/Irsal-private`) still deploys irsal.ai, and changes are carried to the public repository by repeated exports.
