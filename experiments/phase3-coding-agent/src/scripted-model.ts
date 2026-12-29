// A model without AI. It plays a list of tool calls, and records what the agent sends to it.
import { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { AIMessage, type BaseMessage } from "@langchain/core/messages";
import type { ChatResult } from "@langchain/core/outputs";

export type Step = { readonly tool: string; readonly args: Record<string, unknown> } | string;

export class ScriptedModel extends BaseChatModel {
  readonly requests: BaseMessage[][] = [];
  toolDefinitions: unknown[] = [];

  /** `repeat` plays the last step again and again. */
  constructor(private readonly steps: readonly Step[], private readonly repeat = false) {
    super({});
  }
  _llmType() {
    return "scripted";
  }
  override bindTools(tools: unknown[]) {
    this.toolDefinitions = tools;
    return this;
  }
  async _generate(messages: BaseMessage[]): Promise<ChatResult> {
    const index = this.requests.push(messages) - 1;
    const step = this.steps[this.repeat ? Math.min(index, this.steps.length - 1) : index] ?? "done";
    const usage_metadata = { input_tokens: 100, output_tokens: 10, total_tokens: 110 };
    const message = typeof step === "string"
      ? new AIMessage({ content: step, usage_metadata })
      : new AIMessage({ content: "", usage_metadata, tool_calls: [{ id: `call-${index}`, name: step.tool, args: step.args, type: "tool_call" }] });
    return { generations: [{ text: message.text, message }] };
  }
}
