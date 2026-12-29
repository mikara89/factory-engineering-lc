import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { DeepSeekModel, readKey } from "./deepseek-model.js";

const KEY = "sk-fake-key-for-tests";

/** A local stand-in for the DeepSeek API. No test contacts the real service. */
async function server(t: TestContext, status: number, body: unknown) {
  const requests: { authorization: string | undefined; body: Record<string, unknown> }[] = [];
  const s = createServer(async (request, response) => {
    let text = "";
    for await (const chunk of request) {
      text += chunk;
    }
    requests.push({ authorization: request.headers.authorization, body: JSON.parse(text) });
    response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
  });
  await new Promise<void>((resolve) => s.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    s.closeAllConnections();
    s.close();
  });
  return { requests, model: new DeepSeekModel(KEY, `http://127.0.0.1:${(s.address() as AddressInfo).port}`) };
}
const completion = (content: string) => ({
  id: "1",
  object: "chat.completion",
  created: 0,
  model: "deepseek-flash",
  choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content } }],
  usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 },
});

test("a call is limited, asks for JSON, has no tools and reports token use", async (t) => {
  const { model, requests } = await server(t, 200, completion("{}"));
  const answer = await model.ask("Analyse", "Totals are wrong");
  assert.deepEqual(answer, { text: "{}", usage: { inputTokens: 100, outputTokens: 20 } });
  assert.equal(requests.length, 1);
  assert.equal(requests[0]?.authorization, `Bearer ${KEY}`);
  const { messages, max_tokens, tools, ...rest } = requests[0]?.body ?? {};
  assert.equal(max_tokens, 4000);
  assert.equal(tools, undefined);
  assert.deepEqual(
    [rest.model, rest.response_format, rest.thinking],
    ["deepseek-flash", { type: "json_object" }, { type: "disabled" }],
  );
  assert.deepEqual(messages, [
    { role: "system", content: "Analyse" },
    { role: "user", content: "Totals are wrong" },
  ]);
});

test("a refused call fails without the key in the message", async (t) => {
  const { model } = await server(t, 401, { error: { message: `Authentication failed for ${KEY}` } });
  await assert.rejects(model.ask("Analyse", "r"), (error: Error) => {
    assert.match(error.message, /DeepSeek call failed: .*\[key\]/s);
    assert.ok(!error.message.includes(KEY));
    return true;
  });
});

test("the key file must exist and hold only a key", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "factory-key-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "key.txt");
  writeFileSync(file, `\uFEFF${KEY}\r\n`);
  assert.equal(readKey(file), KEY);
  writeFileSync(file, "secret text here");
  assert.throws(
    () => readKey(file),
    (e: Error) => /must hold only the key/.test(e.message) && !e.message.includes("secret text"),
  );
  assert.throws(() => readKey(join(dir, "none")), /cannot read/);
  assert.throws(() => readKey(undefined), /FACTORY_DEEPSEEK_KEY_FILE/);
});

test("the environment cannot make the client print a request", async (t) => {
  process.env.OPENAI_LOG = "debug";
  t.after(() => {
    delete process.env.OPENAI_LOG;
  });
  const printed = (["debug", "info", "log"] as const).map((name) => t.mock.method(console, name, () => {}));
  const { model } = await server(t, 200, completion("{}"));
  await model.ask("Analyse", "Totals are wrong");
  assert.equal(printed.map((method) => method.mock.callCount()).join(), "0,0,0");
});
