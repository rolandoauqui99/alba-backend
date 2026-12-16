import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { WebSocketServer } from "ws";
import { CadWebSocketTransport } from "../dist/index.js";

async function serverFixture(t, onMessage, options = {}) {
  const server = new WebSocketServer({ port: 0, host: "127.0.0.1" });
  await once(server, "listening");
  const client = new CadWebSocketTransport(
    `ws://127.0.0.1:${server.address().port}`,
    options,
  );
  server.on("connection", (socket) =>
    socket.on("message", (data) => onMessage(socket, JSON.parse(data))),
  );
  t.after(async () => {
    client.close();
    for (const socket of server.clients) socket.terminate();
    await new Promise((resolve) => server.close(resolve));
  });
  return { client, server };
}

test("concurrent connect calls share a socket; out-of-order responses retain request identity", async (t) => {
  const { client, server } = await serverFixture(t, (socket, request) => {
    setTimeout(
      () =>
        socket.send(
          JSON.stringify({ id: request.id, ok: true, data: request.value }),
        ),
      request.delay,
    );
  });
  await Promise.all([client.connect(), client.connect()]);
  assert.equal(server.clients.size, 1);
  const values = await Promise.all([
    client.send({ value: "first", delay: 20 }),
    client.send({ value: "second", delay: 0 }),
  ]);
  assert.deepEqual(
    values.map((value) => value.data),
    ["first", "second"],
  );
});

test("request timeouts reject without retrying mutations", async (t) => {
  let requests = 0;
  const { client } = await serverFixture(
    t,
    () => {
      requests++;
    },
    { requestTimeoutMs: 30 },
  );
  await client.connect();
  await assert.rejects(
    client.send({ type: "mutation" }),
    /execution state is unknown/,
  );
  assert.equal(requests, 1);
});

test("disconnect rejects outstanding requests and permits safe repeated close", async (t) => {
  const { client } = await serverFixture(t, (socket) => socket.close());
  await client.connect();
  await assert.rejects(client.send({ type: "test" }), /cerrada/);
  client.close();
  client.close();
  assert.throws(() => client.send({}), /No conectado/);
});
