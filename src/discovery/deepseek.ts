import { readFileSync } from "node:fs";
import { ChatDeepSeek } from "@langchain/deepseek";
import { type Analyst, modelAnalyst } from "./analyst.js";
import { UserError } from "./errors.js";

export const MODEL = "deepseek-flash";
/** Limits the cost of one call. A proposal needs far less. */
const MAX_OUTPUT_TOKENS = 4_000;

/** The file holds only the key. The key is never logged, saved or passed in the environment. */
export function readKey(file: string | undefined): string {
  if (!file) throw new UserError("set FACTORY_DEEPSEEK_KEY_FILE to the path of the file with the DeepSeek API key");
  let key: string;
  try {
    key = readFileSync(file, "utf8")
      .replace(/^\uFEFF/, "")
      .trim();
  } catch {
    throw new UserError(`cannot read the DeepSeek key file: ${file}`);
  }
  if (!/^[\w-]+$/.test(key)) throw new UserError(`the DeepSeek key file must hold only the key: ${file}`);
  return key;
}

export function deepseekAnalyst(apiKey: string, baseURL?: string): Analyst {
  const analyst = modelAnalyst(
    MODEL,
    new ChatDeepSeek({
      apiKey,
      model: MODEL,
      maxTokens: MAX_OUTPUT_TOKENS,
      timeout: 60_000,
      maxRetries: 1,
      modelKwargs: { response_format: { type: "json_object" }, thinking: { type: "disabled" } },
      // The client can print requests. OPENAI_LOG must not turn this on.
      configuration: { logLevel: "off", ...(baseURL && { baseURL }) },
    }),
  );
  return {
    name: analyst.name,
    async propose(input) {
      try {
        return await analyst.propose(input);
      } catch (error) {
        // The message becomes part of the saved history.
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`DeepSeek call failed: ${message.replaceAll(apiKey, "[key]").slice(0, 300)}`);
      }
    },
  };
}
