/** Requests and model output are untrusted. Removes control characters that could change the terminal. */
export const removeControlCharacters = (text: string): string =>
  text.replace(/(?![\n\t])[\p{Cc}\p{Bidi_Control}]/gu, "");

export const bulletList = (items: string[]): string[] =>
  items.length > 0 ? items.map((item) => `- ${item}`) : ["- None"];
