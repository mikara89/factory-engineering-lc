export class ItemNotFound extends Error {
  constructor() {
    super("item not found");
  }
}
/** The item is in a state that does not allow the action. */
export class NotAllowedNow extends Error {}
