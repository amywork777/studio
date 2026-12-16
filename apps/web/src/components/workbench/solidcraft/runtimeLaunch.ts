export function editorLaunchUrl(href: string): string {
  const url = new URL(href);
  url.searchParams.set("embed", "editor");
  return url.href;
}
