// Has no imports, so that the command line can check an id without delay.
export const isAttemptId = (text: string): boolean => /^[0-9a-f]{8}$/.test(text);
