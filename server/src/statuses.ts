export interface StatusInfo {
  code: number;
  title: string;
  meaning: string;
  causes: string[];
  steps: string[];
}

const CATALOG: StatusInfo[] = [
  {
    code: 200,
    title: 'OK',
    meaning: 'The request finished and the server accepted the result. On its own this is not an error.',
    causes: [
      'Normal traffic. A drop in 200s next to a rise in 5xx is the shape of an outage.',
    ],
    steps: [
      'Use the 200s as the baseline. Note when they stop, not just when the errors start.',
    ],
  },
  {
    code: 201,
    title: 'Created',
    meaning: 'The server stored a new resource. This is a success.',
    causes: ['The route creates something (a reading, a session, a record) and it did.'],
    steps: ['If creates suddenly stop, look at the status that replaced the 201, not at the 201 itself.'],
  },
  {
    code: 204,
    title: 'No content',
    meaning: 'Success, with an empty body. Common for deletes and some updates.',
    causes: ['The handler finished and intentionally returned nothing.'],
    steps: ['A client that crashes on 204 is usually parsing a body that was never going to be there.'],
  },
  {
    code: 301,
    title: 'Moved permanently',
    meaning: 'The resource has a new url. Clients and proxies may cache this.',
    causes: ['A route was renamed and the old path redirects.', 'The proxy is forcing https or a trailing slash.'],
    steps: ['Check the Location header. A client that does not follow the redirect will look "down" while the API is fine.'],
  },
  {
    code: 302,
    title: 'Found',
    meaning: 'A temporary redirect. The client should call the other url this time.',
    causes: ['Login flows and some proxies answer 302 instead of doing the work on this path.'],
    steps: ['See where it points. A loop of 302s is a config problem, not an application exception.'],
  },
  {
    code: 304,
    title: 'Not modified',
    meaning: 'The client already has the current copy. Nothing was sent.',
    causes: ['Conditional requests (ETag, If-Modified-Since) are doing what they should.'],
    steps: ['Treat a 304 as a success. If the client shows stale data, the validator is the thing to check.'],
  },
  {
    code: 400,
    title: 'Bad request',
    meaning: 'The server read the request and refused it as malformed, before the real work started.',
    causes: [
      'A required field is missing, or the body is not the content type the route expects.',
      'A query parameter failed a basic check (empty id, bad date, truncated JSON).',
      'A proxy or client library rewrote the body on the way through.',
    ],
    steps: [
      'Compare one failing body with a 200 from the same route. The difference is usually small.',
      'Check the content-type header. A JSON route that received form data fails here.',
      'If every caller broke at once, look at a gateway change, not at each client.',
    ],
  },
  {
    code: 401,
    title: 'Unauthorized',
    meaning: 'The caller did not present a credential the server accepts. The resource may exist.',
    causes: [
      'The token expired and the client kept sending it.',
      'Clock skew. A token that is "not yet valid" or "already expired" by a few minutes.',
      'The client is talking to the wrong environment and the signing key does not match.',
    ],
    steps: [
      'Take one request id and confirm the app logged a token check, not a crash.',
      'Compare the token expiry with the log timestamp. A tight expiry plus a slow device looks like an outage.',
      'Keep 401s out of a 5xx write-up. They are a different fault even when they happen in the same hour.',
    ],
  },
  {
    code: 403,
    title: 'Forbidden',
    meaning: 'The server knows who the caller is and still refuses. Authentication worked.',
    causes: [
      'The account is real but missing a role, scope, or clinic assignment.',
      'An allow-list (IP, mTLS cert, feature flag) rejected the call.',
      'The object belongs to another tenant and the check is doing its job.',
    ],
    steps: [
      'Confirm the credential is the one the customer thinks they are using.',
      'Look up the permission the route checks, then the assignment on that account.',
      'A sudden burst after a deploy is often a new check, not a bad password.',
    ],
  },
  {
    code: 404,
    title: 'Not found',
    meaning: 'Nothing is mounted at that path, or the id does not point at a row the caller can see.',
    causes: [
      'The client built a url with a stale or mistyped id.',
      'The route exists in another service and this host has no such path.',
      'A soft-deleted row is hidden and the API chooses 404 over 403.',
    ],
    steps: [
      'Read the path. A 404 on /api/v1/devices/99001 is an id problem. A 404 on a made-up route is a client bug.',
      'Check whether the same id ever returned 200. If it did, ask what deleted or moved it.',
      'Do not bundle a handful of 404s into a 502 incident. They usually have another owner.',
    ],
  },
  {
    code: 405,
    title: 'Method not allowed',
    meaning: 'The path exists, and this HTTP method is not one of the ones it implements.',
    causes: [
      'The client sent GET to a POST-only route, or the other way around.',
      'A redirect turned POST into GET.',
      'A new route shipped on the client before the API deploy.',
    ],
    steps: [
      'Check the method in the access log against the route table.',
      'Look for a 301/302 just before the 405. Redirects are a common way this happens.',
    ],
  },
  {
    code: 408,
    title: 'Request timeout',
    meaning: 'The server gave up waiting for the client to finish sending the request.',
    causes: [
      'The client stalled on a slow link while uploading the body.',
      'A proxy timeout is shorter than the client needed.',
      'The client opened the connection and never wrote the request.',
    ],
    steps: [
      'See whether the app has a matching line. Often it does not, because the body never arrived.',
      'Compare the idle timeout on the proxy with how long the client takes on a bad network.',
    ],
  },
  {
    code: 409,
    title: 'Conflict',
    meaning: 'The request was understood, and it collides with something already stored.',
    causes: [
      'A retry reused an idempotency key after the first call had already committed.',
      'Two writers updated the same row and the second lost.',
      'A unique field (serial, external id) is already taken.',
    ],
    steps: [
      'Find out whether the first attempt actually succeeded. The client may be retrying a win.',
      'Read the response body if it was logged. 409s usually name the field that collided.',
    ],
  },
  {
    code: 413,
    title: 'Payload too large',
    meaning: 'The body is bigger than a limit on the proxy or in the app.',
    causes: [
      'A client sent a batch that used to fit and no longer does.',
      'The proxy limit and the app limit disagree. The smaller one answers.',
      'A debug client pasted a whole file into a field meant for an id.',
    ],
    steps: [
      'Note the limit that fired (proxy or app) and the size of one rejected body.',
      'Check whether a recent config change lowered the max body size.',
    ],
  },
  {
    code: 415,
    title: 'Unsupported media type',
    meaning: 'The content-type is missing or not one this route accepts.',
    causes: [
      'The client sent text/plain to a route that only reads application/json.',
      'A proxy stripped the content-type header.',
      'A charset or boundary the server does not list.',
    ],
    steps: [
      'Compare the content-type on a failing call with one that returned 200.',
      'If the body looks right, the header is the thing to fix, not the parser.',
    ],
  },
  {
    code: 422,
    title: 'Unprocessable content',
    meaning: 'The body parsed, and a field failed validation.',
    causes: [
      'A value is the right type and still outside the allowed set (negative count, unknown enum).',
      'A firmware or client version started sending a field the schema rejects.',
      'A required nested object is present and empty.',
    ],
    steps: [
      'Get the validation message for one request. The status alone is not the defect.',
      'Check whether only one client version is affected.',
    ],
  },
  {
    code: 429,
    title: 'Too many requests',
    meaning: 'The server is telling this caller to slow down. It is a limit, not a crash.',
    causes: [
      'A client retry loop with no backoff.',
      'A shared quota, so one noisy tenant crowds out the others.',
      'A limit that is tighter in one environment than the client was tested against.',
    ],
    steps: [
      'Read the retry-after value and whether the client honoured it.',
      'Write it up separately from 5xx. A 429 burst is often the client, even if the user sees errors.',
    ],
  },
  {
    code: 500,
    title: 'Internal server error',
    meaning: 'The app threw or hit something it does not know how to answer. The bug is on the server side.',
    causes: [
      'An unhandled exception. The useful detail is in the app log, not the status line.',
      'A null or unexpected shape from a dependency that the handler did not guard.',
      'A failed deploy that left the process up and half-configured.',
    ],
    steps: [
      'Pair the access line with the app line for the same request id. The stack or message is the lead.',
      'See whether the 500s start at a deploy or a config change.',
      'If there is no app line at all, the process may have died before it could log.',
    ],
  },
  {
    code: 502,
    title: 'Bad gateway',
    meaning: 'The proxy reached an upstream and did not get a valid response back.',
    causes: [
      'The upstream crashed, restarted, or closed the socket mid-response.',
      'The proxy is aimed at the wrong port, or at a task that is not listening yet.',
      'The upstream timed out and the proxy reported that as 502.',
    ],
    steps: [
      'Pick one request id. If the app has no line, the request never reached it.',
      'If the app logged a timeout or a pool error, chase that. The 502 is the proxy repeating it.',
      'Line the first 502 up with deploys and restarts of the upstream.',
    ],
  },
  {
    code: 503,
    title: 'Service unavailable',
    meaning: 'The server is refusing work on purpose, or nothing healthy is behind the proxy.',
    causes: [
      'No healthy tasks in the pool (failed health checks, deploy in progress).',
      'The app is shedding load or still starting.',
      'A maintenance flag or a dependency check is failing closed.',
    ],
    steps: [
      'Check health-check status for the upstream around the first 503.',
      'See whether the app logged a startup or a "not ready" line.',
      'If a dependency check fails closed, the user-facing 503 is that dependency.',
    ],
  },
  {
    code: 504,
    title: 'Gateway timeout',
    meaning: 'The proxy waited for the upstream and gave up. The upstream may still be working.',
    causes: [
      'The handler is slower than the proxy read timeout (a lock, a slow query, a stuck call).',
      'The upstream is overloaded and requests sit in a queue past the timeout.',
      'The client gave up as well, so you may see a client error and a 504 for one click.',
    ],
    steps: [
      'Compare the proxy timeout with the slow lines in the app (duration, "waited N ms").',
      'A 504 plus a timeout message is one incident. Do not file them as two root causes.',
      'Check whether the upstream eventually logged success after the proxy had already returned.',
    ],
  },
];

const BY_CODE = new Map(CATALOG.map((status) => [status.code, status]));

export function listStatuses(): StatusInfo[] {
  return CATALOG.map((status) => ({ ...status, causes: [...status.causes], steps: [...status.steps] }));
}

export function explainStatus(code: number): StatusInfo {
  const known = BY_CODE.get(code);
  if (known) return { ...known, causes: [...known.causes], steps: [...known.steps] };
  return {
    code,
    title: 'Not in the short list',
    meaning: 'This code is not in the short catalog. Check the service that emitted it before assuming the generic meaning.',
    causes: ['It may be specific to that service even when the number is from the standard list.'],
    steps: ['Find one request id with this status and read the app line next to the proxy line.'],
  };
}
