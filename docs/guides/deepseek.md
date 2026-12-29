# DeepSeek

[Docs index](../README.md) › Guides

DeepSeek is the AI model that can write real proposals. It is off by default.

> **Use test requests only.** Factory sends the request, the previous proposal and the comments to DeepSeek. This is not yet approved for private or client data ([0002](../decisions/0002-discovery-model.md)).

## Turn it on

1. Save the API key in a file outside the repository. The file must hold only the key.
2. Set two variables in PowerShell:

   ```powershell
   $env:FACTORY_ANALYST = "deepseek"
   $env:FACTORY_DEEPSEEK_KEY_FILE = "<path to the key file>"
   ```

The setting applies to one terminal. In another terminal, a `change` uses the placeholder. Each version shows which analyst made it. In the [service](service.md), only the worker needs these variables.

## Cost

| Where | What calls the model |
| --- | --- |
| Command-line app | Each `start` and `change`, and each retry with `continue` |
| Service | Each new item, change and retry. A failed analysis is tried at most three times, and each try can cost money. |

Factory shows token use but does not limit spending. DeepSeek uses a prepaid balance, so the balance is the limit.
