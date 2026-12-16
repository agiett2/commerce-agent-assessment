import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { onTestFinished } from 'vitest';

export interface IRecordedRequest {
  method?: string;
  url?: string;
  body: unknown;
}

/** Starts a throwaway HTTP server for one test. */
export async function startStub(
  respond: (response: ServerResponse, request: IncomingMessage) => void,
): Promise<{ url: string; requests: IRecordedRequest[] }> {
  const requests: IRecordedRequest[] = [];
  const server = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    requests.push({ method: request.method, url: request.url, body: body ? JSON.parse(body) : undefined });
    respond(response, request);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  onTestFinished(() => {
    server.closeAllConnections();
    server.close();
  });
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, requests };
}
