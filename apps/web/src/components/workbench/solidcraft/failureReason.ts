/**
 * Why SolidCraft stepped aside (`nativeFailure`), as one line a person can read: a Python traceback
 * is its last line, at the last place it names; anything else is what was said.
 */
export function failureReason(failure: string): string {
  const said = failure
    .slice(failure.indexOf(":") + 1)
    .trim()
    .replace(/^(?:Error:\s*)+/, "");
  if (!/^Traceback /m.test(said)) return said.replace(/\s+/g, " ");
  const what = said
    .split("\n")
    .at(-1)!
    .trim()
    .replace(/^\w+(?:Error|Exception):\s*/, "");
  const at = [...said.matchAll(/File "(?:[^"]*[\\/])?([^"\\/]+)", line (\d+)/g)].at(-1);
  return at ? `${at[1]}, line ${at[2]}: ${what}` : what;
}
