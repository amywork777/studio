import type { EnvironmentId } from "@t3tools/contracts";
import { useEffect } from "react";
import { useEnvironment } from "~/state/environments";
import { pluginEnvironment } from "~/state/plugins";
import { useEnvironmentQuery } from "~/state/query";
import { TEXT_TO_CAD } from "../library/skillAvailability";
import { prewarmNativeHost } from "./nativeHostStore";
import { useSolidCraft } from "./useSolidCraft";

/** Starts the iframe and kernel on connection, before a thread or part tab, where SolidCraft is installed. */
export function useNativeRuntimePrewarm(environmentId: EnvironmentId, enabled: boolean) {
  const phase = useEnvironment(environmentId)?.connection.phase;
  const plugins = useEnvironmentQuery(pluginEnvironment.list({ environmentId, input: {} })).data
    ?.plugins;
  const installed = useSolidCraft(environmentId) === true;
  const available = plugins?.some((plugin) => plugin.id === TEXT_TO_CAD && plugin.enabled);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- initializes the app-owned native runtime on environment connection, before a viewer is opened
  useEffect(() => {
    if (!enabled || !installed || !available || (phase !== undefined && phase !== "connected"))
      return;
    prewarmNativeHost({
      environmentId,
      threadId: null,
      pluginId: TEXT_TO_CAD,
      server: "solidcraft",
      tool: "script_editor",
      title: "SolidCraft",
      resourceUri: "ui://studio/solidcraft",
      arguments: {},
    });
  }, [available, enabled, environmentId, installed, phase]);
}
