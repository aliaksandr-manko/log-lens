// Builds the fictional 12 Mar 2026 clinic gateway incident in samples/.
// 08:14–08:22 UTC is the outage: edge 502s, gateway upstream errors, and
// reading-api pool exhaustion plus postgres timeouts.
// req-7c2e is the request that shows up in all three files.

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'samples');
mkdirSync(outDir, { recursive: true });

const devices = [10442, 22810, 33019, 10418, 44102, 11880];
let deviceCursor = 0;
const nextDevice = () => devices[deviceCursor++ % devices.length];

const ips = ['10.8.0.14', '10.8.0.22', '10.8.1.5', '10.8.2.40'];
let ipCursor = 0;
const nextIp = () => ips[ipCursor++ % ips.length];

const pad = (n, len = 2) => String(n).padStart(len, '0');
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function iso(minute, second, ms = 0) {
  return `2026-03-12T08:${pad(minute)}:${pad(second)}.${pad(ms, 3)}Z`;
}

function nginxStamp(isoStamp) {
  const date = new Date(isoStamp);
  return `${pad(date.getUTCDate())}/${months[date.getUTCMonth()]}/${date.getUTCFullYear()}:${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())} +0000`;
}

const DEVICE_UA = 'DeviceAgent/2.4.1';

function accessLine({ at, method, route, status, bytes, ua, reqId, rt, tail }) {
  const stamp = nginxStamp(at);
  let extra = '';
  if (tail) extra = ` ${tail}`;
  else if (reqId && typeof rt === 'number') extra = ` "${reqId}" ${rt.toFixed(3)}`;
  return {
    at,
    line: `${nextIp()} - - [${stamp}] "${method} ${route} HTTP/1.1" ${status} ${bytes} "-" "${ua}"${extra}`,
  };
}

const access = [];
const jsonl = [];
const plain = [];

let reqCounter = 0;
function nextReq() {
  reqCounter += 1;
  return `req-${(0xa100 + reqCounter).toString(16)}`;
}

const hero = 'req-7c2e';
access.push(accessLine({
  at: iso(14, 11),
  method: 'POST',
  route: '/api/v1/readings',
  status: 502,
  bytes: 128,
  ua: DEVICE_UA,
  reqId: hero,
  rt: 5.012,
}));
jsonl.push({
  at: iso(14, 11, 88),
  line: JSON.stringify({
    timestamp: iso(14, 11, 88),
    level: 'error',
    service: 'device-gateway',
    requestId: hero,
    durationMs: 5010,
    message: 'upstream reading-api returned 502 for device DEV-10442',
  }),
});
plain.push({
  at: iso(14, 11, 441),
  line: `${iso(14, 11, 441)} ERROR [reading-api] request_id=${hero} pool exhausted while storing reading (waited 5000 ms, active 20)`,
});
plain.push({
  at: iso(14, 11, 455),
  line: `${iso(14, 11, 455)} ERROR [reading-api] request_id=${hero} connection timeout after 5000ms talking to postgres 10.4.0.18:5432`,
});

for (let minute = 0; minute <= 45; minute += 1) {
  access.push(accessLine({
    at: iso(minute, 2),
    method: 'GET',
    route: '/health',
    status: 200,
    bytes: 18,
    ua: 'kube-probe/1.29',
  }));

  const inOutage = minute >= 14 && minute <= 22;
  if (inOutage) {
    for (let k = 0; k < 4; k += 1) {
      if (minute === 14 && k === 0) continue;
      const second = 10 + k * 12;
      const reqId = nextReq();
      const dev = nextDevice();
      const rt = 3 + (k % 3) + (minute % 2);
      const at = iso(minute, second);
      const useKvTail = minute === 15 && k === 1;
      access.push(accessLine({
        at,
        method: 'POST',
        route: '/api/v1/readings',
        status: 502,
        bytes: 128,
        ua: DEVICE_UA,
        reqId,
        rt,
        tail: useKvTail ? `req_id=${reqId} rt=${rt.toFixed(3)}` : undefined,
      }));
      jsonl.push({
        at: iso(minute, second, 80),
        line: JSON.stringify({
          timestamp: iso(minute, second, 80),
          level: 'error',
          service: 'device-gateway',
          requestId: reqId,
          durationMs: Math.round(rt * 1000),
          message: `upstream reading-api returned 502 for device DEV-${dev}`,
        }),
      });
      if (k % 2 === 0) {
        plain.push({
          at: iso(minute, second, 400),
          line: `${iso(minute, second, 400)} ERROR [reading-api] request_id=${reqId} pool exhausted while storing reading (waited ${3000 + k * 1000} ms, active ${20 + (minute % 3)})`,
        });
      } else if (minute === 19 && k === 1) {
        plain.push({
          at: iso(minute, second, 118),
          line: `2026-03-12 08:${pad(minute)}:${pad(second)},118 ERROR [reading-api] request_id=${reqId} connection timeout after 3000ms talking to postgres 10.4.0.18:5432`,
        });
      } else {
        plain.push({
          at: iso(minute, second, 420),
          line: `${iso(minute, second, 420)} ERROR [reading-api] request_id=${reqId} connection timeout after 5000ms talking to postgres 10.4.0.18:5432`,
        });
      }
    }
    jsonl.push({
      at: iso(minute, 40, 10),
      line: JSON.stringify({
        timestamp: iso(minute, 40, 10),
        level: 'warn',
        service: 'device-gateway',
        message: `reading-api slow, attempt ${1 + (minute % 3)}, device DEV-${nextDevice()}`,
      }),
    });
  } else {
    for (let k = 0; k < 2; k += 1) {
      const second = 15 + k * 20;
      const reqId = nextReq();
      const dev = nextDevice();
      const rt = 0.04 + k * 0.02;
      access.push(accessLine({
        at: iso(minute, second),
        method: 'POST',
        route: '/api/v1/readings',
        status: 200,
        bytes: 86,
        ua: DEVICE_UA,
        reqId,
        rt,
      }));
      if (k === 0 && minute % 3 === 0) {
        jsonl.push({
          at: iso(minute, second, 40),
          line: JSON.stringify({
            timestamp: iso(minute, second, 40),
            level: 'info',
            service: 'device-gateway',
            requestId: reqId,
            durationMs: Math.round(rt * 1000),
            message: `stored reading for device DEV-${dev}`,
          }),
        });
      }
    }
  }
}

