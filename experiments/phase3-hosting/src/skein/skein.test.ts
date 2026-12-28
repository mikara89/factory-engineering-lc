import { contract } from "../shared/contract.js";
import { skeinHost } from "./host.js";

contract("skein", () => skeinHost(`skein_${process.pid}_${Date.now()}`, 43000 + (process.pid % 1000)), {
  "an approval after cancel does not start the work again": "Skein.js has no cancelled state for an item, only for a run",
});
