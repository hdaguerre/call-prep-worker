import { describe, it, expect } from "vitest";
import { parseHostname } from "../src/domain";

describe("parseHostname", () => {
  it.each(["runware.ai", "www.example.co.uk", "Photoroom.com", " krea.ai ", "https://captions.ai", "https://hedra.com/"])(
    "accepts %s", (input) => {
      expect(parseHostname(input).ok).toBe(true);
    });

  it("normalises to a bare lowercase hostname", () => {
    const r = parseHostname("https://WWW.Krea.ai/");
    expect(r.ok && r.hostname).toBe("www.krea.ai");
  });

  it.each([
    "127.0.0.1", "localhost", "10.0.0.1", "[::1]", "foo.internal", "a.local", "a.com:8080",
    "a.com/path", "http://a.com/x?y=1", "user@a.com", "", "nodot", "a..com", "-a.com",
    "169.254.169.254", "a.com#frag", "x".repeat(300) + ".com",
  ])("rejects %s", (input) => {
    expect(parseHostname(input).ok).toBe(false);
  });
});
