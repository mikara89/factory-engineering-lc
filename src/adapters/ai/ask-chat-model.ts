import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { type AIMessage, HumanMessage, SystemMessage } from "@langchain/core/messages";
import type { Answer } from "../../discovery/ports/language-model.js";

/** Asks any LangChain chat model, without tools. */
export async function askChatModel(model: BaseChatModel, instructions: string, input: string): Promise<Answer> {
  const reply = await model.invoke([new SystemMessage(instructions), new HumanMessage(input)]);
  const used = (reply as AIMessage).usage_metadata;
  return {
    text: typeof reply.content === "string" ? reply.content : undefined,
    ...(used && { usage: { inputTokens: used.input_tokens, outputTokens: used.output_tokens } }),
  };
}
