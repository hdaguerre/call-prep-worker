// Turns user input into a public hostname we are willing to fetch, or a reason why not.
// This is the server-side request forgery guard: no IPs, no internal names, no ports, no paths.

export type HostnameResult = { ok: true; hostname: string } | { ok: false; reason: string };

const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;
const BLOCKED_TLDS = new Set(["local", "localhost", "internal", "intranet", "lan", "home", "corp", "test", "invalid", "example", "onion"]);

export function parseHostname(input: string): HostnameResult {
  let s = (input ?? "").trim().toLowerCase();
  if (!s) return { ok: false, reason: "Enter a company domain, like example.com." };
  s = s.replace(/^https:\/\//, "");
  if (s.endsWith("/")) s = s.slice(0, -1);
  if (/[\/:?#@\[\]\s]/.test(s)) return { ok: false, reason: "Enter just the domain, like example.com: no path, port or http://." };
  if (s.length > 253) return { ok: false, reason: "That domain is too long." };
  if (/^[0-9.]+$/.test(s)) return { ok: false, reason: "IP addresses aren't accepted, only public domains." };
  const labels = s.split(".");
  if (labels.length < 2 || !labels.every((l) => LABEL.test(l))) return { ok: false, reason: "That doesn't look like a public domain." };
  const tld = labels[labels.length - 1];
  if (BLOCKED_TLDS.has(tld) || /^[0-9]+$/.test(tld)) return { ok: false, reason: "Only public domains are accepted." };
  return { ok: true, hostname: s };
}
