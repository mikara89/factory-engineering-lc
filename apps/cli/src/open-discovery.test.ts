import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { AIMessage } from "@langchain/core/messages";
import { fakeModel } from "@langchain/core/testing";
import { withNotice } from "factory/adapters/ai/analyst-with-notice.js";
import { askChatModel } from "factory/adapters/ai/ask-chat-model.js";
import { AnalystAgent } from "factory/discovery/agents/analyst-agent.js";
import type { Decision } from "factory/discovery/domain/decision.js";
import { UserError } from "factory/discovery/domain/errors.js";
import type { Proposal } from "factory/discovery/domain/proposal.js";
import { requirementsDocument } from "factory/discovery/domain/requirements-document.js";
import type { Analyst, AnalystInput } from "factory/discovery/ports/analyst.js";
import { openDiscovery } from "./open-discovery.js";
import { attemptView, historyView } from "./views.js";

const root = mkdtempSync(join(tmpdir(), "factory-discovery-"));
const opened: { close(): void }[] = [];
after(() => {
  for (const d of opened) {
    d.close();
  }
  rmSync(root, { recursive: true, force: true });
});
let count = 0;
const newDir = () => join(root, String(++count));
const open = (dir: string, analyst: Analyst) => {
  const d = openDiscovery(dir, analyst);
  opened.push(d);
  return d.attempts;
};

const proposal = (over: { summary?: string } = {}): Proposal => ({
  recommendation: "implement",
  summary: "Round totals",
  criteria: ["1.005 rounds to 1.01"],
  openQuestions: [],
  ...over,
});
const doNot: Proposal = {
  recommendation: "do-not-implement",
  summary: "Covered",
  missing: [],
  alternatives: ["Microsoft 365"],
};
/** Replies in order. A function can delay or fail. */
function scripted(...replies: (unknown | (() => unknown))[]) {
  const inputs: AnalystInput[] = [];
  const analyst: Analyst = {
    name: "test double",
    async propose(input) {
      inputs.push(input);
      const reply = replies.shift();
      return { output: typeof reply === "function" ? await reply() : reply };
    },
  };
  return { analyst, inputs };
}
const decide = (action: Decision["action"], version: number, comment = "Reviewed"): Decision => ({
  actor: "owner",
  action,
  version,
  comment,
});
const types = (a: { events: { type: string }[] }) => a.events.map((e) => e.type);

test("a changed proposal is a new version that needs its own approval", async () => {
  const { analyst, inputs } = scripted(proposal(), proposal({ summary: "Round totals half up" }));
  const d = open(newDir(), analyst);
  const { id, status } = await d.start("Totals are wrong", "owner");
  assert.equal(status, "waiting-for-decision");

  const changed = await d.decide(id, decide("change", 1, "State the rounding rule"));
  assert.equal(changed.versions.length, 2);
  assert.deepEqual(inputs[1], {
    request: "Totals are wrong",
    previous: proposal(),
    comments: ["State the rounding rule"],
  });

  await assert.rejects(d.decide(id, decide("approve", 1)), /current version is 2/);
  assert.equal((await d.show(id)).status, "waiting-for-decision");
  const approved = await d.decide(id, decide("approve", 2));
  assert.equal(approved.status, "approved");
  assert.deepEqual(types(approved), ["requested", "proposed", "change", "proposed", "decision-rejected", "approve"]);
  await assert.rejects(d.decide(id, decide("decline", 2)), /does not wait for a decision: approved/);

  const document = requirementsDocument(approved);
  assert.match(document, /Version: 2\n- Approved by: owner/);
  assert.match(document, /1\. 1\.005 rounds to 1\.01/);
  assert.match(historyView(approved), /change v1 {2}owner: State the rounding rule/);
});

test("the owner can decline with a reason, and declined requirements cannot be exported", async () => {
  const d = open(newDir(), scripted(doNot).analyst);
  const { id } = await d.start("Build a mail client", "owner");
  const view = attemptView(await d.show(id));
  assert.match(view, /Alternatives:\n- Microsoft 365/);
  assert.doesNotMatch(view, /Acceptance criteria|cli\.js approve/);
  await assert.rejects(d.decide(id, decide("approve", 1)), /no requirements to approve/);
  await assert.rejects(d.decide(id, decide("decline", 1, "")), /needs a comment/);
  const declined = await d.decide(id, decide("decline", 1, "An existing tool covers it"));
  assert.equal(declined.status, "declined");
  assert.equal(declined.events.at(-1)?.detail, "An existing tool covers it");
  assert.throws(() => requirementsDocument(declined), UserError);
});

