import { describe, expect, it } from 'vitest';
import { startStub } from '../../testing/http-stub.js';
import { StoreApiError, StoreUnavailableError } from '../../domain/models/errors.model.js';
import { StoreClient } from './store-client.service.js';

describe('StoreClient', () => {
  it('unwraps successful responses', async () => {
    const { url, requests } = await startStub((res) => res.end('{"success":true,"data":{"id":"1"}}'));
    expect(await new StoreClient({ baseUrl: url }).findOrder('ORD-1')).toEqual({ id: '1' });
    expect(requests[0]?.url).toBe('/api/orders/number/ORD-1');
  });

  it('lists orders in the requested order, newest first by default', async () => {
    const { url, requests } = await startStub((res) => res.end('{"success":true,"data":{"data":[]}}'));
    const client = new StoreClient({ baseUrl: url });
    await client.listOrders({ limit: 5 });
    await client.listOrders({ limit: 5, status: 'pending', oldestFirst: true });
    expect(requests.map((request) => request.url)).toEqual([
      '/api/orders?limit=5&sortBy=createdAt&sortOrder=desc',
      '/api/orders?limit=5&status=pending&sortBy=createdAt&sortOrder=asc',
    ]);
  });

  it('returns undefined for an order that does not exist', async () => {
    const { url } = await startStub((res) =>
      res.writeHead(404).end('{"success":false,"error":{"code":"ORDER_NOT_FOUND","message":"Order not found"}}'),
    );
    expect(await new StoreClient({ baseUrl: url }).findOrder('ORD-1')).toBeUndefined();
  });

  it('prefers the detailed reason when the API refuses a request', async () => {
    const { url } = await startStub((res) =>
      res.writeHead(400).end(
        '{"success":false,"error":{"code":"INVALID_ORDER_STATUS","message":"Invalid","details":{"message":"Cannot cancel completed orders"}}}',
      ),
    );
    const error = await new StoreClient({ baseUrl: url }).cancelOrder('1', { restockItems: true }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(StoreApiError);
    expect(error).toMatchObject({ code: 'INVALID_ORDER_STATUS', message: 'Cannot cancel completed orders' });
  });

  it('retries reads after a server error', async () => {
    let calls = 0;
    const { url } = await startStub((res) =>
      ++calls === 1 ? res.writeHead(503).end('{}') : res.end('{"success":true,"data":{"id":"1"}}'),
    );
    expect(await new StoreClient({ baseUrl: url }).findOrder('ORD-1')).toEqual({ id: '1' });
    expect(calls).toBe(2);
  });

  it('never retries writes', async () => {
    const { url, requests } = await startStub((res) => res.writeHead(503).end('{}'));
    await expect(new StoreClient({ baseUrl: url }).cancelOrder('1', { restockItems: true })).rejects.toThrow(StoreUnavailableError);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ url: '/api/orders/1/cancel', body: { restockItems: true } });
  });

  it('reports a timeout as unavailable', async () => {
    const { url } = await startStub(() => undefined);
    const client = new StoreClient({ baseUrl: url, timeoutMs: 50, readAttempts: 1 });
    await expect(client.findOrder('ORD-1')).rejects.toThrow(StoreUnavailableError);
  });
});
