import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";

const { verifyOtp, exchangeCodeForSession, createClient } = vi.hoisted(() => ({
  verifyOtp: vi.fn(),
  exchangeCodeForSession: vi.fn(),
  createClient: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({ createClient }));

function request(query: string) {
  return new NextRequest(`https://planner.example/auth/callback?${query}`);
}

beforeEach(() => {
  vi.resetAllMocks();
  createClient.mockResolvedValue({ auth: { verifyOtp, exchangeCodeForSession } });
  verifyOtp.mockResolvedValue({ error: null });
  exchangeCodeForSession.mockResolvedValue({ error: null });
});

describe("email callback", () => {
  it("verifies a signup token without needing a PKCE code from the original browser", async () => {
    const response = await GET(request("token_hash=signup-token&type=email&next=/onboarding"));
    expect(verifyOtp).toHaveBeenCalledWith({ token_hash: "signup-token", type: "email" });
    expect(exchangeCodeForSession).not.toHaveBeenCalled();
    expect(response.headers.get("location")).toBe("https://planner.example/onboarding");
    expect(response.headers.get("location")).not.toContain("signup-token");
  });

  it("always sends a verified recovery token to password reset", async () => {
    const response = await GET(request("token_hash=recovery-token&type=recovery&next=/today"));
    expect(verifyOtp).toHaveBeenCalledWith({ token_hash: "recovery-token", type: "recovery" });
    expect(response.headers.get("location")).toBe("https://planner.example/reset-password");
  });

  it.each(["https://attacker.example", "//attacker.example", "/\\attacker.example", "/\n/attacker.example"])(
    "rejects an unsafe redirect %j", async (next) => {
      const response = await GET(request(`token_hash=token&type=email&next=${encodeURIComponent(next)}`));
      expect(response.headers.get("location")).toBe("https://planner.example/today");
    },
  );

  it.each(["", "token_hash=token", "token_hash=token&type=invite", "token_hash=&type=email&code=code"])(
    "rejects missing or unsupported email tokens: %s", async (query) => {
      const response = await GET(request(query));
      expect(createClient).not.toHaveBeenCalled();
      expect(response.headers.get("location")).toBe("https://planner.example/login?error=confirmation_failed");
    },
  );

  it.each(["email", "recovery"])("rejects expired or reused %s tokens", async (type) => {
    verifyOtp.mockResolvedValue({ error: { message: "Expired" } });
    const response = await GET(request(`token_hash=expired&type=${type}`));
    expect(response.headers.get("location")).toBe(`https://planner.example/login?error=${type === "recovery" ? "reset_failed" : "confirmation_failed"}`);
  });

  it("continues to exchange previously sent PKCE links", async () => {
    const response = await GET(request("code=legacy-code&next=/today"));
    expect(exchangeCodeForSession).toHaveBeenCalledWith("legacy-code");
    expect(verifyOtp).not.toHaveBeenCalled();
    expect(response.headers.get("location")).toBe("https://planner.example/today");
  });

  it("reports a failed PKCE recovery link", async () => {
    exchangeCodeForSession.mockResolvedValue({ error: { message: "Invalid code" } });
    const response = await GET(request("code=expired&next=/reset-password"));
    expect(response.headers.get("location")).toBe("https://planner.example/login?error=reset_failed");
  });
});
