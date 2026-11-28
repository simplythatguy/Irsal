# Contributing to Irsal

Thank you for your interest in Irsal. One maintainer reviews contributions, so review time is limited. Opening a pull request doesn't oblige anyone to review or merge it.

## Before you start

- **Features and behaviour changes need approval first.** Open a feature request and wait for the maintainer to approve it in a comment. Link that comment in your pull request. A linked issue without an approval isn't enough.
- **Bugs need an issue.** Use the bug report form. A very small fix for an obvious bug, such as a typo or a broken link, can go straight to a pull request.
- **Security problems are private.** Don't open an issue. Follow [SECURITY.md](SECURITY.md).

We close pull requests for unapproved features, rewrites, and unrelated clean-up, and say why.

## One problem per pull request

Each pull request solves one problem. Split unrelated fixes into separate pull requests, even when each fix is useful. Keep the diff to what the problem needs: don't reformat, rename, or move code you aren't changing.

## Reference images aren't accepted

New posters draw on a private, curated reference library. Curation is what keeps poster quality high, because one weak image lowers the quality of every poster it's matched with. We don't accept reference images, image collections, or changes that add images to the library. See [why the reference library is private](docs/POSTER-QUALITY.md#why-the-reference-library-is-private).

The same applies to poster artwork in `public/`: don't add or replace images without approval, and record the source and licence of any approved image in [docs/PROVENANCE.md](docs/PROVENANCE.md).

## Run the checks

See [README.md](README.md) to run Irsal locally. The tests use mocked providers, so they need no API keys and make no paid calls. Don't add tests or scripts that call paid image, text, or social APIs.

Install dependencies from the lockfile, then run the checks that apply to your change:

```sh
bun install --frozen-lockfile
npm run lint
npm run check:typecheck
npm test
npm run test:security
npm run check:publish-safety
```

- Run `npm run test:security` when you change authentication, ownership, storage, payments, or any API route.
- Run `npm run build` and `npm run check:performance` when you change the build, runtime, or startup path.
- Run `npm run test:ui` when you change anything visible.

## Show that it works

Passing checks alone don't show that a change works. In the pull request, say what you ran and what you saw.

- For visible changes, attach before and after screenshots, and a short recording for motion or interaction. Follow [docs/STUDIO-UI.md](docs/STUDIO-UI.md). Don't commit screenshots or recordings.
- Say what you couldn't check, such as a real provider, a physical device, or a screen reader.

## Coding agents

You may use coding agents. You're responsible for every line you submit. Agents should read [AGENTS.md](AGENTS.md) first. If an agent did the work, name the model and tool at the end of the pull request description.

## Keep private data out

Never commit secrets, `.env` files, local databases, cookies, logs, browser evidence, or generated user images. CI scans every change for secrets with gitleaks.

## Licence

Irsal is licensed under the [GNU Affero General Public License v3.0](LICENSE). By submitting a contribution, you agree that it's licensed under the same terms.
