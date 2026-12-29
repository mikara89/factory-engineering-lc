// The Factory workflow without changes. The server replaces the checkpointer with its own.
import { MemorySaver } from "@langchain/langgraph";
import { placeholderAnalyst } from "../../dist/adapters/ai/placeholder/placeholder-analyst.js";
import { buildDiscovery } from "../../dist/discovery/application/workflow.js";

export const graph = buildDiscovery(placeholderAnalyst(), new MemorySaver());
