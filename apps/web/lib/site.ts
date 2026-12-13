// Display URLs cannot change the browser origin accepted by the Go API.
export function siteDomain(value = process.env.CARD_DOMAIN): string {
  const host = value?.trim().toLowerCase();
  if (!host) return "bostoncrew.ru";
  if (
    host.length > 44 ||
    !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/u.test(host)
  ) {
    throw new Error(
      "CARD_DOMAIN must be a DNS hostname without protocol or path",
    );
  }
  return host;
}
