import { MemorySaver } from "@langchain/langgraph";
import { ports } from "../shared/doubles.js";
import { buildWorkflow } from "../shared/workflow.js";

// Skein.js replaces the checkpointer with its own PostgreSQL one for each run.
export const graph = buildWorkflow(ports(), new MemorySaver());
// Skein.js does not repeat a failed run, so LangGraph must repeat the failed node.
graph.retryPolicy = { maxAttempts: 3, initialInterval: 1000, backoffFactor: 1, jitter: false };
