# Coolapk Wiki Pages

GitHub Actions mirrors the public `Coolapk-Fan/wiki.wiki.git` repository into
the `/wiki/` directory, builds a static HTML page for each Markdown page, and
updates the landing page at `/`.

The workflow runs hourly and can also be started manually from the Actions
tab. Generated pages include a table of contents, client-side search, and a
Material 3 theme using Coolapk green (`#54c159`). The existing `CNAME` is not
modified.

To build locally, install the npm dependencies and run:

```sh
npm ci
npm run build:wiki -- path/to/wiki.wiki
```
