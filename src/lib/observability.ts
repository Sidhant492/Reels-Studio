import { randomUUID } from 'node:crypto';

export function createRequestId() {
  return randomUUID();
}

export function logApiFailure(requestId: string, route: string, error: unknown) {
  console.error(JSON.stringify({
    level: 'error',
    event: 'api_failure',
    requestId,
    route,
    errorName: error instanceof Error ? error.name : 'UnknownError',
    timestamp: new Date().toISOString(),
  }));
}
