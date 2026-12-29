// PostgreSQL cannot save the character U+0000.
const text = (maxLength: number) => ({ type: "string", maxLength, pattern: "^[^\\u0000]*$" });
const UUID = "^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$";
const NOT_BLANK = { type: "string", pattern: "\\S" };

export const itemParams = { type: "object", properties: { id: { type: "string", pattern: UUID } } };

export const newItemBody = {
  type: "object",
  additionalProperties: false,
  required: ["request"],
  properties: { request: { allOf: [text(20_000), NOT_BLANK] } },
};

export const decisionBody = {
  type: "object",
  additionalProperties: false,
  required: ["action", "version"],
  properties: {
    action: { enum: ["approve", "change", "decline"] },
    version: { type: "integer", minimum: 1 },
    comment: { ...text(5_000), default: "" },
  },
};
