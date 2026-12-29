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
  const { DeepSeekModel, readKey } = await import("../adapters/ai/deepseek/deepseek-model.js");
  const { AnalystAgent } = await import("../discovery/agents/analyst-agent.js");
  const { withNotice } = await import("../adapters/ai/analyst-with-notice.js");
  const model = new DeepSeekModel(readKey(process.env.FACTORY_DEEPSEEK_KEY_FILE));
  return withNotice(new AnalystAgent(model), warn);
}