for (const [minute, second, dev] of [[16, 48, 22810], [18, 33, 33019]]) {
  const reqId = nextReq();
  access.push(accessLine({
    at: iso(minute, second),
    method: 'POST',
    route: '/api/v1/readings',
    status: 504,
    bytes: 96,
    ua: DEVICE_UA,
    reqId,
    rt: 15.2,
  }));
  jsonl.push({
    at: iso(minute, second, 90),
    line: JSON.stringify({
      timestamp: iso(minute, second, 90),
      level: 'error',
      service: 'device-gateway',
      requestId: reqId,
      durationMs: 15200,
      message: `upstream reading-api returned 504 for device DEV-${dev}`,
    }),
  });
}

for (const [minute, second, dev] of [[3, 12, 10442], [9, 44, 22810], [21, 5, 11880], [27, 18, 44102], [36, 51, 10418]]) {
  const reqId = nextReq();
  access.push(accessLine({
    at: iso(minute, second),
    method: 'POST',
    route: '/api/v1/readings',
    status: 401,
    bytes: 64,
    ua: DEVICE_UA,
    reqId,
    rt: 0.021,
  }));
  jsonl.push({
    at: iso(minute, second, 30),
    line: JSON.stringify({
      timestamp: iso(minute, second, 30),
      level: 'warn',
      service: 'auth',
      requestId: reqId,
      status: 401,
      message: `device token rejected for DEV-${dev}: expired`,
    }),
  });
}

for (const [minute, second, dev] of [[6, 22, 99001], [11, 8, 99014], [24, 37, 99022], [33, 14, 99001]]) {
  const reqId = nextReq();
  access.push(accessLine({
    at: iso(minute, second),
    method: 'GET',
    route: `/api/v1/devices/${dev}`,
    status: 404,
    bytes: 54,
    ua: DEVICE_UA,
    reqId,
    rt: 0.018,
  }));
  jsonl.push({
    at: iso(minute, second, 20),
    line: JSON.stringify({
      timestamp: iso(minute, second, 20),
      level: 'warn',
      service: 'device-gateway',
      requestId: reqId,
      status: 404,
      message: `no registration for device DEV-${dev}`,
    }),
  });
}

for (const [minute, second, clinic, retry] of [[30, 5, 'clinic-14', 2], [30, 9, 'clinic-15', 4], [31, 2, 'clinic-14', 2]]) {
  const reqId = nextReq();
  access.push(accessLine({
    at: iso(minute, second),
    method: 'POST',
    route: '/api/v1/readings',
    status: 429,
    bytes: 72,
    ua: DEVICE_UA,
    reqId,
    rt: 0.011,
  }));
  jsonl.push({
    at: iso(minute, second, 15),
    line: JSON.stringify({
      timestamp: iso(minute, second, 15),
      level: 'warn',
      service: 'device-gateway',
      requestId: reqId,
      status: 429,
      message: `rate limit exceeded for clinic ${clinic}, retry after ${retry}s`,
    }),
  });
}

for (const minute of [2, 8, 25, 40]) {
  plain.push({
    at: iso(minute, 1, 5),
    line: `${iso(minute, 1, 5)} INFO [reading-api] accepted batch of ${10 + minute} readings`,
  });
}

plain.push({
  at: iso(21, 44, 10),
  line: `${iso(21, 44, 10)} WARN reading-api - retry budget exhausted for request_id=${hero}`,
});

jsonl.push({
  at: iso(16, 1),
  line: '{"timestamp":"2026-03-12T08:16:01.000Z","level":"error","message":',
});
plain.push({
  at: '2026-03-12T09:00:00.000Z',
  line: '[reader] log chunk ended early',
});

function writeSorted(name, rows) {
  const lines = [...rows].sort((a, b) => a.at.localeCompare(b.at)).map((row) => row.line);
  writeFileSync(path.join(outDir, name), `${lines.join('\n')}\n`);
}

writeSorted('edge-access.log', access);
writeSorted('device-gateway.jsonl', jsonl);
writeSorted('reading-api.log', plain);

console.log(`wrote ${access.length} access, ${jsonl.length} json, ${plain.length} plain`);
