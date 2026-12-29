/** A signed-in person. */
export interface User {
  /** Never changes. Decides who owns an item. */
  readonly id: string;
  /** For people to read. It can change, and two users can have the same name. */
  readonly name: string;
}

export type SignInResult =
  | { readonly kind: "user"; readonly user: User }
  | { readonly kind: "not-signed-in" }
  /** The token is valid, but this person or application may not use Factory. */
  | { readonly kind: "no-access" };

/** Checks the `Authorization` header of a request. */
export interface SignIn {
  check(authorization: string | undefined): Promise<SignInResult>;
}
