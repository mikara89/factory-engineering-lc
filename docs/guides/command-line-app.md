# Command-line app

[Docs index](../README.md) › Guides

Discovery for one person on one computer. Install and build it first, as shown in the [main README](../../README.md#try-it).

| Command | Result |
| --- | --- |
| `start "<request>"` | Proposes requirements |
| `list` | All attempts |
| `show <id>` | The current proposal |
| `history <id>` | Every version, comment and decision |
| `change <id> "<what to change>" --version <n>` | A new version |
| `approve <id> --version <n>` | Approves the version that you reviewed |
| `decline <id> "<reason>" --version <n>` | A decision not to implement |
| `continue <id>` | Continues interrupted or failed work |
| `export <id> --out <file>` | Approved requirements in a new file |

Write `node apps/cli/dist/main.js` before each command. For example:

```text
node apps/cli/dist/main.js change <id> "Use half-up rounding" --version 1
```

## Good to know

- Data is saved in `.factory/` in the current folder. Set `FACTORY_DATA` to use another folder.
- The app trusts the name of the user and the local files. For several people, use the [service](service.md).
- Add `--json` to get the result as JSON.
- To use a real AI model, see [DeepSeek](deepseek.md).
