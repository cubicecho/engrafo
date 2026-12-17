# Vision

What Engrafo is for. This file lives at `_agents/vision.md`. It is the owner's statement
of purpose: change a goal or a non-goal only with their agreement. What the project is
made of is in [domain-model.md](domain-model.md); where its code is, in [map.md](map.md).

> Drafted from the README and the original MVP plan for the owner to review. Until they
> have, treat the non-goals as the README states them and the rest as a draft.

## Purpose

A minimal self-hosted document archive: the short path through Paperless-ngx, and
nothing else. Upload a file, it is stored in a bucket, a small pipeline reads its text,
and the document can be found, read and filed again, by a person or by an AI agent.

## Who uses it

| Who | Uses it to |
|---|---|
| A self-hoster and the people on their instance | Keep their scans, receipts, letters and ebooks in one archive, search it, and file it in folders. Each person sees only their own documents |
| The admin (the first account) | Set up sign-in providers and the vision model for the instance |
| A scanner or a phone app | Drop files into the watched folder, which files them into one account |
| An AI agent over MCP | List, search and read the folders its owner has shared, with an API key |
| Someone installing it | Paste one compose file into Portainer or TrueNAS and have a working instance, with no setup step |

## Goals

- Getting a document in is one step: drag in a file or a folder, or drop it on a share.
  The browser uploads straight to the bucket.
- Every document's text is read, with OCR when it is a scan, and kept beside the
  original, which is never replaced.
- Search finds a document by meaning and by its exact words, and runs on the instance's
  own CPU, with no outside service.
- Filing is folders, and only folders. A name is unique in its folder, as files are.
- Nothing is lost by surprise: delete goes to the trash, a field the person corrected is
  never overwritten, and the pipeline says where each document got to and why it failed.
- One container and an S3-compatible bucket of the self-hoster's choosing run all of it.
  Postgres holds the metadata and nothing bulky.
- A model is optional. Everything works without one; with one set up, it reads pages
  better, suggests titles and checks suggested merges, and never decides on its own.

## Non-goals

What it deliberately does not do, and what does it instead.

- No tags, correspondents or document types. Folders are the one way to organise; use
  Paperless-ngx for the rest.
- No mail ingestion. Use the watched folder, or Paperless-ngx.
- No native app. The web app is the client.
- No passwords. With no mail provider there is no way to prove an address before a
  password is set on it, so sign-in is a magic link or an OIDC provider.
- No automatic merges. Suggested merges wait for a person to press Merge.
- No sharing between accounts. The only way out of an account is a folder shared to an
  MCP client with its owner's key, read-only.
- No job queue, for now: the pipeline runs inside the server process
  ([0002](decisions/0002-in-process-pipeline.md)).

## Stage

In use. It is released by semantic-release from Conventional Commits, and self-hosters
run the published image from `docker-compose.quickstart.yml`. So a change must keep
their data: every schema change is a migration that runs at boot, an archive that
existed before a new pipeline step gets it at boot, and an env var renamed in a compose
file is renamed in its header comments too. Breaking changes are marked as such and
cut a major version.
