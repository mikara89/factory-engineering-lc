import { contract } from "../shared/contract.js";
import { dbosHost } from "./host.js";

contract("dbos", () => dbosHost(`dbos_${process.pid}_${Date.now()}`));
