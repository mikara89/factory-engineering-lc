import type { Analyst } from "./analyst.js";
import { UserError } from "./errors.js";

/** The external service is used only when the operator selects it. */
export async function selectAnalyst(): Promise<Analyst> {
  const name = process.env.FACTORY_ANALYST ?? "placeholder";
  if (name === "placeholder") return (await import("./analyst.js")).placeholderAnalyst();
  if (name !== "deepseek") throw new UserError(`unknown FACTORY_ANALYST: ${name}`);
  const { deepseekAnalyst, readKey } = await import("./deepseek.js");
  const { withNotice } = await import("./analyst.js");
  return withNotice(deepseekAnalyst(readKey(process.env.FACTORY_DEEPSEEK_KEY_FILE)), () =>
    console.error("Sending the request and comments to DeepSeek. Do not use private data."),
  );
}
