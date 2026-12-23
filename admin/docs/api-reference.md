# API Reference

Nomad exposes a REST API for all operations. All endpoints are under `/api/` and return JSON.

---

## Interactive reference

The full, always-current endpoint reference is generated directly from the application's
routes and validators and served as an interactive [Scalar](https://scalar.com) UI:

- **[/reference](/reference)** — browse every endpoint, request/response schema, and try calls live
- **[/api/openapi.json](/api/openapi.json)** — the raw OpenAPI 3.1 document (import into Postman, Insomnia, codegen, etc.)

Because it is derived from the same VineJS validators the API validates against, it never drifts
from the implementation. Prefer it over any hand-written endpoint list.

---

## Conventions

**Base URL:** `http://<your-server>:8080/api` (8080 is the port the installer sets up)

**Requests:**
- Every request, whatever its method, is answered 421 with a JSON `message` when its `Host` header, or its `X-Forwarded-Host` header when it has one, names a host Nomad does not answer to. Nomad always answers to its IP addresses, `localhost`, names without dots, names ending in `.local`, `.lan` or `.home.arpa`, and the host in the `URL` setting; list any other name in `NOMAD_ALLOWED_HOSTS` (see the FAQ). A script that calls Nomad by such a name needs the same entry.
- Send request bodies as JSON with a `Content-Type: application/json` header, and file uploads as `multipart/form-data`. A form-encoded body is ignored, and that is what `curl -d` sends unless you add `-H 'Content-Type: application/json'`.
- A POST, PUT, PATCH or DELETE request is refused with 403 when its `Origin` or `Sec-Fetch-Site` header shows that a page at another address sent it, including a page on another port of the same server, such as another app. curl and scripts, which send neither header, are not affected.

**Responses:**
- Success responses include `{ "success": true }` and an HTTP 2xx status
- Error responses return the appropriate HTTP status (for example 400, 403, 404, 409, 422 or 500) with a JSON body that describes the error. Every `/api` path answers its errors in JSON, whatever the request's `Accept` header says, and an `/api` path that does not exist answers a JSON 404
- When a call Nomad makes to another server for you fails and the endpoint does not handle that failure itself, as with the Kiwix catalogue, the answer is 502 if that server answered with an error and 503 if it could not be reached. Nomad does not pass on the other server's own status. Some endpoints, such as an app's list of available versions, still answer such a failure with 500
- Long-running operations (downloads, benchmarks, embeddings) return 201 or 202 with a job/benchmark ID for polling

**Async pattern:** Submit a job → receive an ID → poll a status endpoint until complete.
