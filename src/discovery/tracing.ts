/** LangChain turns tracing on when one of these is "true". */
const TRACING_SETTINGS = ["LANGSMITH_TRACING_V2", "LANGCHAIN_TRACING_V2", "LANGSMITH_TRACING", "LANGCHAIN_TRACING"];

/** Requests can be private. External tracing needs owner approval, so the environment cannot turn it on. */
export function disableTracing(): void {
  for (const name of TRACING_SETTINGS) {
    process.env[name] = "false";
  }
}
