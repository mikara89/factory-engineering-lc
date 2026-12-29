/** LangChain turns tracing on when one of these is "true". */
const TRACING_SETTINGS = ["LANGSMITH_TRACING_V2", "LANGCHAIN_TRACING_V2", "LANGSMITH_TRACING", "LANGCHAIN_TRACING"];

/** LangChain prints every request and answer when this is "true". */
const PRINT_SETTING = "LANGCHAIN_VERBOSE";

/** Requests can be private. External tracing needs owner approval, so the environment cannot turn it on. Also stops LangChain from printing. */
export function disableTracing(): void {
  for (const name of [...TRACING_SETTINGS, PRINT_SETTING]) {
    process.env[name] = "false";
  }
}
