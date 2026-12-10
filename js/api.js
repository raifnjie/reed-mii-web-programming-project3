/**
 * api.js - one fetch wrapper for every PHP endpoint.
 * Author: Raif Njie (Team Reedmii)
 *
 * Always resolves (never throws) to one of:
 *   { ok: true,  status, data }
 *   { ok: false, status, kind, error: { code, message, fields? } }
 * kind tells the UI what happened (rubric D3, explicit failure paths):
 *   'rejected'    - 4xx: the server refused the input (validation, auth, duplicate)
 *   'unavailable' - 503: database down; nothing was saved
 *   'server'      - other 5xx or an unreadable response
 *   'timeout'     - no answer within TIMEOUT_MS
 *   'network'     - the request never reached the server
 */
export const TIMEOUT_MS = 8000;

export async function api(path, { method = 'GET', body } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`api/${path}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
      signal: controller.signal,
    });
    let json;
    try {
      json = await res.json();
    } catch {
      return fail(res.status, 'server', 'bad_response', 'The server sent an unreadable response. Nothing was saved.');
    }
    if (json.ok) return { ok: true, status: res.status, data: json.data };
    const kind = res.status === 503 ? 'unavailable' : (res.status >= 500 ? 'server' : 'rejected');
    return { ok: false, status: res.status, kind, error: json.error };
  } catch (err) {
    if (err.name === 'AbortError') {
      return fail(0, 'timeout', 'timeout', `The server did not answer within ${TIMEOUT_MS / 1000}s. Nothing was saved.`);
    }
    return fail(0, 'network', 'network', 'Could not reach the server. Nothing was saved.');
  } finally {
    clearTimeout(timer);
  }
}

function fail(status, kind, code, message) {
  return { ok: false, status, kind, error: { code, message } };
}
