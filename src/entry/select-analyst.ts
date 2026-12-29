import { UserError } from "../discovery/domain/errors.js";
import type { Analyst } from "../discovery/ports/analyst.js";

const warn = (): void => console.error("Sending the request and comments to DeepSeek. Do not use private data.");

/** The external service is used only when the operator selects it. Loads only the libraries that are needed. */
export async function selectAnalyst(): Promise<Analyst> {
  const name = process.env.FACTORY_ANALYST ?? "placeholder";
  if (name === "placeholder") {
    const { placeholderAnalyst } = await import("../adapters/ai/placeholder/placeholder-analyst.js");
    return placeholderAnalyst();
  }
  if (name !== "deepseek") {
    throw new UserError(`unknown FACTORY_ANALYST: ${name}`);
  }
  const { DeepSeekAnalyst, readKey } = await import("../adapters/ai/deepseek/deepseek-analyst.js");
  const { withNotice } = await import("../adapters/ai/analyst-with-notice.js");
  return withNotice(new DeepSeekAnalyst(readKey(process.env.FACTORY_DEEPSEEK_KEY_FILE)), warn);
}
