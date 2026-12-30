/** True if a field holds a text, even one that is not a length: a browser hides from `value` what is not a number. */
export const isFilled = (input: unknown): boolean => input instanceof HTMLInputElement && (input.value.trim() !== '' || input.validity.badInput)
