// The Factory workflow without changes. The server replaces the checkpointer with its own.
import { MemorySaver } from "@langchain/langgraph";
import { placeholderAnalyst } from "../../packages/factory/dist/adapters/ai/placeholder/placeholder-analyst.js";
import { buildDiscovery } from "../../packages/factory/dist/discovery/workflow/workflow.js";

export const graph = buildDiscovery(placeholderAnalyst(), new MemorySaver());
