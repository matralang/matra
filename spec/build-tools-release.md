# Build tools prerelease procedure

[English](./build-tools-release.md) | [日本語](./build-tools-release.ja.md)

## Versioning and publication boundary

The initial candidate is `0.3.1-alpha.1`. The [CLI package](../packages/cli/package.json)
version is authoritative for the folder, ZIP, and `matra --version`.
Core/HTML remain `0.3.0`; compiler ABI is unchanged.
`versions.json` records individual package versions, compiler manifest, Node.js version/hash,
source commit, dirty state, and lockfile hash.

Use `build-tools-v0.3.1-alpha.1`, distinct from language tag `v0.3.0`.
No npm publishing is involved. Draft creation and public publication are separate.
These are maintainer instructions; adding this document creates no tags, Drafts, or releases.

## 1. Freeze a candidate

Commit/push changes, complete review, and verify both normal CI workflows for the candidate:
six distribution targets and six portable configurations.
Check the CLI version and [release notes](../packages/cli/distribution/RELEASE-NOTES.md).
Do not reuse versions; if fixes change the distribution, assign a new candidate version.

After approval, create an annotated tag pointing to the explicit candidate commit:

```sh
git tag -a build-tools-v0.3.1-alpha.1 APPROVED_FULL_COMMIT_SHA -m "Matra build tools 0.3.1-alpha.1"
git push origin refs/tags/build-tools-v0.3.1-alpha.1
```

Never move or overwrite tags. GitHub may not allow workflow_dispatch until the workflow
exists on the default branch. Land the workflow there first, or wait until dispatch is available.

## 2. Prepare a Draft using manual CI

```sh
gh workflow run distribution.yml \
  --ref build-tools-v0.3.1-alpha.1 \
  -f create_draft=true
```

Push, PR, and ordinary manual runs do not create Drafts.
Normal CI also aggregates all six ZIPs on Linux to check extraction compatibility,
checksums, provenance, and matching compilers. Windows ZIP entry names use `/` separators,
so other platforms can extract them without warnings.
The lockfile and Core parser input/output are checked out with LF to prevent Windows
line-ending conversion from changing checksums or marking regenerated parser source dirty.
Core TypeScript output also uses LF explicitly so Windows defaults do not modify tracked build output.
Tracked generated JavaScript and declarations are checked out with LF as well, keeping Git
line-ending attributes consistent before and after regeneration.
Only manual `create_draft=true`
creates one after all these checks:

1. An existing tag resolves to the checked-out HEAD; source is clean.
2. All six native CI targets pass init/build/dev and ZIP re-extraction checks.
3. Exactly twelve files (six ZIPs and six checksums) are downloaded from this run.
4. ZIP hashes, distribution version, target, source commit, dirty=false, lockfile hash,
   Node.js pins, package versions, compiler manifest, and Wasm hash match.
5. A Draft is created with bilingual notes and `--draft --prerelease --latest=false --verify-tag`.

Only the Draft job has `contents: write`; normal builds use read permissions.
Existing releases are not overwritten. Check run logs and the actual Draft state after failures.
An asset-upload failure may leave a partial Draft. Do not automatically delete or publish it;
obtain approval to clean it up before retrying.

## 3. Pre-publication checks

- Check the Draft tag, commit, version, six ZIPs, and six checksums.
- Review licenses, bilingual instructions, limitations, and unsigned/not-notarized notices.
- Download ZIPs from the actual Draft and verify their checksums.
- Try extraction, PATH setup, init/build/dev on actual macOS and Windows systems.
- Check Windows Ctrl+C and macOS download approval interactively.
- Confirm Linux requires glibc (Alpine/musl is excluded).

CI does not guarantee Gatekeeper behavior, Windows interactive operations, or every environment.
Stop publication on failure and create a new candidate. Byte-identical ZIP reproducibility
is not guaranteed.

## 4. Publish only after separate approval

Share Draft contents and manual test results, then obtain explicit publication approval:

```sh
gh release edit build-tools-v0.3.1-alpha.1 --draft=false --prerelease --latest=false
```

Keep the release marked as a prerelease, never latest/stable.

## Initial experimental publication

