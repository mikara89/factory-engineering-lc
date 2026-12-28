import { contract } from "../shared/contract.js";
import { simpleHost } from "./host.js";

contract("simple", () => simpleHost(`simple_${process.pid}_${Date.now()}`));
