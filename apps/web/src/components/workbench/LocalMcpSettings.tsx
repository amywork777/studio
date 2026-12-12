import { useEffect, useState } from "react";
import { SettingsRow, SettingsSection } from "../settings/settingsLayout";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";

type Status = { enabled: boolean; endpoint: string | null; token: string | null };
type Bridge = { status(): Promise<Status>; setEnabled(enabled: boolean): Promise<Status> };

export function LocalMcpSettings() {
  const bridge = (window as { studioLocalMcp?: Bridge }).studioLocalMcp;
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the running desktop listener when Settings opens
  useEffect(() => {
    let cancelled = false;
    void bridge
      ?.status()
      .then((value) => {
        if (!cancelled) setStatus(value);
      })
      .catch(() => {
        if (!cancelled) setError("Could not read the local connection status.");
      });
    return () => {
      cancelled = true;
    };
  }, [bridge]);
  if (bridge === undefined) return null;
  return (
    <SettingsSection id="studio-local-mcp" title="Local CAD connections">
      <SettingsRow
        id="studio-local-mcp-enabled"
        title="Allow local MCP clients"
        description="Inspect built models, render PNGs and export STEP from Claude Code or Cursor on this computer. Off after every restart. Model edits and script execution are unavailable."
      >
        <Switch
          checked={status?.enabled ?? false}
          disabled={busy || status === null}
          onCheckedChange={(enabled) => {
            setBusy(true);
            setError(null);
            void bridge
              .setEnabled(enabled)
              .then(setStatus)
              .catch((cause: unknown) =>
                setError(
                  cause instanceof Error ? cause.message : "Could not change the local connection.",
                ),
              )
              .finally(() => setBusy(false));
          }}
          aria-label="Allow local MCP clients"
        />
      </SettingsRow>
      {status?.enabled ? (
        <div className="flex flex-col gap-2 text-sm">
          <p>Endpoint: {status.endpoint}</p>
          <p>A new authentication token is required each time this is enabled. Keep it private.</p>
          <div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                if (status.token !== null)
                  void navigator.clipboard
                    .writeText(status.token)
                    .catch(() => setError("Could not copy the token."));
              }}
            >
              Copy authentication token
            </Button>
          </div>
        </div>
      ) : null}
      {error === null ? null : (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </SettingsSection>
  );
}