Publication of the six existing `0.3.1-alpha.1` ZIPs for interested developers was explicitly approved.
Published on 2026-10-31 as a
[Pre-release](https://github.com/matralang/matra/releases/tag/build-tools-v0.3.1-alpha.1).
Source: `164b168f8e0d38501db934ff7f79141c4c04cf3b`.
All jobs in the [creation CI](https://github.com/matralang/matra/actions/runs/41039927410) passed.
All twelve Draft attachments were downloaded and verified; the macOS arm64 ZIP passed runtime checks.
Document Chrome's unresolved dangerous-download block on Windows, unverified interactive Windows
operations, and macOS download approval on the release page and README. Do not assert a false positive
or safety; instruct users to stop downloading/running if warned.
This records the initial publication decision, not a blanket exception for failures in future candidates.
Only release text is updated; existing ZIPs, checksums, and the tag remain unchanged.
The bundled README predates the reported Chrome issue; read the latest release page before downloading.
No npm publication or website deployment is performed.

## npm installation release preparation

For the event, a separate installation path using Node.js 22/24 and npm is available.
CLI `0.3.2-alpha.0` and Styles `0.1.0` are published on npm as experimental packages.
The follow-up CLI `0.3.2-alpha.1` was also published on November 12, 2026 (see the publication record).
The campaign's announcement and support period are separate from the lifetime of the tools.
Dates and support scope are undecided; published packages will not be removed at the end.
Existing ZIPs and Git tags remain unchanged.

Use these commands:

```sh
npm install --global @matra/cli@0.3.2-alpha.1
matra --version
matra init hello
cd hello
matra build
matra dev
```

Choose a directory that does not exist for `hello`. Open `dist/index.html` or the displayed
localhost URL, refresh the browser manually, and stop with Ctrl+C. The same commands work
in Windows PowerShell. If the global command is not found, check npm's prefix and PATH.
If PowerShell blocks scripts, use `npm.cmd` and `matra.cmd` instead.
Builds execute document JavaScript; only use trusted documents. No OS sandbox or timeout
is guaranteed. Unlike the bundled ZIP, this path requires Node.js.

Before publication, fix a clean candidate commit and check the specified Core, HTML, and
site-generation versions against the actual npm packages and their integrity. Pack CLI,
Core, and site-generation, and fetch unchanged Command `0.1.0` and Styles `0.1.0` tarballs from the registry.
Use the
[dedicated CI](../.github/workflows/npm-cli.yml) on Windows/macOS and Node.js 22/24 to
check npm global installation into an isolated prefix, `--version`, init, build, dev,
component rendering, and output preservation on failure.
The test installs local candidate Core/site-generation and published Command/Styles tarballs alongside CLI;
it does not prove that CLI alone can be installed from the registry. Check PATH, browser
display, and Ctrl+C on actual devices as well. Reverify after any candidate changes.

Publish only after separate approval. Check version availability and npm permissions;
publish Core before its dependent Command and site-generation packages, then publish CLI,
using the `preview` tag. Styles `0.1.0` is already published. After publication, install
CLI alone from the registry in a clean environment and recheck init/build/dev and integrity.
If this fails, do not deploy the website; investigate and prepare a new version if needed.
Remove the website's preparation notice only after registry verification and deployment approval.

```sh
pnpm --filter @matra/core publish --tag preview --access public
pnpm --filter @matra/command publish --tag preview --access public
pnpm --filter @matra/site-generation publish --tag preview --access public
pnpm --filter @matra/cli publish --tag preview --access public
npm view @matra/core@0.3.1-site.1 dist.integrity
npm view @matra/command@0.1.0 dist.integrity dependencies
npm view @matra/site-generation@0.1.0-site.3 dist.integrity dependencies
npm view @matra/styles@0.1.0 dist.integrity
npm view @matra/cli@0.3.2-alpha.1 dist.integrity dependencies
```

### Publication record: November 7, 2026

Following approval, Styles `0.1.0` and then CLI `0.3.2-alpha.0` were published from
source commit `e378ed600a267b75cf70cafd08b7bf31246f2212`. Publishing from the
dedicated branch used `--no-git-checks` after verifying a clean checkout and matching remote commit.
All four [npm CLI CI](https://github.com/matralang/matra/actions/runs/42368119700) configurations,
and all six configurations of [ZIP CI](https://github.com/matralang/matra/actions/runs/42368119652)
and [portable CI](https://github.com/matralang/matra/actions/runs/42368119621), passed.
On Windows 11 x64 / Node.js 24.19.0, the user installed tarballs and confirmed init/build,
browser display, and Ctrl+C. On macOS arm64 / Node.js 24.17.0, CLI alone was installed
from the registry into an isolated prefix; init/build/dev and browser display were verified.
Both registry integrity values matched packs from the candidate commit.

- CLI integrity: `sha512-1SBVjZgfLn2ammi+8K7j3EeYnL4CNZVRiN+UAw+ZsZQCzHurca4Qj5xx0EVBBp49L1dM/dVHwQBD9xlAqpQQeQ==`
- Styles integrity: `sha512-wwaL93dZ83xir5ygumYpcD/2DHwyuS9XxJ/Y2ar4oINthOWOlyb1Y+s+dD+SZnKolHRifDfgFF7HvzoBLiHzLw==`
- Both packages have `preview` and `latest` tags. CLI `latest` changed from `0.0.0-stage`
  to experimental `0.3.2-alpha.0`; the user chose to proceed without restoring it.
- Existing ZIPs and Git tags are unchanged. Registry installation on an actual Windows machine
  has not yet been verified.

### Publication record: November 12, 2026

Following approval, Core `0.3.1-site.1`, Command `0.1.0`, site-generation `0.1.0-site.3`,
and CLI `0.3.2-alpha.1` were published from source commit
`e297c3cbfe1eacf96609da0c0e3fa46bb6ba1d41`, in dependency order. At publication, their `preview` tags pointed
to these candidates; existing `latest` tags were preserved. Styles `0.1.0` was already published.
All [npm CLI CI](https://github.com/matralang/matra/actions/runs/43127441219),
six [distribution CI](https://github.com/matralang/matra/actions/runs/43127441245) targets,
and [portable CI](https://github.com/matralang/matra/actions/runs/43127441444) passed.

- Core integrity: `sha512-FIV721ltIYt8Mwyhn6aI6C+gAIR/X81LvMxqpmH97FJ2Et7LhnmklBMfnKMiZg2NMx534E6Jicna8WiwjtZ3Zw==`
- Command integrity: `sha512-u3TR7t6fzevxw818+DuoOezqqse6kW6PmYq7QNfve5p6rc5ZqgPZ88p8axkvlLtANjiUk4n+JAjZVtSz1flfrQ==`
- site-generation integrity: `sha512-jWgjfG7i247ge8IB6juGpuM3O1b7eVh2pHSflT2rxVALNTciXjHA9S5oojdg6oMWECvfAlhBvGzeo3ZUx08TQg==`
- CLI integrity: `sha512-Eszw10KYemu0VIw4CORQzCfbURWrK0AFq9FxE2l2n5b3kDaNsKsriUkWSKCkLtolBgy4pNjNua1a1uxgNJmLOA==`
- Styles integrity: `sha512-wwaL93dZ83xir5ygumYpcD/2DHwyuS9XxJ/Y2ar4oINthOWOlyb1Y+s+dD+SZnKolHRifDfgFF7HvzoBLiHzLw==`

On macOS with Node.js 24.17.0 / npm 11.13.0, CLI alone was installed globally into a temporary
prefix from the registry. The registry tarball integrity matched, and `matra --version`, init,
build, and dev passed. Registry installation and interactive operations on a physical Windows
machine remain unverified. Only npm packages were published; no website deployment, existing ZIP,
or Git tag was changed.

### Core browser publication record

On November 12, 2026, following approval, Core `0.3.1-site.2` was published from source commit
`c483462263bf5ef7abada1bcca556d03a3f5d11c`. `preview` points to this version, while `latest`
remains `0.3.0`. No other packages, website deployment, existing ZIPs, or Git tags were changed.
[npm CLI CI](https://github.com/matralang/matra/actions/runs/43144528020),
[distribution CI](https://github.com/matralang/matra/actions/runs/43144527886), and
[portable CI](https://github.com/matralang/matra/actions/runs/43144527820) passed.

- Core integrity: `sha512-WulRgpt6STO9WgM5Sw06qzPQlUIIPvwyKSTTgsDtDORtAzruRwI8tadFaSluWBT5lkfgufrvIfXRARr1qkkl8w==`
- On macOS with Node.js 24.17.0 / npm 11.13.0, a fresh consumer installed the package from
  the registry and checked synchronous and asynchronous browser entries and a JavaScript block.
  Registry integrity matched the previously verified tarball.
- The minified, ESM-split Core-only sample measured 16,045 initial bytes, 122,139 additional
  bytes, and 138,184 bytes total. Full website and Worker sizes and browser behavior are unverified.

### Matra component candidate and publication record

The following npm candidates include function-style Matra components and were published on November 12, 2026.
The preparation contract and checks follow; publication results are recorded at the end.

| Package | Candidate version | Related packed dependencies |
| --- | --- | --- |
| `@matra/core` | `0.3.1-site.3` | Compiler ABI remains `matra-value-1` |
| `@matra/site-generation` | `0.1.0-site.4` | Core `^0.3.1-site.3`, HTML `^0.3.1-site.0` |
| `@matra/cli` | `0.3.2-alpha.2` | Core `0.3.1-site.3`, site-generation `0.1.0-site.4` |

Command `0.1.0`, HTML `0.3.1-site.0`, and Styles `0.1.0` will not be republished.
Published Command depends on Core `^0.3.1-site.1`, which accepts the candidate Core.
Verify actual resolution using the published Command/Styles tarballs and the three candidate packages
in an isolated npm installation. These candidate versions were unused in the registry when preparation began;
recheck immediately before publication.

Define `fn Card(props, children) { ... }` in `.matra` files registered through `site.components`;
pages and layouts call `Card({ title: "Heading" }, [p { "Body" }])`.
Components expand to ordinary HTML. Shadow DOM, new grammar, and direct JavaScript page registration are excluded.
Packed installation checks cover dependency versions and Core resolution, init/build/install/dev,
components in Markdown layouts and executable pages, nesting, escaping, basePath, and preservation of old
HTML/manifests on cycle errors.

Before publication, commit and push changes, fix a clean candidate commit, and check all four updated npm CLI CI
configurations, six distribution targets, and portable CI. Local checks do not establish success on other OS/Node.js versions.
Preparation does not modify existing ZIPs, Git tags, website deployment, or npm tags.
After separate approval, publish Core, then site-generation, then CLI using `preview`, preserving `latest`.
Unlike the older command example above, do not publish Command for this candidate.
After publication, install CLI alone from the registry and verify again.

#### Local preparation verification

On macOS arm64 / Node.js 24.17.0 / npm 11.13.0, packing the three candidates,
isolated global installation with registry Command/Styles tarballs, and the smoke checks above passed.
HTML `0.3.1-site.0` also came from the registry. CLI, site-generation, and Command all resolved
Core to candidate `0.3.1-site.3`.
The 40 related tests, `pnpm run lint` (including build/type checks), and `git diff --check` passed.
The Core tarball includes the new API declarations and compiler; compiler manifest version, ABI, hash,
and Stage 2/3 equality record were checked.
Windows, Node.js 22, and remote CI remain unverified for this candidate.
Verified tarball integrities follow. Reverify after candidate changes or repacking.

- Core: `sha512-6/T6kS8NqlLZ7P5UhXmDz6zRmYENkuy85TKJaKPT9zHkqRhx6Y9pK3xycnPBTF/4KQ4f1GXvaD7G+1la7Yzc5Q==`
- site-generation: `sha512-DTFuQuiKGI048SbBq87GR5k40cJMDAQ4mFKh3I2dOxJsabooHcZqsHNPBbShlGR3oj+rhk1XVb8rkdlU/ajK/Q==`
- CLI: `sha512-quUxdEFH1M7F0NYWIxA0HCzh6BBn34miVItoBMBSkGZ4XFwLFiSn8KQ6KZr8m4om28qhb0ZvTMb3RVVpuKRRDA==`

#### Publication results

Following approval, all four [npm CLI CI](https://github.com/matralang/matra/actions/runs/43153547957)
configurations, six [distribution CI](https://github.com/matralang/matra/actions/runs/43153547942)
targets and provenance checks, and six [portable CI](https://github.com/matralang/matra/actions/runs/43153547928)
configurations passed for candidate commit `47d59b182b0617f10e96b2a870db68d08af9ef64`.
The non-interactive Core publication stopped at npm's additional authentication requirement;
the user completed publication interactively.
Registry versions, dependencies, and integrities were checked for all three packages,
and downloaded tarball bytes matched the previously verified candidate tarballs.

- All three `preview` tags point to the candidate versions above.
- `latest` remains Core `0.3.0`, site-generation `0.1.0-site.0`, and CLI `0.3.2-alpha.0`.
- On macOS arm64 / Node.js 24.17.0 / npm 11.13.0, CLI `0.3.2-alpha.2` alone was installed
  globally from the registry into a temporary prefix. Version, init/build, site install/build,
  nested components, escaping, basePath, and dev HTTP 200/body checks passed.
- Registry installation and interactive operations on a physical Windows machine remain unverified.
  No website deployment, existing ZIP, or Git tag was changed.

```sh
npm install --global @matra/cli@0.3.2-alpha.2
```

### Direct JavaScript page registration candidate and publication record

Core `0.3.1-site.4`, site-generation `0.1.0-site.5`, and CLI `0.3.2-alpha.3` were published on November 12, 2026.
The preparation contract and checks follow; publication results are recorded at the end.
The new `generateSite()` and `buildMatraProgram()` APIs pass JavaScript routes, sources, layouts,
and data into components without intermediate Markdown. File-based builds, grammar, and compiler ABI remain unchanged.
Do not republish Command `0.1.0`, HTML `0.3.1-site.0`, or Styles `0.1.0`.

Pack candidates and verify isolated npm installation with published dependencies, direct page registration,
props across multiple pages, escaping, absence of intermediate input files, and preservation of old HTML/manifests on failure.
Retain init/build/site/install/dev coverage. After the Windows/macOS × Node.js 22/24 npm CLI CI,
six distribution targets, and portable CI pass, proceed with approved publication in Core → site-generation → CLI order.
Update only `preview`; preserve `latest`, existing ZIPs, Git tags, and website deployment.
If additional authentication blocks publication, complete it interactively and recheck registry integrity
and CLI-only installation afterward.

Candidate lint, 52 related tests, `test:literate:package`, and isolated npm smoke checks passed.
The tested tarballs have these SHA-512 integrity values:

```text
@matra/core@0.3.1-site.4
sha512-wTam4blLSwrcTGyqqmOt1BNFUXOAbbvs2q6VdRcGZkTMr09mPxM2WWDLAIU3PDCOu8FyqpajOqXwMhz6l6/mIA==
@matra/site-generation@0.1.0-site.5
sha512-6hwjWxhYd2lPpbJ3pUgJT5U9qSIEcB0SeM57Iu2MMKor66evMvSuGpzYviez8GIkyfs/gG58iV0QVO/Bb+Pvzw==
@matra/cli@0.3.2-alpha.3
sha512-xfAO4F+42CV03FdOwtM/fBnS17z3M1/84FTzuMVYtOD3d0QoKt0pCPFXhVOwKj6iBJDELSGlrKCgUk1IPmN8gA==
```

#### Direct page registration publication results

All four [npm CLI CI](https://github.com/matralang/matra/actions/runs/43158810145) configurations,
six [distribution CI](https://github.com/matralang/matra/actions/runs/43158810098) targets and provenance checks,
and six [portable CI](https://github.com/matralang/matra/actions/runs/43158810116) configurations passed
for candidate commit `75b9713773b2b67fbd8787982a09555a4e5900bb`.
Non-interactive Core publication stopped at npm's additional authentication requirement;
the user published all three packages interactively.
Downloaded registry tarball bytes and SHA-512 integrities matched all three verified candidates above.

- All three `preview` tags point to the published versions above.
- `latest` remains Core `0.3.0`, site-generation `0.1.0-site.0`, and CLI `0.3.2-alpha.0`.
- On macOS arm64 / Node.js 24.17.0 / npm 11.13.0, CLI `0.3.2-alpha.3` alone was installed globally
  from the registry into a temporary prefix. Dependency versions and Core resolution, version, init/build,
  site install/build, nested components, escaping, basePath, and dev HTTP 200/body checks passed.
- The same installation passed direct API checks for two pages, props, escaping, absence of intermediate
  input files, and preservation of old HTML/manifests on invalid source.
- Registry installation and interactive operations on a physical Windows machine remain unverified.
  No website deployment, existing ZIP, or Git tag was changed.

```sh
npm install --global @matra/cli@0.3.2-alpha.3
```

### Stable release candidate 0.3.2

This candidate publishes CLI `0.3.2` as a stable npm release. It is functionally identical to the
published `0.3.2-alpha.3` (candidate commit `75b9713773b2b67fbd8787982a09555a4e5900bb`) and only
updates versions and documentation. Grammar, the `matra-value-1` compiler ABI, file-based builds,
and the direct page registration API are unchanged.

| Package | Candidate version | Notes |
| --- | --- | --- |
| `@matra/core` | `0.3.1` | Stable release functionally identical to `0.3.1-site.4` |
| `@matra/html` | `0.3.1` | Keeps the Core peer range `^0.3.0 \|\| ^0.3.1-site.0` |
| `@matra/site-generation` | `0.1.0` | Depends on Core `^0.3.1` and HTML `^0.3.1` |
| `@matra/cli` | `0.3.2` | Dependencies pinned to the candidate versions |

Command `0.1.0` and Styles `0.1.0` are not republished. The published Command's Core dependency
`^0.3.1-site.1` accepts the stable `0.3.1`. Because site-generation now depends on HTML `^0.3.1`,
HTML is also published as `0.3.1`. The [npm CLI CI](../.github/workflows/npm-cli.yml) was updated
to pack the HTML tarball as a candidate and include it in the isolated installation.

Publication happens only after separate approval, in the order Core → HTML → site-generation → CLI.
Because this is a stable release, packages are published without `--tag preview`, using the default
`latest` tag. This also corrects CLI's `latest` currently pointing at the experimental
`0.3.2-alpha.0`. The `preview` tags are left unchanged.

```sh
pnpm --filter @matra/core publish --access public
pnpm --filter @matra/html publish --access public
pnpm --filter @matra/site-generation publish --access public
pnpm --filter @matra/cli publish --access public
npm view @matra/core@0.3.1 dist.integrity
npm view @matra/html@0.3.1 dist.integrity peerDependencies
npm view @matra/site-generation@0.1.0 dist.integrity dependencies
npm view @matra/cli@0.3.2 dist.integrity dependencies
```

Before publication, freeze a clean candidate commit and confirm lint, the related tests, the four
npm CLI CI configurations, the six distribution CI targets, and portable CI. After publication,
install the CLI alone from the registry into an isolated prefix and re-verify dependency
resolution, version, init/build/dev, and integrity.

Known limitations and scope:

- Registry installation and interactive operations on a physical Windows machine remain unverified
  at publication time. This is recorded here as a known limitation; reports will be investigated.
- The build-tools ZIP channel remains an unsigned experimental distribution. The
  prerelease-only constraint in [verify-release.mjs](../packages/cli/scripts/verify-release.mjs)
  was lifted for the stable release, while tag match, clean checkout, and six-target verification
  requirements remain. Creating a ZIP Draft for `0.3.2` is a separate decision from the npm
  publication and still requires manual approval with Pre-release status.
  Existing ZIPs, Git tags, and the website are unchanged.

#### Local preparation checks

On macOS arm64 / Node.js 24.17.0, the four candidate packages (Core, HTML, site-generation, CLI)
were packed and installed globally into an isolated prefix together with the registry tarballs of
the published Command `0.1.0` and Styles `0.1.0`. Dependency resolution, version, init/build,
components, direct page registration, failure-output preservation, and dev smoke checks passed.
Of the 37 CLI tests, 36 passed and one was skipped. Markdownlint, biome, and `git diff --check`
also passed.
The verified tarball SHA-512 integrities follow; re-verify after any candidate change and repack.

```text
@matra/core@0.3.1
sha512-sjaQr1EJt84OVCHFdkl/3o5oRxZ+e7DOVzTfzW208o+ehol6PBPWrucNj4SyMLNqqh1RSxczoa6amngeciG0tw==
@matra/html@0.3.1
sha512-pUbM+NYUAEVJYSQxo7unupnsqFbUd7D9q+Eyg2j3xQ+ENz2sQpnRfEuv4XHUn/r2pnmhFTS7MF7eyGS18TRh8A==
@matra/site-generation@0.1.0
sha512-InBIgSfb6kUdZ4JJlTJJ2j9Zrd77BkWAX93/Woouaa5zw/HNL6HDpzmxQCQo9fbzoKmhPGQTmWm+IS27wIqUpA==
@matra/cli@0.3.2
sha512-fTPi/tpN1EUiKoQ31SjLSZkZLCKgPKovTXP7xYCsDZ9a0um9BNxUcIAJfHcwd6eog5cIMRBQWgpeG3GuHn7TDw==
```

#### Stable publication result

On November 21, 2026, the user published Core `0.3.1`, HTML `0.3.1`, site-generation `0.1.0`,
and CLI `0.3.2` to npm. The candidate commit was `e51e1f08321bb22fdcb283e50dfe5a75f0a1b807`.
The four [npm CLI CI](https://github.com/matralang/matra/actions/runs/44906871324) configurations,
the six [distribution CI](https://github.com/matralang/matra/actions/runs/44906871375) targets and
provenance checks, and [portable CI](https://github.com/matralang/matra/actions/runs/44906871397) passed.

- `latest` points to the stable versions above; the Core, site-generation, and CLI `preview` tags remain unchanged.
- Registry versions, dependencies, and integrities were checked, and the SHA-512 hashes of all four
  downloaded tarballs matched the verified candidate integrities above.
- On macOS arm64 / Node.js 24.17.0 / npm 11.13.0, CLI `0.3.2` alone was installed globally
  from the registry into a temporary prefix. Dependency versions, Core and HTML resolution,
  version, init/build, and dev HTTP 200 and body checks passed.
- Registry installation and interactive operations on a physical Windows machine remain unverified.

### Blog npm candidate 0.3.3

This is the **pre-publication** preparation record from 2026-12-01. The blog feature originated in
commit `61f1eee` and was applied to the candidate branch as `5cceba9`; the final release commit had
not yet been frozen. The following candidate versions were free on the public registry at that time.
Preparation does not publish packages, change dist-tags, create Git tags or release ZIPs.

| Package | Stable candidate | Installation |
| --- | --- | --- |
| `@matra/site-generation` | `0.2.0` | CLI dependency or local JavaScript API |
| `@matra/styles` | `0.2.0` | CLI dependency or standalone article CSS |
| `@matra/markdown-unified` | `0.1.0` (first release) | Site-local opt-in only, not a CLI or Core dependency |
| `@matra/cli` | `0.3.3` | Pins site-generation and styles to `0.2.0` |

Do **not** republish Core `0.3.1`, HTML `0.3.1`, or Command `0.1.0`. Verification uses their exact
published tarballs, checked against registry integrity, not the current workspace sources. The
preset's optional site-generation peer is `^0.2.0`: a site using the global CLI can install just the preset.

#### Verified candidate integrities

```text
@matra/site-generation@0.2.0
sha512-b7oNWssNueyFdHCeD0YmoZ46sr9yaRLeqt49qG0vHlyGHlhCeLRXUZKZ25xW/eLc9tDR/nlqFbU5EVFw6PRM8A==
@matra/styles@0.2.0
sha512-nxBwUGyRFiadcvfdU4G+FPyeVBdsF6ua/BO5Fc9veJPuDSnKNx7pY0PKe9Psc29LD7uBBpUTN9hLZNdzNtb3iA==
@matra/markdown-unified@0.1.0
sha512-+IvPUM0uYsiOFL/E5v1NkwT/DuV6XWtIAqvA3fIr8QC4LUxxE2FWxg1WLQ47CqQ2YeaClvkHzRsdDjaCdn+cvA==
@matra/cli@0.3.3
sha512-9wjUxK4CsxBTRFRBfDJ13eFJvfdxt/zx2GiI7+zKQuVQ1+h00yDQd6x28bt/2eookm8cU7E46VWrqviAPZwUCw==
```

The [first distribution CI run](https://github.com/matralang/matra/actions/runs/46535682223)
failed on Windows x64 and arm64: the native directory watcher aborted on a short (8.3) path
while running the blog preview test. The CLI now passes a canonical directory path to the watcher.
Only the CLI tarball was replaced; use its revised integrity above, not the first candidate.

The [verification workflow](../.github/workflows/npm-cli.yml) packs the four candidates,
fetches the three registry tarballs, and invokes `npm run verify:npm-cli` with the seven archive paths.
See the [local reproduction commands](./build-tools-release.ja.md#tarballを検証する).
The same candidate bytes passed on macOS arm64 with Node.js `22.23.5` / npm `10.9.9` and Node.js
`24.17.0` / npm `11.13.0`. Both runs verified isolated CLI installation, basic and blog builds,
scoped CSS and 404 output, absence of the optional preset by default, then site-local preset installation,
heading IDs, MathML, GFM, rewritten links and `site dev` HTTP output. A local JavaScript consumer
also verified strict peer resolution, public exports, named templates, the Markdown hook and failure atomicity.

Before any publication, freeze a clean candidate commit, check the four npm CI configurations, six
distribution targets and portable CI, reconfirm unused versions, publish permission and the candidate
integrities, and obtain separate approval. Reverify any changed tarball. Local checks do not establish
remote CI success, Windows hardware coverage, or successful registry installation of unreleased packages.
Only after approval, publish these verified tarballs with `npm publish ./<verified-file>.tgz --access public --tag latest`,
in the order **site-generation → styles → markdown-unified → CLI**. Leave `preview` untouched.
Compare each registry `dist.integrity` and `dist-tags.latest` with the approved candidate, then install
CLI `0.3.3` alone from the registry in a clean environment and repeat the blog build/preview with the
site-local `0.1.0` preset. Do not count local tarball installation as this post-release check.

#### npm publication result

The four packages above were published to npm `latest` on 2026-12-01. Their registry integrities
matched the verified candidates, and existing `preview` tags were unchanged. On macOS arm64 / Node.js 24,
CLI alone was installed from the registry and a blog with a site-local preset passed build and dev checks.
No Git tag, GitHub Release or ZIP was published. Registry installation and interactive operations on
physical Windows hardware remain unverified.

### Markdown preset 0.1.1 npm candidate

Only `@matra/markdown-unified@0.1.1` is a candidate. It includes the KaTeX `katexStrict` setting and
legacy HTML migration example from `f3e29e3`, while retaining default MathML, `trust: false`, and
raw HTML escaping. CLI, site-generation, Core, HTML and math packages are not release targets.
In particular, do not pack or publish the checkout's unpublished Core changes as version `0.3.1`.
Existing `^0.1.0` consumers can update, but configuration and plugins require the JavaScript factory.

The candidate tarball integrity is:

```text
sha512-WLVVoswy/C3K3oBGlp4bVfX6nEOdIayJ1v5f75N+2X2ljspOJAkonzfODBEmmix+8nkeLA0Lr8lss59+uynHMQ==
```

On macOS arm64 / Node.js 24.17.0 / npm 11.13.0, isolated installations used the candidate with
registry CLI `0.3.3`, styles `0.2.0`, Command `0.1.0`, Core `0.3.1`, site-generation `0.2.0`
and HTML `0.3.1`. Blog build/dev passed; a separate consumer using the published generator verified
default warnings, `katexStrict: "ignore"`, MathML, and invalid-math errors. Relevant repository tests
and lint passed. Node.js 22, Windows, and remote CI on the candidate commit remain unverified.

Before publication, freeze a clean candidate commit, check all four
[npm CI](../.github/workflows/npm-cli.yml) configurations, and reconfirm version availability, publish
permission and tarball integrity. Reverify after any change and repack. **Only after separate approval**,
publish the verified tarball with `npm publish ./<verified-file>.tgz --access public --tag latest`.
Then compare registry integrity and `latest` and verify the published preset with the published generator
in a clean consumer. npm publication, Git tags and ZIP releases are separate operations.

#### 0.1.1 publication result

On 2026-12-01, the tarball from candidate commit `6ef1ef3158efdbc0f574abf0d1b5127b46bfbde6` was
published to npm. The user completed additional authentication interactively. Registry integrity
matches the candidate above and `latest` is `0.1.1`. The
[npm CI](https://github.com/matralang/matra/actions/runs/46550681106) passed on macOS and Windows
with Node.js 22 and 24. On macOS arm64 / Node.js 24, direct registry installation of the preset and
published generator verified strict warning controls, MathML, HTML escaping, and invalid-math errors.
Registry installation and interactive operations on physical Windows hardware remain unverified.
No Git tag, GitHub Release or ZIP was published.

### site-generation 0.2.1 npm candidate

The only release target is `@matra/site-generation@0.2.1`. Setting
`includeDocumentsInTemplates: false` omits the template document list while retaining the default behavior,
Markdown processing, and output management. Use registry Core `0.3.1` and HTML `0.3.1`; do not publish
the unreleased Core changes. Published CLI `0.3.3` pins site-generation `0.2.0`, so this update targets
the direct registration API.

On macOS arm64 / Node.js 24, the candidate tarball and published Core and HTML passed isolated installation
and checks for the new option, output, CLI build/dev, and the preset. The candidate integrity is:

```text
sha512-2t9C+OXcOjqBPNnxBA6PIhXotqb7A1KjmLbkhrW7hhYiGBaY0uTqLUAm0IsyvjbI4iks3y6rCU5JF8uTAsfGsw==
```

Before publication, confirm a clean candidate commit, all four npm CI configurations, version availability,
and publish access, then publish the verified tarball. Afterwards verify registry integrity, `latest`, and an
isolated installation.

#### 0.2.1 publication result

On 2026-12-03, the tarball from candidate commit `25bc8885c56a6e64c95d9a51cd1f5d221ba91322` was
published to npm. The user completed additional authentication interactively. Registry integrity matches
the candidate above, `latest` is `0.2.1`, and the existing preview tags are unchanged.
All four [npm CI](https://github.com/matralang/matra/actions/runs/47069764700) configurations,
[distribution CI](https://github.com/matralang/matra/actions/runs/47069764800), and
[portable CI](https://github.com/matralang/matra/actions/runs/47069764621) passed.
On macOS arm64 / Node.js 24, an isolated registry installation verified the default document list,
the empty list when omitted, and Markdown output. Registry installation and interactive operations on
physical Windows hardware remain unverified. No Git tag, GitHub Release or ZIP was published.

### HTML child arrays npm candidate

The targets are HTML `0.4.0`, site-generation `0.3.0`, markdown-unified `0.1.2`, and CLI `0.4.0`.
HTML child arrays are recursively flattened rather than rendered as JSON. HTML and site-generation
use new minor versions to avoid automatic updates for existing consumers. The preset accepts both
site-generation `0.2.x` and `0.3.x` as an optional peer; the CLI pins the new HTML and site-generation.
Use published Core `0.3.1`, Command `0.1.0`, and styles `0.2.0` from the registry.
Verify isolated candidate installations and CI before publishing HTML, site-generation,
markdown-unified, and CLI in that order. Git tags, GitHub Releases, and ZIPs are not included.

On macOS arm64 / Node.js 24, isolated installation verified CLI build/dev, child array output, and
the preset with both the new and old site-generation. The candidate integrities are:

```text
html:             sha512-nfEDusyucEnu7KfSHblqA5u/DotfYT2dMjlFOti232ulb3ibtbkpt8F5KyBZfSsg37RAgxda19IcOY2Oq7w8vA==
site-generation:  sha512-K+VOMFuJeWzA2XIxk+aTMuvPeZVg+n9USLWnChuNfpuXCNgiMdzt7ECsqmuXzY28q1Y8OlsmgjT5QlygiExbKw==
markdown-unified: sha512-BspKPdPnf2bSJhoo/GdiC+qu4seS1CcZXfS9o6yiVIGisCYDt8msyG5ZN6c3GF0ONiYmxKpd4r9jL7+gL+elCQ==
cli:              sha512-pYKDUMx4ybbHpGG+yMF4CZOvdNQZqNbJeS84AkztEQZJ45zDyCX3m3+3H69mUqUX6pdrqwdqj0YKtvof7Py0Dg==
```

#### Publication result

On 2026-12-03, the four packages were published to npm from candidate commit
`f627b19934eb5ca74c8b2e904f3f699b3f7b3771`. The user completed additional authentication interactively.
Registry integrities match the candidate; each `latest` points to the candidate version and existing
preview tags are unchanged. [npm CI](https://github.com/matralang/matra/actions/runs/47113770292),
[portable CI](https://github.com/matralang/matra/actions/runs/47113770267), and
[distribution CI](https://github.com/matralang/matra/actions/runs/47113770178) passed.
The distribution CI passed after retrying a macOS Intel compiler-generation timeout.
On macOS arm64 / Node.js 24, isolated registry installations verified the CLI-only blog build,
packed build/dev, child array output, and preset compatibility with both generator versions.
Registry installation and interactive operations on physical Windows hardware remain unverified.
No Git tag, GitHub Release, or ZIP was published.

### npm candidates for Core grammar and focus indicators

The candidates are Core `0.4.0`, Command `0.2.0`, Graphics `0.2.2`, HTML `0.4.1`, site-generation `0.4.0`,
styles `0.2.1`, markdown-unified `0.1.3`, and CLI `0.5.0`. Previously unpublished Core changes
include breaking changes to document grammar and APIs. They also add unquoted markup attribute
references; styles adds a focus indicator. See the [grammar specification](./grammar.md).

CLI dependencies are updated to use the new Core and styles. HTML's Core peer and the Markdown
preset's site-generation peer and Graphics' Core peer retain their previous ranges and accept the new versions.
Before publication, verify each tarball in isolation and check npm, distribution, and portable CI
for the candidate commit. Publish the verified tarballs to `latest` in dependency order.
Git tags, GitHub Releases, and ZIP publication are out of scope.

On macOS arm64 / Node.js 24, isolated installation verified CLI build/dev, markup attribute
references, the focus indicator, and preset compatibility with the older generator. The verified
Graphics candidate was also tested with both published Core `0.3.1` and candidate Core `0.4.0`.
The verified candidate integrities are:

```text
core:             sha512-mdXijtl8FfkM8r3ZkGMBJRfWbEen1xKZv0urN37OFePMKvdkne3tNxMaRXkI0BJoiESqmbfdGO6umykflLqRig==
command:          sha512-8WiJITr+iMLVOP71cfeI+yIv5yfRzYj3Pfb1BYito2ad+j84p1iVpQUHp6rZM09e0omgsuSA3CMLKeH2F2gTLg==
graphics:         sha512-cptnIE+B++21hbNsge0nZHlB5DZHiSJxca2adkzwQaKQAzZGrb+icZ9CimFTpWSuOUXqSr2d4RgleCW4Zk3rMQ==
html:             sha512-WxtNOD7NR+HG0StfGPJBDmSdLVKYYfgllQItgFkeG8+1VpfhNx+wWPDMsrT1t53GKTmxhnxKntfqXufOFoojlQ==
styles:           sha512-szkYV2i9Q2qEEVde+z4hZVQnlK4YSmxC63GBiLFH3DcoAYndn/ly7rP0j77Ta8tFfN5LMwIPOnTivinlKqubbg==
site-generation:  sha512-ej4OwMkLs1cGQoGhCwhvMGEjQK/Qp6T1O3LIOL//JelynDoi9DO6935gW1n7vhb5AmZVWB/DhXJIlltTr7CHaQ==
markdown-unified: sha512-oyXXxkPKLxNou0pKIlhQTShjEGA9v0WPpi24BnQgTH6JJkgSCgJGn4i2poJJriHCp0pPqE/NisCUn7LtiiZgOw==
cli:              sha512-pL5Qc40qXQdEtg8VMenkzrH1QsFj9+cV7BGXNxRQiqVrLVrHnXPSLMTozpNxReb5CGpgwkIBDgoxn7omvhrVqg==
```

#### Publication result

On 2026-12-04, the eight packages were published to npm from candidate commit
`59b3cef1003d0674f96c624b8015f14b9f3dfdb8`. The user completed additional authentication in a terminal.
Registry integrities match the candidates, and each `latest` points to the candidate version.
[npm CI](https://github.com/matralang/matra/actions/runs/47241923569),
[distribution CI](https://github.com/matralang/matra/actions/runs/47241923700), and
[portable CI](https://github.com/matralang/matra/actions/runs/47241923647) passed.
On macOS arm64 / Node.js 24, a registry installation of the CLI alone verified init/build,
markup attribute references, and the focus indicator. Published Graphics and the Markdown preset
were also verified. Registry installation and interactive operations on physical Windows hardware
remain unverified. No Git tag, GitHub Release, or ZIP was published.

### npm candidates for markup attribute member references

The candidates are Core `0.4.1` and CLI `0.5.1`. Core compatibly extends markup attributes
with dotted member references, and the CLI pins the new Core. The existing Core dependency
range in site-generation `0.4.0` accepts the new version. After isolated tarball verification
and candidate-commit CI, publish Core and then CLI to `latest`. Git tags, GitHub Releases,
and ZIP publication are out of scope.

On macOS arm64 / Node.js 24, isolated installation of the candidates with published dependencies
verified CLI site builds, markup attribute member references, and HTML escaping. Candidate integrities:

```text
core: sha512-gF/e/xTFzzAY8SDbHNmlFUBERmt9YdPGh3lrl1tUziPMImvMjKNAGxgjacbmcPj7NhZghwIv5RZO0C/EPY8F2Q==
cli:  sha512-nBMIWlTRol86WkEr+1oCWaM/IPIRZa2V++EKLuxyqRWqsRgxsYLwl88knulOhkcNXEGykg1cMvw80K+CXdkS9A==
```

#### Publication result

On 2026-12-04, both packages were published to npm from candidate commit
`322a42aae33dbc48b9d2b9f73f632e7831070ac3`. The user completed additional authentication in a terminal.
Registry integrities match the candidates and each `latest` points to the candidate version.
[npm CI](https://github.com/matralang/matra/actions/runs/47255155862),
[portable CI](https://github.com/matralang/matra/actions/runs/47255155868), and
[distribution CI](https://github.com/matralang/matra/actions/runs/47255155924) passed.
Cancelled macOS jobs in npm and portable CI were rerun.
On macOS arm64 / Node.js 24, an isolated installation of the published CLI verified markup
attribute member references and HTML escaping. Registry installation and interactive operations
on physical Windows hardware remain unverified. No Git tag, GitHub Release, or ZIP was published.

### npm preview candidates for site hooks

The candidates are `@matra/site-generation@0.4.1-preview.0`,
`@matra/markdown-unified@0.1.4-preview.0`, and `@matra/cli@0.5.2-preview.0`.
Trusted JS hooks can register pages and transform Markdown in both `site build` and `site dev`.
The preset peer range includes the generator preview while retaining compatibility with stable releases.
Core, HTML, Command and Styles are not republished.

On macOS arm64 / Node.js 24, isolated installation of the candidates with published dependencies
verified build, dev, output preservation on hook failure, and the preset/generator peer resolution.
Candidate integrities:

```text
site-generation:  sha512-uDXOS/nNrhusc7hoB+W6IAoEW9SxOVOQrdxZuWtwMbyQHCFCt0W6jYF8guBW7gDYuDPDo7iZxS5PL37X5x/7LQ==
markdown-unified: sha512-RZcCRJrKFE00YyufxiCkzT6lVlddMyL7TlgB64uMnQlqFsZxmIps5ChrYKOZoTdShnOwL6Y/9aBMMuU3gLf6RQ==
cli:              sha512-LwJBosMwO03k9OrIjXWTK+z4+ZOY5mc7LgQCgy01QfYrtO7qQN3PI+hp9mpdja1x5b+V2elQbqN59x+TIt/rpA==
```

After isolated package verification and candidate-commit CI, publish the generator, preset and CLI,
in that order, to npm's `preview` tag. Do not change `latest`, Git tags, GitHub Releases, ZIPs or the website.
Verify registry integrity, dist-tags and an isolated installation after publication.

#### Publication result

On 2026-12-04, the three packages from candidate commit `f71d992694d7066cf45c1205e6f7b50694571efa`
were published to npm's `preview` tag. The user completed additional authentication in a terminal.
Registry tarballs match the verified candidates byte for byte; each `latest` tag remains unchanged.
[npm CI](https://github.com/matralang/matra/actions/runs/47273441403),
[distribution CI](https://github.com/matralang/matra/actions/runs/47273441497), and
[portable CI](https://github.com/matralang/matra/actions/runs/47273441622) passed.
On macOS arm64 / Node.js 24, an isolated registry installation of the CLI alone verified hook build,
dev and watched rebuilds. The published generator and preset also installed with strict peer resolution.
Registry installation and interactive operations on physical Windows hardware remain unverified.
No Git tag, GitHub Release or ZIP was published.

### Site hook improvements npm preview

On 2026-12-04, the following three packages from candidate commit `0273ab6` were published
to npm's `preview` tag. The user completed additional authentication in a terminal.

- `@matra/site-generation@0.4.1-preview.1`
- `@matra/markdown-unified@0.1.4-preview.1`
- `@matra/cli@0.5.2-preview.1`

Local lint, related tests, and isolated candidate tarball verification passed. Registry integrity
and tarballs match the verified candidates, and each `latest` tag remains unchanged. On macOS arm64 /
Node.js 24, the published CLI's build, dev, asset watching and redirects were verified, as was strict
peer resolution for the generator and preset. Registry installation and interactive operations on
physical Windows hardware remain unverified. No Git tag, GitHub Release or ZIP was published.

### Site hook improvements npm stable release

`@matra/site-generation@0.4.1`, `@matra/markdown-unified@0.1.4`, and `@matra/cli@0.5.2`
are published to npm's `latest` tag as stable releases. Directory registration in the assets hook
and incremental builds in `dev` are recorded as
[future site-generation improvements](./site-generation.md#potential-follow-up-improvements)
and are not release requirements. The existing `preview` tags remain unchanged.
Git tags, GitHub Releases and ZIPs are out of scope.

#### Publication result

On 2026-12-04, the three packages from candidate commit `254576527f2a284856af1823c42245984a578b4c`
were published to npm. The user completed additional authentication in a terminal. Registry verification
confirmed all three packages; their integrity values match the candidate tarballs, each `latest` tag
points to the stable version, and the existing `preview` tags remain unchanged.

```text
site-generation:  sha512-IGqjKFYjHaiBNxHre5ERyTr0dB5SDvXfdsECr17ZamSh+v4lgb/07RRcz7vpcXCtm8dfa4r3ub0ZHI3vjA/eTw==
markdown-unified: sha512-32ojh9OqWpsVldoCYgJFn/fqP/xlm+aQ2FHHFWV2k4EMjvrQJEgntp2ZwT64aYR60WU9CR5q7dCyC128j/Q3Yw==
cli:              sha512-k7Pm/4jgcDgoE3kijFjZOumtyi+4C6jIOGQwAaoS7FPAnejyoI+dj11ZXFh9n0kK/soskKU2AnWqdDv81/hfIQ==
```

[npm CLI CI](https://github.com/matralang/matra/actions/runs/47302291050),
[portable CI](https://github.com/matralang/matra/actions/runs/47302291133), and
[distribution CI](https://github.com/matralang/matra/actions/runs/47302291280) passed.
Related tests and lint passed, as did strict-peer installation of the candidate tarballs and the CLI
version check. No Git tag, GitHub Release or ZIP was published.

### Morphion document profile npm candidates

Prepared on 2026-12-10 for publication to `latest`: Core `0.5.0`, HTML `0.5.0`, Command `0.3.0`,
site-generation `0.5.0`, markdown-unified `0.1.5`, CLI `0.6.0`, and Graphics `0.2.3`.
The candidates include document nodes with tag, props and children, common zero-based children
operations for all nodes, `Morphion.get/has/with`, and node-syntax calls to registered components.
See the [Morphion migration guide](./morphion-migration.md) for breaking changes and migration examples.
HTML requires Core `^0.5.0`; the preset adds generator `^0.5.0` while retaining older generator support.

In the user's terminal, all 357 Core tests and 332 Seed/Wasm tests passed.
Stages 1 through 3 passed grammar conformance and portable file I/O verification.
Stages 2 and 3 were also regenerated without their caches and were byte-identical; Stage 1 used its cache.
On Node.js 24.17.0, related tests, lint, type checks and strict-peer isolated candidate installation passed.
Verification covered CLI init/build/dev, component rendering, site hooks, the blog template, and the preset
with both new and old generators. The published candidate Core bundles a compiler with identical Stages 2 and 3.
Post-publication registry verification and candidate-commit CI are still required.

Verified tarball integrities follow. Reverify if repacking changes these values.

```text
core:             sha512-4ua+kdk4Wd/08bif+lNn9P6d8Htw21ThWAa0spFYaxLJvLBngUz2slqRx/HzGbUzRa6g94ZwbuPGaJHmO/4dfw==
html:             sha512-8UJoOBRK/9DxK0d2CAHncnsWIHx1Hpa/OBQhjA6dpyFcACT0e2VE8P5qi4K/I2gD9zG9MA9V36+dLzMqHZaHuw==
command:          sha512-8Qztuk+2Mz0fUoHn2+Wy6Ue5Big7JHlLiArZYwFkbM1B1rBVgSF2EnDe2pM4qzoYiQckwMXno33k8ueb07S5Pg==
site-generation:  sha512-E9p6+KAtv5wYFO+WPz7f74ydWd4uWZbRYAx5t2KmHDzU86TBrpHcRHBQ9cFIRsuVHejcN5hu+xT8PsmpII0dMg==
markdown-unified: sha512-L2n+eoPR8Zjo9ihnNinuSZmjQPMxiKrzpAx80/OnqVF0OsPnslLuczSiFXB9u3pEiP3xHExB384S5pMw6ep0xA==
graphics:         sha512-0+OZYUB1NISIQ2MyVx3+8zpyiVQpBkrm81pBWSmtbLxJ8rta5QwInhlzlNBf77xPpSizzU8BLbjzM4EPDr1yxA==
cli:              sha512-x6XeLquxdE8601lRLW9yUPc06lTmCSR1ZPgTczDa893YRCwwje7zWKdsIDvLcAv1SPMXLzFEilLb1Rf578YC2Q==
```

Unimplemented or undecided Morphion kinds, generic normalization and exchange formats, and MathJSON
integration are deferred and are not release requirements. Styles, math and Kernel packages
are not published. Existing `preview` tags, Git tags, GitHub Releases, ZIPs and the website remain unchanged.

After isolated candidate installation, related tests and lint, and candidate-commit CI, publish the
verified tarballs in this order: Core, HTML, Command, site-generation, markdown-unified, Graphics, CLI.
The user completes additional authentication in a terminal; never send credentials through chat.
After publication, verify versions, `latest` tags and integrity, then install the CLI alone from the
registry into an isolated prefix and verify build/dev.

The initial candidate `6592732` passed npm and distribution CI, but portable CI stopped at the Graphics
Core peer range. With the user's approval, Graphics `0.2.3` adds `^0.5.0` while retaining older Core support
and joins the publication scope. Update the packed peer check and the old array-syntax component sample,
then reverify candidate-commit CI.
After the fixes, all 21 Graphics tests, lint, type checks, packed applied-route verification and packed
literate verification passed on Node.js 24. The release Graphics tarball also passed strict-peer
installation with Core `0.5.0` and SVG rendering checks.

#### Morphion document profile publication result

On 2026-12-10, the user completed additional authentication in a terminal and published all seven
packages from candidate commit `20449f57e9dc778d6497d5e2f6fd9084e5c6823d` to npm.
Registry versions and each `latest` tag were verified; SHA-512 hashes of all seven downloaded tarballs
match the verified integrities above. Existing `preview`, `next` and `site-preview` tags are unchanged.

[npm CI](https://github.com/matralang/matra/actions/runs/48453674501),
[portable CI](https://github.com/matralang/matra/actions/runs/48453674428), and
[distribution CI](https://github.com/matralang/matra/actions/runs/48453674606) all passed.
On macOS arm64 / Node.js 24.17.0, CLI `0.6.0` alone was installed from the registry into an isolated prefix.
Verification covered dependency versions, init, basic and blog builds, and a blog build after adding the
published preset. Basic and blog dev servers returned HTTP 200 and expected HTML; both test servers were stopped.
Registry installation and interactive operations on physical Windows hardware remain unverified.
No Git tag, GitHub Release, ZIP publication or website change was performed.

### Morphion migration diagnostic npm patch

Published Core only as `0.5.1` to npm `latest` on 2026-12-10.
The patch adds runtime hints for legacy empty arrays and node `.length` access, and corrects
migration-guide and grammar links. No other Core packages, Git tag, GitHub Release, ZIP,
website or VS Code Marketplace publication is in scope.

All 358 Core tests, the Rust seed empty-node diagnostic test, Biome and `git diff --check` passed.
Isolated installation of both the candidate tarball and the registry package verified the TypeScript
and Wasm diagnostics and preservation of an existing `length` prop.

The candidate tarball from source commit `98a06465de143d58956d06a4c9addc7fea25b76b` was published
after the user completed additional authentication in their terminal. The downloaded registry
tarball's SHA-512 is byte-identical to the candidate, and `latest` points to `0.5.1`.

```text
core: sha512-8piuXiJjWgAQIhsiru8lD1HQAE2IT+iLLEntf/mEzUYmZaa1/m+CvnhX9REcs0360NvOPH5iurb0De0d1/83RQ==
```

[npm CI](https://github.com/matralang/matra/actions/runs/48461581602),
[portable CI](https://github.com/matralang/matra/actions/runs/48461581642), and
[distribution CI](https://github.com/matralang/matra/actions/runs/48461582593) all passed.
The existing `next`, `preview` and `site-preview` tags remain unchanged.
No Git tag, GitHub Release, ZIP, website or VS Code Marketplace change was made.

### CLI 0.6.1 npm publication

CLI `0.6.0` pins Core `0.5.0` exactly. On 2026-12-10 CLI `0.6.1` alone was published
to npm `latest` to make the Core `0.5.1` migration diagnostics available through the CLI.
No other package was republished; Git tag, GitHub Release, ZIP and website were not changed.

Related tests and lint passed on Node.js 24.17.0. The Windows-only test was skipped locally.
Isolated verification with the CLI candidate tarball and registry dependencies covered dependency
versions, init/build/dev, site generation and preset compatibility. Installing the CLI candidate
alone into a separate prefix also resolved Core `0.5.1` and passed init/build.
For candidate commit `266d0d071345f84669c72b7e72a5ed6a6ac581d0`,
[npm CI](https://github.com/matralang/matra/actions/runs/48464590406),
[portable CI](https://github.com/matralang/matra/actions/runs/48464590483), and
[distribution CI](https://github.com/matralang/matra/actions/runs/48464590477) all passed.
The user completed additional authentication in their terminal.

Registry `latest` points to `0.6.1` and the existing `preview` tag remains unchanged.
The published tarball is byte-identical to the verified candidate and pins Core `0.5.1`.
On Node.js 24.17.0, installing CLI alone from the registry in an isolated prefix verified
Core resolution, init/build, and the dev server HTTP response.
Registry installation and interactive operations on physical Windows hardware remain unverified.

```text
cli: sha512-iXyWX6G7wKxAELSqB7rgTkryPgY0JCiJoDPL+ngqZE1tIrMhLTIkCgwgDQ4d16XMBgw/znUy64979WnHhbsLUw==
```
