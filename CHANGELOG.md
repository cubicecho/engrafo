# [7.0.0](https://github.com/cubicecho/engrafo/compare/v6.0.0...v7.0.0) (2026-12-24)

* feat!: upload an import to the bucket in parts ([2b33776](https://github.com/cubicecho/engrafo/commit/2b33776bcaf60891094e483e3e3c1e4c2f6701c7))

### Bug Fixes

* answer completing an import upload twice as a success ([df851fb](https://github.com/cubicecho/engrafo/commit/df851fb56c1513021eec7554199d1674b9ad9e95))
* answer starting an import twice with the same run ([463b9f5](https://github.com/cubicecho/engrafo/commit/463b9f5ece8693d1e2e07199402c190a78c2aa2d))
* keep a finished upload when the call that starts its import hangs or is dropped ([520e99c](https://github.com/cubicecho/engrafo/commit/520e99c054adad55693430534f9b27cc48c9396f))
* keep an import upload when a call to the server hangs or is dropped ([e62a3e8](https://github.com/cubicecho/engrafo/commit/e62a3e8fe5e10898a76ff01acfed65e83250e3c2))
* **server:** refuse text nested too deeply for tables, and read tables with no pipe ([0b3defd](https://github.com/cubicecho/engrafo/commit/0b3defd405dcd6b86eae5d40a85233a98670786c))
* try an upload again when the server fails, not only when it cannot be reached ([9f6f51e](https://github.com/cubicecho/engrafo/commit/9f6f51e922a3b38fa25f82c0da794247f97164ed))

### Features

* accept imports up to 50 GiB by default ([d0c36c3](https://github.com/cubicecho/engrafo/commit/d0c36c3111d35550e46c9fe82982ffa506de1206))
* **app:** show a document's tables on a tab, to copy or save as CSV ([a40fcf8](https://github.com/cubicecho/engrafo/commit/a40fcf89fe2d53eb0f5ab3211aa1b34c505f9767))
* read the tables in a document's Markdown text ([a892a07](https://github.com/cubicecho/engrafo/commit/a892a07620222741e61861cf508a24124c04d3ba))
* stream files from the server to the bucket in parts ([8843d44](https://github.com/cubicecho/engrafo/commit/8843d44db553d8d6e61f30522cbf50117a7d7860))

### BREAKING CHANGES

* the bucket's CORS rule has to expose the ETag header before
  an import works. RustFS, as the compose files set it up, and MinIO do so
  already; on AWS S3, Cloudflare R2 and Backblaze B2 it has to be added.
  In the GraphQL API, ImportUpload has uploadId, partSizeBytes and partCount in
  place of uploadUrl and uploadHeaders; signImportPart, completeImportUpload and
  abortImportUpload are new.

# [6.0.0](https://github.com/cubicecho/engrafo/compare/v5.1.1...v6.0.0) (2026-12-18)

* feat!: drop oidc_settings and the boot move from it ([119eda1](https://github.com/cubicecho/engrafo/commit/119eda15ba9707aedbc99f9878f22b7b77c0f338))

### Bug Fixes

* answer 500 for a static file that cannot be read, instead of exiting ([2c7e0f0](https://github.com/cubicecho/engrafo/commit/2c7e0f0ee8cb5931fbbc2ac46db51b2f6e1503ea)), closes [#95](https://github.com/cubicecho/engrafo/issues/95) [#94](https://github.com/cubicecho/engrafo/issues/94)
* **deps:** upgrade @cubicecho/agent-core to 7 ([ec4bd8a](https://github.com/cubicecho/engrafo/commit/ec4bd8ab9da0ca84437a98d6ff81894e4b528860))
* **vision:** refuse a page whose reply ends before the model is done ([16da374](https://github.com/cubicecho/engrafo/commit/16da374f0325f0dcf787dea88c8c4d5d970d8a42))
* **vision:** say the timeout is how long the model may go quiet ([5ca79a2](https://github.com/cubicecho/engrafo/commit/5ca79a2ae7e2784b87eee105693516276b45804e))

### BREAKING CHANGES

* oidc_settings is dropped without being read. An instance
  upgrading from before 5.0.0 with a provider paired from the app, or one whose
  provider was unreachable at its last 5.x boot, loses that pairing: start
  5.0.0 once first, or sign in by magic link and pair it again in
  Settings -> Sign-in. A provider set by OIDC_ISSUER is not affected.

## [5.1.1](https://github.com/cubicecho/engrafo/compare/v5.1.0...v5.1.1) (2026-12-17)

### Bug Fixes

* answer a missing hashed bundle with an uncached 404, not index.html ([5ac04cd](https://github.com/cubicecho/engrafo/commit/5ac04cddeda06c1d96e2129db82a16f184433621)), closes [#94](https://github.com/cubicecho/engrafo/issues/94)

# [5.1.0](https://github.com/cubicecho/engrafo/compare/v5.0.0...v5.1.0) (2026-12-17)

### Features

* **mcp:** serve /mcp through @cubicecho/mcp-host on both protocol eras ([ed9ecfa](https://github.com/cubicecho/engrafo/commit/ed9ecface78db0d3589175ba48e9e6ec91b347f8))

# [5.1.0](https://github.com/cubicecho/engrafo/compare/v5.0.0...v5.1.0) (2026-12-05)

### Features

* **mcp:** serve /mcp through @cubicecho/mcp-host on both protocol eras ([ed9ecfa](https://github.com/cubicecho/engrafo/commit/ed9ecface78db0d3589175ba48e9e6ec91b347f8))

# [5.0.0](https://github.com/cubicecho/engrafo/compare/v4.29.0...v5.0.0) (2026-11-29)

* feat!: sign in through OIDC providers kept by the pairing plugin ([1ef7b69](https://github.com/cubicecho/engrafo/commit/1ef7b69f5d623ed2cb65170c432dbe5d262b17b9))

### Features

* **db:** an sso_providers table for OIDC providers ([be199a9](https://github.com/cubicecho/engrafo/commit/be199a95e61d96605962964d6ae3566c9f44e090))

### BREAKING CHANGES

* the redirect URI of the provider set by OIDC_ISSUER
  moves from <APP_URL>/api/auth/callback/oidc to
  <APP_URL>/api/auth/sso/callback/oidc. Register the new one at the
  provider; the server logs it at boot. OIDC_CLIENT_SECRET is now required
  with OIDC_ISSUER, because @better-auth/sso has no public clients, and
  the server refuses to start without it.

# [4.29.0](https://github.com/cubicecho/engrafo/compare/v4.28.2...v4.29.0) (2026-11-28)

### Features

* **storage:** S3_PROVIDER presets, IAM roles, and deletes B2 accepts ([00e6195](https://github.com/cubicecho/engrafo/commit/00e61955f136c28bc204aade43f8b3dad3f1ae9b)), closes [#88](https://github.com/cubicecho/engrafo/issues/88)

## [4.28.2](https://github.com/cubicecho/engrafo/compare/v4.28.1...v4.28.2) (2026-11-18)

### Bug Fixes

* the processing page's progress bar stays inside its row ([1ab20ae](https://github.com/cubicecho/engrafo/commit/1ab20aefc02f50a873011f11dfa057962189e0c4))

## [4.28.1](https://github.com/cubicecho/engrafo/compare/v4.28.0...v4.28.1) (2026-11-18)

### Performance Improvements

* a merge of finished documents reads no page again ([e85ba01](https://github.com/cubicecho/engrafo/commit/e85ba01aeae159f266e9babfbfaee15755bb1ff3))

# [4.28.0](https://github.com/cubicecho/engrafo/compare/v4.27.0...v4.28.0) (2026-11-18)

### Features

* **app:** a page, a badge and a document alert for suggested merges ([6570678](https://github.com/cubicecho/engrafo/commit/657067861c92c6972f8f9f784281b535996ba22f))
* **server:** read, dismiss and rescore suggested merges ([80ab298](https://github.com/cubicecho/engrafo/commit/80ab298e7762a27dc6134a81f3b89b1ddc207446))

# [4.27.0](https://github.com/cubicecho/engrafo/compare/v4.26.0...v4.27.0) (2026-11-18)

### Features

* **server:** confirm unsure merge suggestions with the vision model ([df98ca7](https://github.com/cubicecho/engrafo/commit/df98ca795630ead667c0c7761bb0bbca0c30e4f8))

# [4.26.0](https://github.com/cubicecho/engrafo/compare/v4.25.1...v4.26.0) (2026-11-18)

### Features

* store suggested merges and rescore them when a user's documents settle ([5aafd11](https://github.com/cubicecho/engrafo/commit/5aafd118c45bba5060fd4cb5740da23a2e92db02))

## [4.25.1](https://github.com/cubicecho/engrafo/compare/v4.25.0...v4.25.1) (2026-11-18)

### Bug Fixes

* **server:** never run more documents at once than OCR_CONCURRENCY ([7a4e035](https://github.com/cubicecho/engrafo/commit/7a4e0351e6eb25a4e0c474c3d9297b046042daba))

# [4.25.0](https://github.com/cubicecho/engrafo/compare/v4.24.0...v4.25.0) (2026-11-18)

### Features

* score how likely one scan continues another ([76e55cb](https://github.com/cubicecho/engrafo/commit/76e55cb8cd7b283e131def7f9dcb326817583454))

# [4.24.0](https://github.com/cubicecho/engrafo/compare/v4.23.0...v4.24.0) (2026-11-18)

### Features

* suggest a title for merged documents with the vision model ([4f77aef](https://github.com/cubicecho/engrafo/commit/4f77aef8d9842dffe4c70e7c496196426de59868))

# [4.23.0](https://github.com/cubicecho/engrafo/compare/v4.22.0...v4.23.0) (2026-11-12)


### Features

* let the admin write the vision model's instructions, and improve the Markdown one ([8e15a52](https://github.com/cubicecho/engrafo/commit/8e15a524ad5f8c75d2aff9e4f3256be49af40d55))

# [4.22.0](https://github.com/cubicecho/engrafo/compare/v4.21.0...v4.22.0) (2026-11-12)


### Features

* let the vision model read in place of OCR ([28aba2f](https://github.com/cubicecho/engrafo/commit/28aba2f9fa686f31d4eb06c2a23814f5452dc9b6))

# [4.21.0](https://github.com/cubicecho/engrafo/compare/v4.20.0...v4.21.0) (2026-11-11)


### Features

* preview what is being merged ([0319643](https://github.com/cubicecho/engrafo/commit/0319643577e2ac6f40eda2cf68449f5fd0cefe86))
* select all documents shown to merge ([6296520](https://github.com/cubicecho/engrafo/commit/62965203a6f567582061ef4ba66aea3194c4b1c8))

# [4.20.0](https://github.com/cubicecho/engrafo/compare/v4.19.4...v4.20.0) (2026-11-11)


### Features

* merge documents into one PDF ([6daf159](https://github.com/cubicecho/engrafo/commit/6daf15903fe11a490b48ac5f04782b1edf7ed423))

## [4.19.4](https://github.com/cubicecho/engrafo/compare/v4.19.3...v4.19.4) (2026-11-11)


### Bug Fixes

* **vision:** list models with agent-core's probeEndpoint ([6c10965](https://github.com/cubicecho/engrafo/commit/6c10965aa12606201f99603341a07e98345148df)), closes [#73](https://github.com/cubicecho/engrafo/issues/73)

## [4.19.3](https://github.com/cubicecho/engrafo/compare/v4.19.2...v4.19.3) (2026-11-09)


### Bug Fixes

* **app:** reinstall cubeui tabs for the 40px strip, and drop the touchTarget workaround ([73ac70e](https://github.com/cubicecho/engrafo/commit/73ac70eceab5b61d0ac4104a4e100b2144c1d173)), closes [cubeui#540](https://github.com/cubeui/issues/540) [cubeui#541](https://github.com/cubeui/issues/541)

## [4.19.2](https://github.com/cubicecho/engrafo/compare/v4.19.1...v4.19.2) (2026-11-09)


### Bug Fixes

* **app:** move a dragged tree row by its own node ([3436122](https://github.com/cubicecho/engrafo/commit/34361222f471e69a4299784c4120881f8f55115a))

## [4.19.1](https://github.com/cubicecho/engrafo/compare/v4.19.0...v4.19.1) (2026-11-07)


### Bug Fixes

* **app:** ink the selected document's size for the tinted tree row ([d9231fb](https://github.com/cubicecho/engrafo/commit/d9231fb4ff7c5e226a4d765fa4b33a73d06fbb71))

# [4.19.0](https://github.com/cubicecho/engrafo/compare/v4.18.0...v4.19.0) (2026-10-30)


### Features

* processing page, and read a folder with the vision model ([8bb199e](https://github.com/cubicecho/engrafo/commit/8bb199e5f59008cefc84e96ae6a9360ab3db52be))

# [4.18.0](https://github.com/cubicecho/engrafo/compare/v4.17.0...v4.18.0) (2026-10-30)


### Features

* upload a whole folder ([467e402](https://github.com/cubicecho/engrafo/commit/467e402d628ced47e199fd88f37d65a4ede2c925))

# [4.17.0](https://github.com/cubicecho/engrafo/compare/v4.16.1...v4.17.0) (2026-10-27)


### Features

* **app:** run the document's preview and text to the bottom of the window ([bbbef28](https://github.com/cubicecho/engrafo/commit/bbbef2833b6c6394a9b13eb030ba8a1d9cc2de98))

## [4.16.1](https://github.com/cubicecho/engrafo/compare/v4.16.0...v4.16.1) (2026-10-27)


### Bug Fixes

* **vision:** fail a page whose reply stopped at the reply limit ([8baa362](https://github.com/cubicecho/engrafo/commit/8baa3626df14b72a8d4cc96376e80cdaa69ff01a)), closes [#58](https://github.com/cubicecho/engrafo/issues/58)

# [4.16.0](https://github.com/cubicecho/engrafo/compare/v4.15.1...v4.16.0) (2026-10-27)


### Features

* **vision:** let the admin set top P, top K, min P and the penalties ([0c7ad3c](https://github.com/cubicecho/engrafo/commit/0c7ad3ceb437210c36b861d46ff4bd46817c7e8e)), closes [agent-core#159](https://github.com/agent-core/issues/159) [#59](https://github.com/cubicecho/engrafo/issues/59)
* **vision:** send the sampler fields the admin set with every page ([3b46876](https://github.com/cubicecho/engrafo/commit/3b46876a825e8717bb33f6faa9a95d04164dce14)), closes [#59](https://github.com/cubicecho/engrafo/issues/59)

## [4.15.1](https://github.com/cubicecho/engrafo/compare/v4.15.0...v4.15.1) (2026-10-27)


### Bug Fixes

* **vision:** read a page with a 4,096-token reply limit by default ([912564d](https://github.com/cubicecho/engrafo/commit/912564daef8a1660b8e33261c3f27b0234a20156)), closes [#57](https://github.com/cubicecho/engrafo/issues/57)

# [4.15.0](https://github.com/cubicecho/engrafo/compare/v4.14.1...v4.15.0) (2026-10-26)


### Features

* **vision:** read pages as Markdown, and show Markdown text formatted ([3ee1902](https://github.com/cubicecho/engrafo/commit/3ee190205253453e39a620e07d9c5fc0973ccb09))
* **vision:** show which page the vision model is reading ([b368eac](https://github.com/cubicecho/engrafo/commit/b368eac955cf761f5eaf943b1693cec5f29adbb7))

## [4.14.1](https://github.com/cubicecho/engrafo/compare/v4.14.0...v4.14.1) (2026-10-26)


### Bug Fixes

* **app:** delete and retry update the page at once ([e939095](https://github.com/cubicecho/engrafo/commit/e939095709a937d838caadef8d0c375c2b0a182c)), closes [#4](https://github.com/cubicecho/engrafo/issues/4)

# [4.14.0](https://github.com/cubicecho/engrafo/compare/v4.13.0...v4.14.0) (2026-10-26)


### Features

* **vision:** set the longest reply and the image detail in Settings ([4974964](https://github.com/cubicecho/engrafo/commit/4974964d286f0715bb9fc4f6eee895524e99c76e))
* **vision:** set the sampling temperature in Settings, 0.6 by default ([935c68b](https://github.com/cubicecho/engrafo/commit/935c68bdd85cbcf51112f0a227ccfcbc3c347f69))

# [4.13.0](https://github.com/cubicecho/engrafo/compare/v4.12.0...v4.13.0) (2026-10-24)


### Features

* trash with restore and purge ([e37a7ac](https://github.com/cubicecho/engrafo/commit/e37a7acd4563f9a2e6452d58f00f1aeec2dbfc49)), closes [#35](https://github.com/cubicecho/engrafo/issues/35)

# [4.12.0](https://github.com/cubicecho/engrafo/compare/v4.11.0...v4.12.0) (2026-10-24)


### Features

* reset a document's date or receipt to automatic ([02e4dc2](https://github.com/cubicecho/engrafo/commit/02e4dc2bcaeef162faf4996345197c687b33e761)), closes [#42](https://github.com/cubicecho/engrafo/issues/42)

# [4.11.0](https://github.com/cubicecho/engrafo/compare/v4.10.0...v4.11.0) (2026-10-24)


### Features

* thumbnails in lists and saved searches in the sidebar ([da88207](https://github.com/cubicecho/engrafo/commit/da882079041fba5620421bd9a5c5a89686efd039)), closes [#36](https://github.com/cubicecho/engrafo/issues/36)

# [4.10.0](https://github.com/cubicecho/engrafo/compare/v4.9.0...v4.10.0) (2026-10-23)


### Features

* export the whole archive as a tar, and import one back ([dc4c789](https://github.com/cubicecho/engrafo/commit/dc4c78909389ec3127c678baf7f5840ee38d4408)), closes [#35](https://github.com/cubicecho/engrafo/issues/35)

# [4.9.0](https://github.com/cubicecho/engrafo/compare/v4.8.0...v4.9.0) (2026-10-23)


### Features

* read scanned pages with a vision model, set up in the app ([1831d73](https://github.com/cubicecho/engrafo/commit/1831d7340d88f2d958edc52561e1a30aab25595e))

# [4.8.0](https://github.com/cubicecho/engrafo/compare/v4.7.1...v4.8.0) (2026-10-23)


### Features

* list documents by filter alone, without a search ([270dbe5](https://github.com/cubicecho/engrafo/commit/270dbe55ac8ad7ae7140873ec860e0630620d6de)), closes [#43](https://github.com/cubicecho/engrafo/issues/43)

## [4.7.1](https://github.com/cubicecho/engrafo/compare/v4.7.0...v4.7.1) (2026-10-23)


### Bug Fixes

* OCR a PNG with transparency, and read text uploads in their own encoding ([3a1d9f6](https://github.com/cubicecho/engrafo/commit/3a1d9f619fa819b3dc2512b4bdafc0569865a2a8))

# [4.7.0](https://github.com/cubicecho/engrafo/compare/v4.6.0...v4.7.0) (2026-10-23)


### Features

* file whatever lands in a watched folder ([0cacdc3](https://github.com/cubicecho/engrafo/commit/0cacdc3e59faca38666e4e1d808b790fbe05535a))

# [4.6.0](https://github.com/cubicecho/engrafo/compare/v4.5.0...v4.6.0) (2026-10-23)


### Features

* accept CSV, HTML, WebP and GIF uploads ([3b008b0](https://github.com/cubicecho/engrafo/commit/3b008b0d42c909d7868c18679ebf6d118a82c2cb))

# [4.5.0](https://github.com/cubicecho/engrafo/compare/v4.4.0...v4.5.0) (2026-10-23)


### Features

* accept Markdown uploads, searched by heading ([c92602c](https://github.com/cubicecho/engrafo/commit/c92602cc2086d9d4a76a2bede000e331b50eacc7))
* narrow a search by folder, kind, document date and receipts ([15a9107](https://github.com/cubicecho/engrafo/commit/15a91078c503bf3d8cf308a878bf609c71dee297))
* read a receipt's vendor, total and currency, edit them, and export them as CSV ([933e341](https://github.com/cubicecho/engrafo/commit/933e3419c1618a832d1c45122eae5bcfe9879874))
* read the date on a document from its text, and let the user correct it ([b7a1345](https://github.com/cubicecho/engrafo/commit/b7a1345c32e028df489933af181fc300ceff74c2))
* warn when an upload duplicates a document the user already has ([7cd42b8](https://github.com/cubicecho/engrafo/commit/7cd42b85a221410826b2b8fc7f5e6c47fbb5d9d9))

# [4.4.0](https://github.com/cubicecho/engrafo/compare/v4.3.0...v4.4.0) (2026-10-23)


### Features

* read EPUB uploads, chapter by chapter ([2f7e758](https://github.com/cubicecho/engrafo/commit/2f7e758e33a7ff435ce3f451b2695913cc467939))

# [4.3.0](https://github.com/cubicecho/engrafo/compare/v4.2.0...v4.3.0) (2026-10-23)


### Features

* serve shared folders over MCP, and move the archive tree to the sidebar ([224d68c](https://github.com/cubicecho/engrafo/commit/224d68cb1e103ca1490279663eec71388c26feb5))

# [4.2.0](https://github.com/cubicecho/engrafo/compare/v4.1.0...v4.2.0) (2026-10-23)


### Features

* file documents in nested folders, shown as a tree ([cc9b8ad](https://github.com/cubicecho/engrafo/commit/cc9b8ad566b9a929af009e9ef5cb80cac7849c3f))
* **storage:** add S3_FORCE_PATH_STYLE for buckets that want virtual-hosted addressing ([79c4da3](https://github.com/cubicecho/engrafo/commit/79c4da39e90486f21e16f6b889950064bea643d8))

# [4.1.0](https://github.com/cubicecho/engrafo/compare/v4.0.0...v4.1.0) (2026-10-23)


### Features

* **app:** move to the current cubeui registry and tidy the pages on it ([27df689](https://github.com/cubicecho/engrafo/commit/27df689ad68def014f9acfbeaeca474f7dfacafe))

# [4.0.0](https://github.com/cubicecho/engrafo/compare/v3.3.0...v4.0.0) (2026-10-20)


### Features

* **search:** hybrid local search over every document's text ([487fd21](https://github.com/cubicecho/engrafo/commit/487fd21f8f7812509457098ebf66ea57b72351e6))


### BREAKING CHANGES

* **search:** Postgres needs the pgvector extension. The compose files move
from postgres:17-alpine to pgvector/pgvector:pg17 on the same volume; the
migration rebuilds existing indexes, since the two images order text
differently. A server booted against Postgres without pgvector stops and says
so.

# [3.3.0](https://github.com/cubicecho/engrafo/compare/v3.2.0...v3.3.0) (2026-10-20)


### Features

* **app:** let every page fill the space beside the sidebar ([2580ffc](https://github.com/cubicecho/engrafo/commit/2580ffcaffdbd613bca09d67ab00c2225b70cf1f))

# [3.2.0](https://github.com/cubicecho/engrafo/compare/v3.1.4...v3.2.0) (2026-10-20)


### Features

* **documents:** re-run processing on a finished or failed document ([a8b7887](https://github.com/cubicecho/engrafo/commit/a8b78870764f0eda3b80f9d898ac04c9b01aca3e))

## [3.1.4](https://github.com/cubicecho/engrafo/compare/v3.1.3...v3.1.4) (2026-10-20)


### Bug Fixes

* **pipeline:** keep the text of a PDF that already has some ([5735667](https://github.com/cubicecho/engrafo/commit/573566700464b51ee763423ba8333b5e256fed2c))

## [3.1.3](https://github.com/cubicecho/engrafo/compare/v3.1.2...v3.1.3) (2026-10-20)


### Bug Fixes

* **ocr:** convert unusual colour spaces instead of failing PDF/A ([d40206c](https://github.com/cubicecho/engrafo/commit/d40206cabc5569fd965a3c6eedd66b7a8056db96))

## [3.1.2](https://github.com/cubicecho/engrafo/compare/v3.1.1...v3.1.2) (2026-10-20)


### Bug Fixes

* **auth:** keep the OIDC state cookie on plain http ([bc7ac28](https://github.com/cubicecho/engrafo/commit/bc7ac287c1f2b689eeacb0af70362bf3602aeb87))

## [3.1.1](https://github.com/cubicecho/engrafo/compare/v3.1.0...v3.1.1) (2026-10-19)


### Bug Fixes

* **app:** put Settings at the foot of the sidebar ([bbefc52](https://github.com/cubicecho/engrafo/commit/bbefc52c2cdceafdc912cf0c621a44786b075252))
* **auth:** build the OIDC redirect URI from the request, not localhost ([6a57639](https://github.com/cubicecho/engrafo/commit/6a57639fb3ac684f706eb698db57a7aa5a821342))

# [3.1.0](https://github.com/cubicecho/engrafo/compare/v3.0.0...v3.1.0) (2026-10-17)


### Features

* sign in through an OIDC provider, set in the environment or paired from a setup URL ([2d8d541](https://github.com/cubicecho/engrafo/commit/2d8d541a4ce98aaa2e0ce67b8782d79e7aa7431d))

# [3.0.0](https://github.com/cubicecho/engrafo/compare/v2.0.1...v3.0.0) (2026-10-17)


* feat!: store files in RustFS instead of MinIO ([4fafc76](https://github.com/cubicecho/engrafo/commit/4fafc7690ada38492457872af928500808ba97e4))


### BREAKING CHANGES

* the quickstart's MINIO_PASSWORD, MINIO_PORT and
MINIO_CONSOLE_PORT are now RUSTFS_PASSWORD, RUSTFS_PORT and
RUSTFS_CONSOLE_PORT, and files live in a new engrafo_rustfs volume. RustFS
cannot read a MinIO data directory; the README's "Coming from a MinIO
install" section copies the old volume across.

## [2.0.1](https://github.com/cubicecho/engrafo/compare/v2.0.0...v2.0.1) (2026-10-07)


### Bug Fixes

* **app:** keep the session when the browser blocks storage ([af27e12](https://github.com/cubicecho/engrafo/commit/af27e12160e95ebdbf6fb4b83da8b1683e6cc81e))
* **app:** report a delete or a retry the server refused ([031467b](https://github.com/cubicecho/engrafo/commit/031467b3f44d6713f61f71a9cfc9329bc4574dcb))
* **app:** say so when the text or the preview cannot be loaded ([694a3b3](https://github.com/cubicecho/engrafo/commit/694a3b3e93e93724d5a698baaf3f728909a6c84e))
* **app:** survive a magic link that is not a URL ([88ad0e3](https://github.com/cubicecho/engrafo/commit/88ad0e3b20e0a0db6a731bd88460cecb0212acc3))
* **server:** accept only whole positive numbers for numeric settings ([b387cc9](https://github.com/cubicecho/engrafo/commit/b387cc946c0f4c87a1c3ca14c0034ca1cd61fe05))
* **server:** keep the database error out of the /healthz body ([8907569](https://github.com/cubicecho/engrafo/commit/8907569b215fbbd62a05f61f4366550778988b9a))
* **server:** let only one of two simultaneous retries start a run ([d97799b](https://github.com/cubicecho/engrafo/commit/d97799b75c217c07cf9fb93dd4e41eda05a98710))

# [2.0.0](https://github.com/cubicecho/engrafo/compare/v1.5.0...v2.0.0) (2026-10-07)


* build!: run on Node 26 and the Debian slim image ([d25512b](https://github.com/cubicecho/engrafo/commit/d25512bd5b8d6eb31c5bbe0493763b0e781d831e))
* feat(auth)!: sign in through better-auth ([7ce13ec](https://github.com/cubicecho/engrafo/commit/7ce13ecb02418f25eda139dac2c14856ff3d6cf0))


### Bug Fixes

* **app:** say when a document's text is empty instead of "too large" ([15370c2](https://github.com/cubicecho/engrafo/commit/15370c250b0d1fafa2322325303e12e2d350ff8a))
* **compose:** pass SECURE_LOCAL_NET rather than the variable it replaced ([39894f8](https://github.com/cubicecho/engrafo/commit/39894f83ab6643bb530762c9188051228c5722e1))
* **db:** do not force TLS on .lan, .local, .internal and .home.arpa hosts ([f28e57a](https://github.com/cubicecho/engrafo/commit/f28e57aab5f96e3667dbeef17dc21036c4c9c546))
* **server:** stop answering CORS for every origin ([e50b74c](https://github.com/cubicecho/engrafo/commit/e50b74cf983175c3a5560e65ddb93fe2f5f7f691))


### Features

* **db:** name the unique indexes and stamp step rows when they change ([524df55](https://github.com/cubicecho/engrafo/commit/524df55a468fc8d459d90c1c62dc20a38b7fdbd1))
* **server:** /healthz reports the database and the version ([f6999f2](https://github.com/cubicecho/engrafo/commit/f6999f2797e244597f6bbccfc604ff6af211a35e))
* wait for Postgres at boot and shut down cleanly ([b3a898e](https://github.com/cubicecho/engrafo/commit/b3a898e4a579dee0de7e344b7e84e5f25dbaaebb))


### BREAKING CHANGES

* JWT_SECRET is no longer read. Set BETTER_AUTH_SECRET
to at least 32 characters; the server refuses to start in production
without it. Everyone is signed out once by the upgrade. Sessions are
held in memory by default, so a restart signs everyone out unless
SESSION_STORE=database. Behind a reverse proxy set TRUST_PROXY, or all
visitors share one sign-in budget. In the API, requestMagicLink is now
requestSignIn and returns the session under `session`.
* running from source needs Node 26 or newer.

# [1.5.0](https://github.com/cubicecho/engrafo/compare/v1.4.0...v1.5.0) (2026-10-06)


### Bug Fixes

* **ci:** keep the browser stories out of the Alpine test image ([39bfa47](https://github.com/cubicecho/engrafo/commit/39bfa47a0506c1812149f3b0783d68dbd5f1b8bf))


### Features

* **app:** move the frontend onto the cubeui registry ([0ed2565](https://github.com/cubicecho/engrafo/commit/0ed256568a949bf201a1428b47556a8f40d22bcf)), closes [cubicecho/cubeui#265](https://github.com/cubicecho/cubeui/issues/265)

# [1.4.0](https://github.com/cubicecho/engrafo/compare/v1.3.0...v1.4.0) (2026-09-16)


### Features

* **app:** test the frontend through Storybook instead of a browser script ([84f9618](https://github.com/cubicecho/engrafo/commit/84f9618c1bd0a605b507ccf1e5cba3426af6b11d))

# [1.3.0](https://github.com/cubicecho/engrafo/compare/v1.2.1...v1.3.0) (2026-09-16)


### Features

* add a sidebar shell and a settings screen ([76fa0f1](https://github.com/cubicecho/engrafo/commit/76fa0f11e6f1b63c3886542f8e95ae0515573802))

## [1.2.1](https://github.com/cubicecho/engrafo/compare/v1.2.0...v1.2.1) (2026-09-16)


### Bug Fixes

* upload panel crashed where crypto.randomUUID does not exist ([10ba9c9](https://github.com/cubicecho/engrafo/commit/10ba9c9ac6b43f6991699943f7dc2edfb578dbfa))

# [1.2.0](https://github.com/cubicecho/engrafo/compare/v1.1.0...v1.2.0) (2026-09-15)


### Features

* add SECURE_LOCAL_NET, the ecosystem's name for a trusted network ([5996ad2](https://github.com/cubicecho/engrafo/commit/5996ad25000555bd824547d77ce97588fd6ebca4))

# [1.1.0](https://github.com/cubicecho/engrafo/compare/v1.0.1...v1.1.0) (2026-09-15)


### Features

* let the quickstart stack's published ports be overridden ([49ea9ac](https://github.com/cubicecho/engrafo/commit/49ea9ac19577ce42f49be610814bba2296591b92))

## [1.0.1](https://github.com/cubicecho/engrafo/compare/v1.0.0...v1.0.1) (2026-09-15)


### Bug Fixes

* print APP_URL in the boot banner, not localhost ([8a62431](https://github.com/cubicecho/engrafo/commit/8a6243101102d11e4cbdf18adfd4c8542bc21147))

# 1.0.0 (2026-09-15)


### Features

* a minimal self-hostable document archive ([dd1e2ce](https://github.com/cubicecho/engrafo/commit/dd1e2ce568ac1741354eb2f5735e5866bb8c79bd))
