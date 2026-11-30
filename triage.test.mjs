import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";

let server;
let url;
before(async () => {
  server = spawn(process.execPath, ["server.mjs"], {
    cwd: new URL(".", import.meta.url),
    env: { ...process.env, PORT: "0" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const [output] = await once(server.stdout, "data", { signal: AbortSignal.timeout(5000) });
  url = output.toString().trim() + "/api/triage";
});
after(async () => {
  if (server && server.exitCode === null && server.signalCode === null) {
    const stopped = once(server, "exit");
    server.kill();
    await stopped;
  }
});

async function post(body) {
  const response = await fetch(url, { method: "POST", body });
  return [response.status, await response.json()];
}

test("invalid input", async () => {
  for (const body of ["{", "null", "{}", '{"text":42}', '{"text":"   "}']) {
    assert.deepEqual(await post(body), [400, { status: "invalid_input" }]);
  }
});

test("valid topics", async () => {
  for (const [text, topic] of [["доставка", "delivery"], ["цена", "pricing"], ["вопрос", "other"]]) {
    const [code, data] = await post(JSON.stringify({ text }));
    assert.equal(code, 200);
    assert.equal(data.status, "ready");
    assert.equal(data.topic, topic);
    assert.ok(data.draft.trim());
  }
});

test("provider failures require manual review and clear the draft", async () => {
  for (const text of ["[timeout]", "[error]", "[bad-json]", "[bad-topic]", "[empty-draft]"]) {
    assert.deepEqual(await post(JSON.stringify({ text })), [
      200, { status: "manual_review", topic: null, draft: null },
    ]);
  }
});
