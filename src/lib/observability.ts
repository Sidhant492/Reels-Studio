import { randomUUID } from 'node:crypto';

export function createRequestId() {
  return randomUUID();
}

function safeInstagramMetadata(error: unknown) {
  if (!error || typeof error !== 'object') return {};
  const source = error as Record<string, unknown>;
  const metadata: Record<string, string | number | boolean> = {};
  const safeIdentifier = (value: unknown, maxLength = 100) => typeof value === 'string'
    && value.length <= maxLength && /^[a-zA-Z0-9._:-]+$/.test(value) ? value : undefined;
  const safeInteger = (value: unknown, minimum: number, maximum: number) => typeof value === 'number'
    && Number.isSafeInteger(value) && value >= minimum && value <= maximum ? value : undefined;

  const stage = safeIdentifier(source.instagramStage, 48);
  const providerType = safeIdentifier(source.providerType, 80);
  const providerTraceId = safeIdentifier(source.providerTraceId, 100);
  const providerCode = safeInteger(source.providerCode, -2_147_483_648, 2_147_483_647);
  const providerSubcode = safeInteger(source.providerSubcode, -2_147_483_648, 2_147_483_647);
  const httpStatus = safeInteger(source.httpStatus, 100, 599);
  const instagramAccountCount = safeInteger(source.instagramAccountCount, 0, 1000);

  if (stage) metadata.integrationStage = stage;
  if (providerType) metadata.providerType = providerType;
  if (providerTraceId) metadata.providerTraceId = providerTraceId;
  if (providerCode !== undefined) metadata.providerCode = providerCode;
  if (providerSubcode !== undefined) metadata.providerSubcode = providerSubcode;
  if (httpStatus !== undefined) metadata.httpStatus = httpStatus;
  if (instagramAccountCount !== undefined) metadata.instagramAccountCount = instagramAccountCount;
  if (source.businessIdPresent === true || source.businessIdPresent === false) {
    metadata.businessIdPresent = source.businessIdPresent;
  }
  return metadata;
}

export function logApiFailure(requestId: string, route: string, error: unknown) {
  console.error(JSON.stringify({
    level: 'error',
    event: 'api_failure',
    requestId,
    route,
    errorName: error instanceof Error ? error.name : 'UnknownError',
    ...safeInstagramMetadata(error),
    timestamp: new Date().toISOString(),
  }));
}