test("failed analysis is recorded, never becomes a proposal, and can be tried again", async () => {
  const d = open(
    newDir(),
    scripted(
      "Looks good",
      () => {
        throw new Error("provider unavailable");
      },
      proposal(),
    ).analyst,
  );
  const first = await d.start("Totals are wrong", "owner");
  assert.equal(first.status, "analysis-failed");
  assert.deepEqual(first.versions, []);
  await assert.rejects(d.decide(first.id, decide("approve", 1)), /does not wait for a decision/);
  const second = await d.resume(first.id);
  assert.equal(second.events.at(-1)?.detail, "provider unavailable");
  const third = await d.resume(first.id);
  assert.equal(third.status, "waiting-for-decision");
  assert.deepEqual(types(third), ["requested", "analysis-failed", "analysis-failed", "proposed"]);
});

test("one of two simultaneous decisions is recorded", async () => {
  const dir = newDir();
  let analysing = () => {};
  let finish = () => {};
  const started = new Promise<void>((r) => (analysing = r));
  const gate = new Promise<void>((r) => (finish = r));
  const first = open(
    dir,
    scripted(proposal(), async () => {
      analysing();
      await gate;
      return proposal();
    }).analyst,
  );
  const second = open(dir, scripted().analyst);
  const { id } = await first.start("Totals are wrong", "owner");
  const change = first.decide(id, decide("change", 1, "Be exact"));
  await started;
  await assert.rejects(second.decide(id, decide("approve", 1)), /in use by another process/);
  assert.equal((await second.show(id)).status, "interrupted");
  finish();
  assert.deepEqual(types(await change), ["requested", "proposed", "change", "proposed"]);
  assert.equal((await second.decide(id, decide("approve", 2))).status, "approved");
});

test("attempts are listed newest first and unknown attempts are refused", async () => {
  const d = open(newDir(), scripted(proposal(), proposal()).analyst);
  assert.deepEqual(await d.list(), []);
  const a = await d.start("First", "owner");
  await new Promise((r) => setTimeout(r, 5));
  const b = await d.start("Second", "owner");
  assert.deepEqual(
    (await d.list()).map((x) => x.id),
    [b.id, a.id],
  );
  for (const id of ["00000000", "../../x", ""]) {
    await assert.rejects(d.show(id), UserError);
  }
  await assert.rejects(d.start("  ", "owner"), /empty/);
});

test("a chat model gives a validated proposal with its token use, without tools", async () => {
  const model = fakeModel().respond(
    new AIMessage({
      content: JSON.stringify(proposal()),
      usage_metadata: { input_tokens: 12, output_tokens: 34, total_tokens: 46 },
    }),
  );
  const ask = (instructions: string, input: string) => askChatModel(model, instructions, input);
  const d = open(newDir(), new AnalystAgent({ name: "fake", ask }));
  const { versions } = await d.start("Totals are wrong", "owner");
  assert.deepEqual(versions[0]?.usage, { inputTokens: 12, outputTokens: 34 });
  assert.match(String(model.calls[0]?.messages.at(-1)?.content), /Totals are wrong/);
});

test("text from a request or a model cannot control the terminal", async () => {
  const d = open(newDir(), scripted(proposal({ summary: "safe\u001b[2Jtext\u202e" })).analyst);
  const view = attemptView(await d.start("a\u001b]0;title\u0007b", "owner"));
  assert.doesNotMatch(view, /(?!\n)[\p{Cc}\p{Bidi_Control}]/u);
});

test("the notice appears only when the analyst is called", async () => {
  let notices = 0;
  const analyst = withNotice(scripted(proposal(), proposal()).analyst, () => notices++);
  const d = open(newDir(), analyst);
  const { id } = await d.start("Totals are wrong", "owner");
  assert.equal(notices, 1);
  await assert.rejects(d.decide(id, decide("change", 7)), /current version is 1/);
  await d.show(id);
  assert.equal(notices, 1);
  await d.decide(id, decide("change", 1));
  assert.equal(notices, 2);
});
