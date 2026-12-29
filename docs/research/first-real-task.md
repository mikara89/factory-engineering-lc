# First real task in Discovery

[Docs index](../README.md) › Research

**On this page:** [Result](#result) · [What happened](#what-happened) · [What helped](#what-helped) · [What did not help](#what-did-not-help) · [Cost and time](#cost-and-time) · [Approved criteria](#approved-criteria) · [Next](#next)

Question: does Discovery help with real work? Date: 29 December 2026. Model: `deepseek-flash`, approved by the owner for this task only.

## Result

**Yes, but a person must read carefully.** The unclear request of [#29](https://github.com/mikara89/factory-engineering-lc/issues/29) became five criteria that a test or a measurement can check. The model also lost a requirement in each new version, and Factory did not say so.

One task does not measure quality.

## What happened

| Step | Result |
| --- | --- |
| Request | The text of [#29](https://github.com/mikara89/factory-engineering-lc/issues/29), written as one request |
| Version 1 | "Fast" had no number, and one criterion described a design |
| Change | The person set a target, and asked for a measurement before any change of code |
| Analysis failed | The answer was not usable. Factory refused it, and a retry worked. |
| Version 2 | Clear target, but the check after a killed worker was lost |
| Change | The person asked for this check again, as a test |
| Version 3 | Approved |

An AI assistant wrote the request, compared the versions and suggested the texts of both changes. The person agreed to each one and approved version 3. So this does not show how a person works with Discovery alone.

## What helped

- The model asked what "fast" means. The issue had no answer to that.
- "Measure first, and change nothing when it is fast enough" is now a requirement. This can save the complete implementation.
- The history shows each version, comment and decision.

## What did not help

| Problem | Follow-up |
| --- | --- |
| A new version can lose a requirement without a warning | [#60](https://github.com/mikara89/factory-engineering-lc/issues/60) |
| An unusable answer hides its cause and its token use | [#59](https://github.com/mikara89/factory-engineering-lc/issues/59) |
| The model does not know the code. It asked questions that our code can answer. | None yet. Decide after more tasks. |
| The command-line app records the system user as the approver. It cannot know who typed the command. | Known limit for one person on one computer |

## Cost and time

- Four calls. Three of them used 2,069 input and 811 output tokens. The failed call is not counted, because Factory did not record it. The charge was not checked.
- About 12 minutes from the request to the approval. We did not measure how much of this was work of the person.

## Approved criteria

1. A repeatable performance test exists that runs 10 users at the same time, each with 50 items with 20 versions, and sends 100 requests to `GET /items`.
2. On that test, 95 of the 100 requests finish in less than 500 milliseconds on one development computer.
3. The present version is measured with that test before any code change. If it already meets the target, no code is changed and the measurement is reported.
4. `GET /items` and the single item return the same status, including when the list is built while many users make requests.
5. A test kills a worker during the analysis, then compares both statuses before and after another worker finishes the work.

## Next

Measure the present version (criteria 1 to 3). If it is fast enough, there is no code to change, and the first Delivery slice ([#55](https://github.com/mikara89/factory-engineering-lc/issues/55)) needs another task.
