import type { EnvironmentId, ProjectId } from "@t3tools/contracts";

import { useEnvironments } from "~/state/environments";
import { SettingsRow, SettingsSection } from "../settings/settingsLayout";
import { Switch } from "../ui/switch";
import { useTrustOf } from "./projectTrust";

/** Project settings' way to trust a project or take it back, once for each computer it is on. */
export function ProjectTrustSettings(props: {
  readonly members: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly id: ProjectId;
  }>;
}) {
  const { environments } = useEnvironments();
  const places = [...new Set(props.members.map((member) => member.environmentId))];
  return (
    <SettingsSection title="Trust">
      {places.map((environmentId) => (
        <TrustRow
          key={environmentId}
          environmentId={environmentId}
          projectIds={props.members
            .filter((member) => member.environmentId === environmentId)
            .map((member) => member.id)}
          where={
            places.length === 1
              ? null
              : (environments.find((each) => each.environmentId === environmentId)?.label ?? null)
          }
        />
      ))}
    </SettingsSection>
  );
}

function TrustRow(props: {
  readonly environmentId: EnvironmentId;
  readonly projectIds: ReadonlyArray<ProjectId>;
  readonly where: string | null;
}) {
  const { trust, answer } = useTrustOf(props.environmentId, props.projectIds);
  return (
    <SettingsRow
      title={props.where === null ? "Trust this project" : `Trust this project on ${props.where}`}
      description="Studio runs its parts’ scripts ahead, so parts open faster. Off, a script runs only when you open its part."
      control={
        <Switch
          checked={trust === "trusted"}
          disabled={answer === null}
          onCheckedChange={(checked) => answer?.(checked ? "trusted" : "restricted")}
          aria-label="Trust this project"
        />
      }
    />
  );
}
