import { describe, expect, it, vi, beforeEach } from "vitest";

import { buildAuthCallbackUrl, extractImplicitSessionTokens } from "@/lib/auth";
import {
  NATIVE_AUTH_CALLBACK_URL,
  exportCsvNatively,
  parseNativeAuthDeepLink,
} from "@/lib/capacitor";
import { buildFinancialReport, exportReportCsv } from "@/lib/reports";
import { ACCEPTED_EXTENSIONS, ACCEPTED_MIME_TYPES } from "@/lib/statement-parser";

const mockCapacitorState = {
  isNative: false,
  platform: "web",
};

vi.mock("@capacitor/core", () => ({
  Capacitor: {
    isNativePlatform: () => mockCapacitorState.isNative,
    getPlatform: () => mockCapacitorState.platform,
  },
}));

const writeFileMock = vi.fn();
const shareMock = vi.fn();

vi.mock("@capacitor/filesystem", () => ({
  Directory: { Cache: "CACHE" },
  Encoding: { UTF8: "utf8" },
  Filesystem: {
    writeFile: (...args: unknown[]) => writeFileMock(...args),
  },
}));

vi.mock("@capacitor/share", () => ({
  Share: {
    share: (...args: unknown[]) => shareMock(...args),
  },
}));

describe("Capacitor Stage 3 native integrations", () => {
  beforeEach(() => {
    mockCapacitorState.isNative = false;
    mockCapacitorState.platform = "web";
    writeFileMock.mockReset();
    shareMock.mockReset();
  });

  describe("Android auth deep-link parsing", () => {
    it("parses fintrack://auth/callback preserving query params and hash tokens", () => {
      const parsed = parseNativeAuthDeepLink(
        "fintrack://auth/callback?code=pkce_123&type=recovery#access_token=abc&refresh_token=xyz",
      );

      expect(parsed).toEqual({
        path: "/auth/callback",
        search: "?code=pkce_123&type=recovery",
        hash: "#access_token=abc&refresh_token=xyz",
      });
    });

    it("accepts triple-slash fintrack:///auth/callback links", () => {
      const parsed = parseNativeAuthDeepLink("fintrack:///auth/callback?token_hash=t1&type=signup");
      expect(parsed).toEqual({
        path: "/auth/callback",
        search: "?token_hash=t1&type=signup",
        hash: "",
      });
    });

    it("rejects non-fintrack schemes and unexpected routes", () => {
      expect(parseNativeAuthDeepLink("https://evil.example/auth/callback?code=1")).toBeNull();
      expect(parseNativeAuthDeepLink("javascript:alert(1)")).toBeNull();
      expect(parseNativeAuthDeepLink("fintrack://settings")).toBeNull();
      expect(parseNativeAuthDeepLink("fintrack://auth/other")).toBeNull();
      expect(parseNativeAuthDeepLink("")).toBeNull();
    });
  });

  describe("Supabase Auth redirect URLs and implicit token extraction", () => {
    it("returns fintrack://auth/callback when running natively", () => {
      expect(buildAuthCallbackUrl({ isNative: true, windowOrigin: "https://localhost" })).toBe(
        NATIVE_AUTH_CALLBACK_URL,
      );
    });

    it("preserves web origin callback URL on web", () => {
      expect(
        buildAuthCallbackUrl({ isNative: false, windowOrigin: "https://fintrack.example.com" }),
      ).toBe("https://fintrack.example.com/auth/callback");
    });

    it("extracts access_token and refresh_token from hash fragments", () => {
      expect(
        extractImplicitSessionTokens("#access_token=tok_a&refresh_token=tok_r&type=recovery"),
      ).toEqual({
        accessToken: "tok_a",
        refreshToken: "tok_r",
      });
      expect(extractImplicitSessionTokens("#access_token=only_one")).toBeNull();
      expect(extractImplicitSessionTokens("")).toBeNull();
    });
  });

  describe("Android file picker accepted MIME types", () => {
    it("includes MIME types and extensions for PDF, CSV, XLSX, and XLS", () => {
      expect(ACCEPTED_EXTENSIONS).toEqual([".pdf", ".csv", ".xlsx", ".xls"]);
      expect(ACCEPTED_MIME_TYPES).toContain("application/pdf");
      expect(ACCEPTED_MIME_TYPES).toContain("text/csv");
      expect(ACCEPTED_MIME_TYPES).toContain(
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      );
      expect(ACCEPTED_MIME_TYPES).toContain("application/vnd.ms-excel");
    });
  });

  describe("Native vs Web CSV export", () => {
    const sampleReport = buildFinancialReport(
      [
        {
          id: "tx-1",
          type: "expense",
          amount: 42.5,
          currency: "USD",
          category: "Food & Dining",
          description: "Coffee",
          date: "2026-12-01",
          paymentMethod: "Card",
          status: "Completed",
          notes: "",
          unsaved: false,
        },
      ],
      { start: "2026-12-01", end: "2026-12-31" },
      "USD",
    );

    it("writes CSV to cache and opens the native share sheet on Android", async () => {
      mockCapacitorState.isNative = true;
      mockCapacitorState.platform = "android";
      writeFileMock.mockResolvedValue({ uri: "file:///cache/exports/fintrack-report.csv" });
      shareMock.mockResolvedValue({ activityType: "android.intent.action.SEND" });

      const result = await exportReportCsv(sampleReport);

      expect(result.mode).toBe("native");
      expect(result.cancelled).toBe(false);
      expect(writeFileMock).toHaveBeenCalledWith(
        expect.objectContaining({
          directory: "CACHE",
          encoding: "utf8",
          recursive: true,
          path: "exports/fintrack-report-USD-2026-12-01-to-2026-12-31.csv",
        }),
      );
      expect(shareMock).toHaveBeenCalledWith(
        expect.objectContaining({
          files: ["file:///cache/exports/fintrack-report.csv"],
        }),
      );
    });

    it("treats share sheet dismissal as cancelled rather than throwing", async () => {
      mockCapacitorState.isNative = true;
      mockCapacitorState.platform = "android";
      writeFileMock.mockResolvedValue({ uri: "file:///cache/exports/report.csv" });
      shareMock.mockRejectedValue(new Error("Share canceled"));

      const outcome = await exportCsvNatively("../unsafe/report.csv", "a,b\n1,2");
      expect(outcome).toBe("cancelled");
      expect(writeFileMock).toHaveBeenCalledWith(
        expect.objectContaining({
          path: "exports/report.csv",
        }),
      );
    });

    it("preserves browser download behavior on web", async () => {
      mockCapacitorState.isNative = false;
      mockCapacitorState.platform = "web";

      const createObjectURLSpy = vi
        .spyOn(URL, "createObjectURL")
        .mockReturnValue("blob:fintrack-test");
      const revokeObjectURLSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
      const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

      const result = await exportReportCsv(sampleReport);

      expect(result.mode).toBe("web");
      expect(result.cancelled).toBe(false);
      expect(createObjectURLSpy).toHaveBeenCalledTimes(1);
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(revokeObjectURLSpy).toHaveBeenCalledWith("blob:fintrack-test");
      expect(writeFileMock).not.toHaveBeenCalled();

      createObjectURLSpy.mockRestore();
      revokeObjectURLSpy.mockRestore();
      clickSpy.mockRestore();
    });
  });
});
