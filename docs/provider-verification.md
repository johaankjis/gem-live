# Provider verification

This covers the server adapters for Gemini REST (`lib/server/gemini.ts`), Tripo and Fal (`lib/server/model-providers/`). Provider documentation was read on 2026-12-22.

**No live provider call has been made.** Everything marked as verified below used mocked `fetch` responses. Unit tests cannot show that a provider still accepts these requests.

## Status

| Function | Mocked | Live |
| --- | --- | --- |
| Gemini text and image requests | Verified | **Not executed** |
| Tripo task creation and polling | Verified | **Not executed. Expected to fail, see below.** |
| Fal submission, polling and result | Verified | **Not executed** |
| Gemini Live token and session | Not covered here. It uses the Google SDK, not these adapters. | **Not executed** |
| Face baking and asset download | Not covered here | **Not executed** |

### Known provider changes

Resolve these before relying on a live result. Both need an approved migration, so the endpoints and default models are unchanged here.

1. **Tripo V2 is reported as shut down.** The adapter calls `https://api.tripo3d.ai/v2/openapi/task`. The [official Python SDK README](https://github.com/VAST-AI-Research/tripo-python-sdk) says that V2 "is shut down on 2026-10-31". The [migration guide](https://developers.tripo3d.ai/en/docs/migration-v2-to-v3) moves creation to `POST https://openapi.tripo3d.ai/v3/generation/image-to-model` with an `input` field, and polling to `GET /v3/tasks/{task_id}`. The guide itself still says V2 and V3 can run in parallel, so confirm with one call. Changing `TRIPO_API_BASE_URL` is not enough, because the paths and request body differ. The response parser already accepts the V3 `output.model_url` and `output.rendered_image_url` fields.
2. **`gemini-2.5-flash` is deprecated.** The [Gemini deprecations page](https://aistudio.google.com/docs/deprecations.md) says that requests route to `gemini-3.5-flash-lite` from 2026-12-01. Check output quality, and whether thinking tokens use up the 900 to 2048 output tokens the routes allow. That would show up as `Gemini returned an unexpected response (MAX_TOKENS)`.

## Limits

| Operation | Deadline | Response limit |
| --- | --- | --- |
| Gemini request | 60 s | 1 MiB |
| Tripo create / poll | 60 s / 30 s | 1 MiB |
| Fal create / poll | 60 s / 30 s | 8 MiB per response |

These are conservative choices, not provider-documented values. Compare them with live timings and sizes. A deadline covers the headers and the body. The Fal poll deadline is shared by all of its status and result requests, at most four. Limits count decompressed bytes. The hosting platform must allow a route to run longer than its deadline.

- Nothing is retried. If a creation request times out, the provider may have accepted and billed it, so check the provider's dashboard before submitting again.
- Submissions reject redirects. Polls follow them, and `fetch` drops the `Authorization` header across origins.
- Keys are sent in headers only. Gemini uses `x-goog-api-key` instead of the former `?key=` query parameter.
- Base URLs must use HTTPS, except for a loopback mock server. Tripo's must be `tripo3d.ai` or a subdomain.

## Results and errors

Failed requests throw `ProviderError` from `lib/server/model-providers/upstream.ts`:

| `code` | Meaning |
| --- | --- |
| `timeout` | The deadline passed. |
| `network` | No usable connection, or a refused redirect. `reason` can hold a code such as `ENOTFOUND`. |
| `too_large` | The response exceeded its limit and was cancelled. |
| `malformed` | Invalid JSON, a missing or wrong field, or model output that is not a JSON object or array. |
| `rejected` | Gemini blocked the content, or Tripo returned a nonzero `code` with HTTP 200. |
| `http` | A non-2xx response. `status` holds the HTTP status. |

Messages contain only the provider name, HTTP status and a short machine-readable `reason`. Upstream text is dropped because it can repeat prompts, image URLs or data URIs. Missing or invalid configuration and invalid task IDs throw a plain `Error` before any request.

A job that ended without a result is not an exception. `getTask` returns `status: "failed"` with a controlled `error`:

- Tripo reports `failed`, `cancelled`, `banned` or `expired`.
- Fal reports `COMPLETED` with an `error`, or its result request returns 422.
- The job succeeded but has no HTTPS model URL. Fal documents a null `model_glb` when the GLB export fails.

An unknown status string still counts as `processing`, as Tripo advises, so callers need a polling limit. A missing status is `malformed`. `raw` holds the unfiltered provider payload and must stay on the server. `callGeminiJson<T>` checks only that the output is an object or array, so callers must validate its fields.

## Automated checks

These need no credentials and make no network requests. The fixture replaces `fetch` and fails on any unexpected request.

```sh
node --import tsx --test "tests/providers/*.test.ts" tests/provider-parsing.test.ts
```

## Live procedure (not executed)

Run this only with approval for the spend and the data transfer. Each creation command starts one billable job.

1. Use a test account with a spending limit. Put its keys in the untracked `.env.local`, and never print them.
2. Use synthetic or licensed images without personal data. Garment and body images need a public HTTPS URL, and the garment command assumes a JPEG. For the body, the example image on the [Fal model page](https://fal.ai/models/fal-ai/sam-3/3d-body/llms.txt) works.
3. Run the commands from the repository root, one at a time. They call the adapters directly, without the app's authentication and quotas.

**Gemini.** Expect an object with a `color` close to red:

```sh
node --env-file=.env.local --import tsx --input-type=module -e '
import sharp from "sharp"
import { callGeminiJson } from "./lib/server/gemini.ts"
const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: "red" } }).png().toBuffer()
console.time("gemini")
console.log(await callGeminiJson({
  prompt: "Return strict JSON: {\"color\":string} naming the main color.",
  image: { mimeType: "image/png", data: png.toString("base64") },
}))
console.timeEnd("gemini")'
```

**Create a 3D task.** Set `PROVIDER` to `fal` or `tripo`. Expect a task ID and `queued` or `processing`:

```sh
PROVIDER=fal IMAGE_URL=https://... node --env-file=.env.local --import tsx --input-type=module -e '
import { getGarmentModelProvider, getHumanModelProvider } from "./lib/server/model-providers/index.ts"
const provider = process.env.PROVIDER === "fal" ? getHumanModelProvider() : getGarmentModelProvider()
const { taskId, status } = await provider.createTask({ imageUrl: process.env.IMAGE_URL })
console.log({ taskId, status })'
```

**Poll the task.** Repeat every few seconds with the returned ID, and stop after ten minutes. Expect `ready` with a model URL and thumbnail:

```sh
PROVIDER=fal TASK_ID=... node --env-file=.env.local --import tsx --input-type=module -e '
import { getGarmentModelProvider, getHumanModelProvider } from "./lib/server/model-providers/index.ts"
const provider = process.env.PROVIDER === "fal" ? getHumanModelProvider() : getGarmentModelProvider()
console.time("poll")
const { raw, metadata, ...task } = await provider.getTask(process.env.TASK_ID)
console.timeEnd("poll")
console.log(task, { bytes: JSON.stringify(raw).length, hasMetadata: Boolean(metadata) })'
```

Also check these cases:

- An invalid key gives an `http` error with status 401 or 403 (Gemini may use 400), without the key in the output.
- Polling a random UUID gives an `http` error.
- A Fal image without a person ends as `failed`. Note whether the status response or the 422 result reported it.
- Model and thumbnail URLs open, and their hosts match the asset proxy's policy.
- Provider URLs expire. Tripo documents a seven-day retention period.

Record the date, commit, provider, model, outcome, duration, response size and billed amount for each run, then update the status table. Do not commit task payloads, signed URLs or images. Afterwards, revoke the test keys and delete the provider's stored files where it allows that.
