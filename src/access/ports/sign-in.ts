/** Finds the user of a request from its `Authorization` header. Undefined when nobody is signed in. */
export interface SignIn {
  userOf(authorization: string | undefined): Promise<string | undefined>;
}
