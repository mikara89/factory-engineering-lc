# TypeScript style

[Docs index](README.md)

Goal: a new developer can explain a function after one reading.

Base: the [Google TypeScript Style Guide](https://google.github.io/styleguide/tsguide.html) by Google, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). The rules below are ours and have priority. Biome formats the code.

## Checked by Biome

- A function has at most 40 lines and a complexity of at most 10. Test files have no limit for lines.
- A function has at most 3 parameters. Use one object when more are needed.
- `if`, `else` and loops always have braces.
- No nested ternaries.
- Imports follow the direction in [0004](decisions/0004-ports-and-adapters.md).

Do not switch a rule off to pass the check. If an exception is necessary, give the reason in the ignore comment.

## Checked in review

**Structure**

- One file has one responsibility. Its name says what it is.
- One function does one thing, at one level of detail. Give a step a name instead of nesting it.
- Handle special cases first and return early.
- Keep SQL in storage files. Keep business rules out of them.

**Functions or classes**

Use the simplest form that shows the intent.

| Situation | Use |
| --- | --- |
| A rule, a calculation or a conversion | A pure function: the same input gives the same result, with no database, clock or network |
| Data | A `readonly` type without methods. Return a new value instead of changing the input. |
| Something that holds a connection, settings or other dependencies | A class with a constructor, for example `DeepSeekModel` or `PostgresItemStore` |
| Something that several products can provide | An interface (port), and one class for each product |

- Decide first with pure functions, then act. Example: `checkDecision()` decides, and the store saves.
- Combine objects. Do not use inheritance, except for error types.
- Do not write a class that has only one method and no dependencies. Use a function.
- Do not write a large function that returns an object with many methods. Use a class.
- Do not add functional libraries, currying or long chains. A simple loop is fine when it is easier to read.

**Names**

- Use full words: `database`, not `db`. Short names are only for a few lines, for example in `map`.
- A function name is a verb: `applyDecision`. A yes-or-no value reads as a statement: `isCancelled`.
- Use the same word for the same thing everywhere.

**Types**

- Exported functions state their parameter and return types.
- Do not use `any`. Avoid `as`. Validate data from outside instead.
- Use a union of named states instead of several optional fields.

**Errors and comments**

- Never ignore an error without a comment that says why this is safe.
- A comment explains why, not what. If code needs a comment to say what it does, rename or split it first.

**Tests**

- The name of a test states the behavior.
- One test shows one behavior. Move long preparation to a named helper.

## Example

Avoid:

```ts
if (a) { if (b.c) await x(b); else if (b.d && !e) await y(b); else return; }
```

Prefer:

```ts
const step = nextStep(item);
if (step === "wait-for-person") {
  return;
}
await runStep(item, step);
```
